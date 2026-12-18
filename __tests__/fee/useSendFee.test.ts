import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSendFee } from '../../src/services/fee/hooks/useSendFee';
import type { UseSendFeeResult } from '../../src/services/fee/hooks/useSendFee';
import { resolveSendFeeQuote, withTaxiOption } from '../../src/services/fee/sendFee';
import type { SendFeeQuote } from '../../src/services/fee/sendFee';
import { lwkService } from '../../src/services/lwk/LwkService';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { lwkMocks as mocks, openWallet } from '../kit/lwkWallet';

const mockQuoteSendFee = jest.fn();
const mockRequoteTaxi = jest.fn();

jest.mock('../../src/services/fee/quoteSendFee', () => ({
  quoteSendFee: (...args: unknown[]) => mockQuoteSendFee(...args),
  requoteTaxi: (...args: unknown[]) => mockRequoteTaxi(...args),
}));

jest.mock('../../src/services/wallet/hooks/useWallet', () => ({
  useSpendableBalance: () => 5_000,
}));

const usdt = Asset.fromId(AssetId.USDT_LIQUID);

const base = { asset: usdt, address: 'lq1qqdeposit', amount: 1_000, sendAll: false };

const quoteWithLbtc = (networkFeeAssetBalance: number) =>
  resolveSendFeeQuote({
    asset: usdt,
    amount: 1_000,
    sendAll: false,
    gdkEstimate: networkFeeAssetBalance > 0 ? { fee: 30, vsize: 300, sendAmount: 1_000 } : null,
    gdkError: null,
    rates: null,
    taxiFee: null,
    networkFeeAssetBalance,
    assetBalance: 5_000,
  });

// A real L-USDt quote: one payable L-BTC option, no Taxi yet.
const lbtcQuote = quoteWithLbtc(10_000);
const usdtOnlyQuote = quoteWithLbtc(0);

const withTaxi = (quote: SendFeeQuote) =>
  withTaxiOption(quote, { ...base, taxiFee: 400, assetBalance: 5_000 });

const taxiPricedOnceLwkIsIdle = async (quote: SendFeeQuote) =>
  lwkService.hasSyncedOnce() && !lwkService.getStatus().isSyncing ? withTaxi(quote) : quote;

const hasTaxi = (fee: UseSendFeeResult) =>
  fee.quote?.options.some(option => option.choice.kind === 'taxi') ?? false;

const SYNCING = { kind: 'syncing', feeAssetId: AssetId.USDT_LIQUID };
const SYNC_FAILED = { kind: 'syncFailed', feeAssetId: AssetId.USDT_LIQUID };

function holdNextScan(): (failure?: Error) => Promise<void> {
  let settle: (failure?: Error) => void = () => undefined;
  mocks.electrum.fullScanAsync.mockImplementationOnce(
    () =>
      new Promise<void>((resolve, reject) => {
        settle = failure => (failure ? reject(failure) : resolve());
      }),
  );
  return failure => act(async () => settle(failure));
}

async function render(enabled: boolean, asset: Asset = usdt) {
  const renders: UseSendFeeResult[] = [];
  const view = await renderHook(
    (props: { enabled: boolean }) => {
      const fee = useSendFee({ ...base, asset, enabled: props.enabled });
      renders.push(fee);
      return fee;
    },
    { initialProps: { enabled } },
  );
  return { ...view, renders };
}

beforeEach(async () => {
  await lwkService.reset();
  mockQuoteSendFee.mockReset();
  mockQuoteSendFee.mockResolvedValue(lbtcQuote);
  mockRequoteTaxi.mockReset();
  mockRequoteTaxi.mockImplementation(taxiPricedOnceLwkIsIdle);
});

describe('useSendFee', () => {
  it('stays idle and never quotes while disabled', async () => {
    const { result } = await render(false);

    expect(result.current.status).toBe('idle');
    expect(result.current.quote).toBeNull();
    expect(result.current.selectedFee).toBeNull();
    expect(mockQuoteSendFee).not.toHaveBeenCalled();
  });

  it('quotes when enabled and selects the default choice', async () => {
    const { result } = await render(true);

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(mockQuoteSendFee).toHaveBeenCalledWith(base);
    expect(result.current.quote).toBe(lbtcQuote);
    expect(result.current.feeChoice).toEqual({ kind: 'lbtc' });
    expect(result.current.selectedFee).toBe(lbtcQuote.options[0]);
    expect(result.current.error).toBeNull();
  });

  it('disabling drops the quote and the selection back to idle', async () => {
    const { result, rerender } = await render(true);
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await rerender({ enabled: false });

    expect(result.current.status).toBe('idle');
    expect(result.current.quote).toBeNull();
    expect(result.current.feeChoice).toBeNull();
    expect(result.current.selectedFee).toBeNull();
    expect(mockQuoteSendFee).toHaveBeenCalledTimes(1);
  });

  it('discards a quote that resolves after the hook was disabled', async () => {
    let resolveQuote!: (quote: typeof lbtcQuote) => void;
    mockQuoteSendFee.mockReturnValueOnce(
      new Promise(resolve => {
        resolveQuote = resolve;
      }),
    );
    const { result, rerender } = await render(true);
    expect(result.current.status).toBe('estimating');

    await rerender({ enabled: false });
    await act(async () => {
      resolveQuote(lbtcQuote);
    });

    expect(result.current.status).toBe('idle');
    expect(result.current.quote).toBeNull();
  });
});

describe('useSendFee: the USDt fee while LWK scans', () => {
  it('a wallet with no L-BTC waits for the first scan, then pays the fee in USDt', async () => {
    await openWallet({ synced: false, viaMnemonic: false });
    const finishScan = holdNextScan();
    mockQuoteSendFee.mockResolvedValue(usdtOnlyQuote);
    const { result, renders } = await render(true);
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.taxiWait).toEqual(SYNCING);
    expect(result.current.canSend).toBe(false);

    await finishScan();
    await waitFor(() => expect(result.current.canSend).toBe(true));

    expect(result.current.selectedFee).toMatchObject({ build: 'taxi', feeAmount: 400 });
    expect(result.current.taxiWait).toBeNull();
    expect(mocks.electrum.fullScanAsync).toHaveBeenCalledTimes(1);
    const leftWithNothing = renders.filter(
      fee => fee.status === 'ready' && fee.taxiWait === null && !hasTaxi(fee),
    );
    expect(leftWithNothing).toEqual([]);
  });

  it('reports a failed first scan and asks LWK for another on retry', async () => {
    await openWallet({ synced: false, viaMnemonic: false });
    mocks.electrum.fullScanAsync.mockRejectedValueOnce(new Error('electrum down'));
    mockQuoteSendFee.mockResolvedValue(usdtOnlyQuote);
    const { result } = await render(true);

    await waitFor(() => expect(result.current.taxiWait).toEqual(SYNC_FAILED));

    const finishScan = holdNextScan();
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.taxiWait).toEqual(SYNCING);

    await finishScan();
    await waitFor(() => expect(result.current.selectedFee).toMatchObject({ build: 'taxi' }));
    expect(mocks.electrum.fullScanAsync).toHaveBeenCalledTimes(2);
  });

  it('waits for the scan it asks for when re-enabled after a failed one', async () => {
    await openWallet({ synced: false, viaMnemonic: false });
    mocks.electrum.fullScanAsync.mockRejectedValueOnce(new Error('electrum down'));
    const { result, rerender } = await render(true);
    await waitFor(() => expect(result.current.taxiWait).toEqual(SYNC_FAILED));

    const finishScan = holdNextScan();
    await rerender({ enabled: false });
    await rerender({ enabled: true });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.taxiWait).toEqual(SYNCING);
    await finishScan();
  });

  it.each<[string, Error | undefined]>([
    ['lands', undefined],
    ['fails', new Error('electrum down')],
  ])('prices the USDt fee once a later scan %s', async (_outcome, failure) => {
    await openWallet({ synced: true, viaMnemonic: false });
    const endScan = holdNextScan();
    const scan = lwkService.syncWallet().catch(() => undefined);
    await waitFor(() => expect(lwkService.getStatus().isSyncing).toBe(true));
    const { result } = await render(true);
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(hasTaxi(result.current)).toBe(false);
    expect(result.current.taxiWait).toEqual(SYNCING);

    await endScan(failure);
    await act(() => scan);
    await waitFor(() => expect(hasTaxi(result.current)).toBe(true));
    expect(result.current.taxiWait).toBeNull();
  });

  it.each<[string, (quote: SendFeeQuote) => Promise<SendFeeQuote>]>([
    ['still has no price', async quote => quote],
    ['cannot be priced at all', () => Promise.reject(new Error('rate lookup failed'))],
  ])('stops waiting once LWK is idle and the USDt fee %s', async (_reason, requote) => {
    await openWallet({ synced: true, viaMnemonic: false });
    mockQuoteSendFee.mockResolvedValue(usdtOnlyQuote);
    mockRequoteTaxi.mockImplementation(requote);
    const { result } = await render(true);
    await waitFor(() => expect(mockRequoteTaxi).toHaveBeenCalled());

    await waitFor(() => expect(result.current.taxiWait).toBeNull());
    expect(result.current.error).toMatchObject({ kind: 'insufficientFee' });
    expect(mockRequoteTaxi).toHaveBeenCalledTimes(1);
  });

  it.each<[string, boolean, Asset]>([
    ['LWK opened the wallet from the mnemonic', true, usdt],
    ['the sent asset cannot pay its own fee', false, Asset.fromId(AssetId.LBTC)],
  ])('waits for nothing and asks for no scan when %s', async (_reason, viaMnemonic, asset) => {
    await openWallet({ synced: false, viaMnemonic });
    const { result } = await render(true, asset);
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.taxiWait).toBeNull();
    expect(mocks.electrum.fullScanAsync).not.toHaveBeenCalled();
  });
});
