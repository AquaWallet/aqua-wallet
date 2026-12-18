import { act, renderHook, waitFor } from '@testing-library/react-native';

import { LwkErrorType, LwkServiceError } from '../../src/services/lwk/LwkError';
import { lwkService } from '../../src/services/lwk/LwkService';
import {
  useLiquidSweepFee,
  type UseLiquidSweepFeeParams,
} from '../../src/services/pokerchip/hooks/useLiquidSweepFee';
import { Asset, AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import { logger } from '../../src/utils/logger';
import { installFetchStub, type FetchStub } from '../kit/fakes/fetchStub';
import { expectNoSecretsLogged, secretEncodings } from '../kit/helpers';
import {
  CHIP_PARENT_HEX,
  liquidParentHexUrl,
  lwkMocks as mocks,
  NATIVE_SIGNED,
  nativeSigned,
  openWallet,
  scriptLiquidSweepBuilds,
  uniffiError,
  WALLET_ID,
} from '../kit/lwkWallet';
import { LIQUID_CONFIDENTIAL_P2WPKH } from '../kit/vectors/addresses';
import { dummyChipKey, liquidChip } from './chip.helper';

const CHIP = liquidChip(100_000_000);

const nativeBuilds = () => mocks.wollet.buildChipSweepTxAsync.mock.calls.length;
const settled = () => new Promise(resolve => setImmediate(resolve));

function scriptQuotes(...outcomes: unknown[]): FetchStub {
  const explorer = installFetchStub();
  scriptLiquidSweepBuilds(explorer, CHIP.utxos, ...outcomes);
  return explorer;
}

async function renderFee(overrides: Partial<UseLiquidSweepFeeParams> = {}) {
  const params: UseLiquidSweepFeeParams = {
    chip: CHIP,
    key: dummyChipKey(),
    destination: LIQUID_CONFIDENTIAL_P2WPKH.value,
    walletId: WALLET_ID,
    frozen: false,
    enabled: true,
    ...overrides,
  };
  const { result, rerender } = await renderHook(
    (props: UseLiquidSweepFeeParams) => useLiquidSweepFee(props),
    { initialProps: params },
  );
  const update = (changes: Partial<UseLiquidSweepFeeParams>) => rerender({ ...params, ...changes });
  return { result, update };
}

async function renderWithFailedFirstSync() {
  await openWallet({ synced: false, viaMnemonic: false });
  mocks.electrum.fullScanAsync.mockRejectedValueOnce(new Error('electrum down'));
  scriptQuotes(NATIVE_SIGNED);
  const view = await renderFee();
  await waitFor(() =>
    expect(view.result.current.problem).toMatchObject({ kind: 'estimateFailed' }),
  );
  return view;
}

function holdNextSync(): () => Promise<void> {
  let finish: () => void = () => undefined;
  mocks.electrum.fullScanAsync.mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        finish = () => resolve();
      }),
  );
  return () => act(async () => finish());
}

async function syncSeeingBalance(lbtc: bigint): Promise<void> {
  mocks.wollet.balanceAsync.mockResolvedValueOnce(new Map([[AssetLiquidId.LBTC, lbtc]]));
  await act(() => lwkService.syncWallet());
}

beforeEach(async () => {
  await lwkService.reset();
  logger.clearHistory();
});

describe('useLiquidSweepFee', () => {
  it('quotes the exact fee from a build it throws away, sending nothing', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    const explorer = scriptQuotes(NATIVE_SIGNED);
    const key = dummyChipKey();
    const { result } = await renderFee({ key });

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current).toEqual({
      status: 'ready',
      feeAmount: 47,
      feeAsset: Asset.fromId(AssetId.LBTC),
      received: CHIP.amount,
      problem: undefined,
      retry: expect.any(Function),
      choice: undefined,
    });
    explorer.assertNeverCalled(/\/api\/tx$/);
    expectNoSecretsLogged(secretEncodings(key.scalar));
  });

  it('reports a wallet short of L-BTC, naming no amount and offering no fee to sign', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    scriptQuotes({ tag: 'InsufficientFee' });
    const { result } = await renderFee();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.problem).toEqual({ kind: 'insufficientFee' });
    expect(result.current).toMatchObject({ feeAmount: undefined, received: undefined });
  });

  it('waits for the first sync, asks for one, then quotes', async () => {
    await openWallet({ synced: false, viaMnemonic: false });
    scriptQuotes(NATIVE_SIGNED);
    const finishSync = holdNextSync();
    const { result } = await renderFee();

    expect(result.current).toMatchObject({
      status: 'estimating',
      problem: { kind: 'syncing' },
      feeAmount: undefined,
    });

    await finishSync();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(mocks.electrum.fullScanAsync).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ feeAmount: 47, problem: undefined });
  });

  it('asks for a sync again on retry after a failed one, and quotes once it lands', async () => {
    const { result } = await renderWithFailedFirstSync();
    const finishSync = holdNextSync();

    await act(() => result.current.retry());
    expect(result.current.problem).toEqual({ kind: 'syncing' });

    await finishSync();
    await waitFor(() => expect(result.current.feeAmount).toBe(47));
    expect(mocks.electrum.fullScanAsync).toHaveBeenCalledTimes(2);
    expect(result.current.problem).toBeUndefined();
  });

  it("quotes again when a sync moves the wallet's L-BTC, but holds still while frozen", async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    scriptQuotes(NATIVE_SIGNED, nativeSigned({ fee: 52n }), nativeSigned({ fee: 61n }));
    const { result, update } = await renderFee();
    await waitFor(() => expect(result.current.feeAmount).toBe(47));

    await update({ frozen: true });
    await syncSeeingBalance(1_000n);

    expect(nativeBuilds()).toBe(1);
    expect(result.current).toMatchObject({ status: 'ready', feeAmount: 47 });

    await update({ frozen: false });
    await waitFor(() => expect(result.current.feeAmount).toBe(52));
    await syncSeeingBalance(2_000n);

    await waitFor(() => expect(result.current.feeAmount).toBe(61));
    expect(nativeBuilds()).toBe(3);
  });

  it("builds nothing after a sync that leaves the wallet's L-BTC where it was", async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    scriptQuotes(NATIVE_SIGNED, nativeSigned({ fee: 52n }));
    const { result } = await renderFee();
    await waitFor(() => expect(result.current.feeAmount).toBe(47));
    await syncSeeingBalance(1_000n);
    await waitFor(() => expect(result.current.feeAmount).toBe(52));

    await syncSeeingBalance(1_000n);
    await act(settled);

    expect(nativeBuilds()).toBe(2);
    expect(result.current.feeAmount).toBe(52);
  });

  it('keeps the fee on screen, payable, while it quotes again', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    let land: (build: unknown) => void = () => undefined;
    scriptQuotes(NATIVE_SIGNED, new Promise(resolve => (land = resolve)));
    const { result } = await renderFee();
    await waitFor(() => expect(result.current.feeAmount).toBe(47));

    await syncSeeingBalance(1_000n);
    await waitFor(() => expect(nativeBuilds()).toBe(2));

    expect(result.current).toMatchObject({ status: 'ready', feeAmount: 47, problem: undefined });

    await act(async () => {
      land(nativeSigned({ fee: 52n }));
      await settled();
    });
    expect(result.current.feeAmount).toBe(52);
  });

  it.each<[string, unknown]>([
    ['quote', NATIVE_SIGNED],
    ['failure', uniffiError('late')],
  ])('drops a %s that lands once the fee is frozen', async (_outcome, native) => {
    await openWallet({ synced: true, viaMnemonic: false });
    installFetchStub().on(liquidParentHexUrl(CHIP.utxos[0].txid), { text: CHIP_PARENT_HEX });
    let land: () => void = () => undefined;
    mocks.wollet.buildChipSweepTxAsync.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          land = () => (native instanceof Error ? reject(native) : resolve(native));
        }),
    );
    const { result, update } = await renderFee();
    await waitFor(() => expect(nativeBuilds()).toBe(1));

    await update({ frozen: true });
    await act(async () => {
      land();
      await settled();
    });

    expect(result.current).toMatchObject({
      status: 'estimating',
      feeAmount: undefined,
      problem: undefined,
    });
  });

  it('turns a failed build into estimateFailed and retries on request', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    scriptQuotes(uniffiError('boom'), NATIVE_SIGNED);
    const key = dummyChipKey();
    const { result } = await renderFee({ key });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.feeAmount).toBeUndefined();
    expect(result.current.problem).toEqual({
      kind: 'estimateFailed',
      cause: expect.any(LwkServiceError),
    });
    expect(result.current.problem).toMatchObject({
      cause: { type: LwkErrorType.CHIP_SWEEP_FAILED },
    });

    await act(() => result.current.retry());

    await waitFor(() => expect(result.current.feeAmount).toBe(47));
    expect(result.current.problem).toBeUndefined();
    expectNoSecretsLogged(secretEncodings(key.scalar));
  });

  it.each<[string, Partial<UseLiquidSweepFeeParams>]>([
    ['key', { key: undefined }],
    ['address', { destination: undefined }],
    ['wallet id', { walletId: undefined }],
  ])('waits for the %s', async (_missing, missing) => {
    await openWallet({ synced: true, viaMnemonic: false });
    const explorer = installFetchStub();
    const { result } = await renderFee(missing);
    await act(settled);

    expect(result.current).toMatchObject({
      status: 'estimating',
      feeAmount: undefined,
      problem: undefined,
    });
    expect(explorer.calls).toEqual([]);
    expect(nativeBuilds()).toBe(0);
  });
});
