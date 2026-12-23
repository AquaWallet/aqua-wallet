/**
 * LwkService behavior: the FIFO queue and the chip sweep build.
 *
 * The native bindings are mocked (importing aqua-neo-lwk in jest throws on
 * TurboModuleRegistry), so these tests cover the service's own contract: the serialization
 * of native calls (FIFO ordering, sync coalescing, rejection isolation, logout draining the
 * queue before native handles are destroyed), the chip sweep (when a build is refused,
 * what the native call receives, what becomes of the key copy, how the outcome is mapped),
 * the taxi build's two outcomes and the development-only explicit send.
 */

import * as lwk from 'aqua-neo-lwk';
import { lwkService } from '../../src/services/lwk/LwkService';
import { LwkErrorType, LwkServiceError } from '../../src/services/lwk/LwkError';
import { AssetLiquidId } from '../../src/services/wallet/types';
import { logger } from '../../src/utils/logger';
import { expectNoSecretsLogged, secretEncodings } from '../kit/helpers';
import {
  lwkMocks as mocks,
  mockNativeChipSweep,
  NATIVE_SIGNED,
  openWallet,
  SIGNED_SWEEP,
  TAXI_BLINDING_DATA,
  TAXI_SECRETS,
  uniffiError,
  WALLET_ID,
} from '../kit/lwkWallet';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

const RECIPIENT = 'lq1qq-recipient'; // the mock never parses it

beforeEach(async () => {
  await lwkService.reset();
  jest.clearAllMocks();
});

describe('LwkService queue', () => {
  beforeEach(() => openWallet({ synced: false, viaMnemonic: true }));

  it('serializes native operations in FIFO order', async () => {
    const balance = deferred<Map<string, bigint>>();
    mocks.wollet.balanceAsync.mockReturnValueOnce(balance.promise);

    const order: string[] = [];
    const first = lwkService.getBalance().then(() => order.push('balance'));
    const second = lwkService.getUnblindedUtxos().then(() => order.push('utxos'));

    await tick();
    // Second op must not start while the first is still in flight
    expect(mocks.wollet.utxosFlatAsync).not.toHaveBeenCalled();

    balance.resolve(new Map());
    await Promise.all([first, second]);
    expect(order).toEqual(['balance', 'utxos']);
  });

  it('coalesces concurrent syncWallet calls into one scan', async () => {
    const scan = deferred<undefined>();
    mocks.electrum.fullScanAsync.mockReturnValueOnce(scan.promise);

    const syncs = [lwkService.syncWallet(), lwkService.syncWallet(), lwkService.syncWallet()];
    scan.resolve(undefined);
    await Promise.all(syncs);

    expect(mocks.electrum.fullScanAsync).toHaveBeenCalledTimes(1);
  });

  it('does not poison the queue when an operation rejects', async () => {
    mocks.electrum.fullScanAsync.mockRejectedValueOnce(new Error('electrum down'));

    await expect(lwkService.syncWallet()).rejects.toThrow();
    await expect(lwkService.getBalance()).resolves.toEqual(new Map());
  });

  it('logout drains the queue before destroying native handles', async () => {
    await lwkService.syncWallet();
    const scan = deferred<undefined>();
    mocks.electrum.fullScanAsync.mockReturnValueOnce(scan.promise);

    const sync = lwkService.syncWallet();
    const logout = lwkService.logout();

    await tick();
    expect(mocks.wollet.uniffiDestroy).not.toHaveBeenCalled();

    scan.resolve(undefined);
    await Promise.all([sync, logout]);
    expect(mocks.wollet.uniffiDestroy).toHaveBeenCalled();

    await expect(lwkService.syncWallet()).rejects.toThrow('LWK not logged in');
  });

  it('finalizes a PSET while a scan is still in flight', async () => {
    const scan = deferred<undefined>();
    mocks.electrum.fullScanAsync.mockReturnValueOnce(scan.promise);
    const sync = lwkService.syncWallet();
    await tick();

    const duringScan = await Promise.race([
      lwkService.finalizePset('cHNldA=='),
      tick().then(() => 'still waiting for the scan'),
    ]);
    scan.resolve(undefined);
    await sync;

    expect(duringScan).toBe('pset(finalized)');
  });

  it('refuses to finalize once logged out', async () => {
    await lwkService.logout();

    await expect(lwkService.finalizePset('cHNldA==')).rejects.toThrow('LWK not logged in');
    expect(mocks.wollet.finalizeAsync).not.toHaveBeenCalled();
  });
});

describe('LwkService Electrum connection', () => {
  const CUSTOM_URL = 'liquid.example.org:50002';
  const TXID = 'f'.repeat(64);
  const UNREACHABLE = uniffiError(
    'ClientError(IOError(Os { code: 101, kind: NetworkUnreachable, message: "Network is unreachable" }))',
  );

  it('logs in without a request to the Electrum server', async () => {
    await openWallet({ synced: false, viaMnemonic: false });

    expect(lwkService.isReady()).toBe(true);
    expect(lwk.createElectrumClientAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['a sync', () => lwkService.syncWallet(), mocks.electrum.fullScanAsync],
    [
      'a broadcast',
      () => {
        mocks.electrum.broadcastAsync.mockResolvedValueOnce(TXID);
        return lwkService.broadcastTransaction('0200');
      },
      mocks.electrum.broadcastAsync,
    ],
  ])(
    'after an unreachable server failed the first sync, %s connects to the configured server',
    async (_, next, native) => {
      lwkService.setCustomElectrumUrl(CUSTOM_URL);
      jest.mocked(lwk.createElectrumClientAsync).mockRejectedValueOnce(UNREACHABLE);
      await openWallet({ synced: false, viaMnemonic: false });

      await expect(lwkService.syncWallet()).rejects.toMatchObject({
        type: LwkErrorType.ELECTRUM_CONNECTION_FAILED,
        message: expect.stringContaining('NetworkUnreachable'),
      });
      expect(lwkService.isReady()).toBe(true);

      await next();

      expect(native).toHaveBeenCalledTimes(1);
      expect(lwk.createElectrumClientAsync).toHaveBeenCalledTimes(2);
      expect(lwk.createElectrumClientAsync).toHaveBeenLastCalledWith(CUSTOM_URL, true, true);
    },
  );

  it('a server that does not answer holds neither wallet operations nor logout, and the next wallet connects on its own', async () => {
    const lateClient = { fullScanAsync: jest.fn(), uniffiDestroy: jest.fn() };
    const connecting = deferred<lwk.ElectrumClientInterface>();
    jest.mocked(lwk.createElectrumClientAsync).mockReturnValueOnce(connecting.promise);
    await openWallet({ synced: false, viaMnemonic: false });

    const stalled = lwkService.syncWallet();
    await expect(lwkService.getBalance()).resolves.toEqual(new Map());
    await lwkService.logout();

    await openWallet({ synced: true, viaMnemonic: false, walletId: 'wallet2' });
    expect(lwkService.hasSyncedOnce()).toBe(true);
    expect(lwk.createElectrumClientAsync).toHaveBeenCalledTimes(2);

    connecting.resolve(lateClient as unknown as lwk.ElectrumClientInterface);
    await expect(stalled).rejects.toMatchObject({ type: LwkErrorType.NOT_LOGGED_IN });
    expect(lateClient.uniffiDestroy).toHaveBeenCalled();
    expect(lateClient.fullScanAsync).not.toHaveBeenCalled();
  });
});

describe('LwkService chip sweep', () => {
  const KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const KEY_AS_LOGGED = secretEncodings(KEY);
  const INPUTS = [{ txid: 'a'.repeat(64), txHex: '0200', vout: 1 }];

  // A view into a larger buffer, as a key sliced out of a decoded payload would be: its
  // `.buffer` holds 64 bytes where the key is 32.
  function callerKey(): Uint8Array {
    const pool = new Uint8Array(64).fill(0xff);
    pool.set(KEY, 16);
    return pool.subarray(16, 48);
  }

  const build = (chipKey = callerKey()) =>
    lwkService.buildChipSweep({
      chipKey,
      inputs: INPUTS,
      recipient: RECIPIENT,
      walletId: WALLET_ID,
    });

  it('hands the chip outputs, recipient and fee rate to one native build and returns the signed sweep', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    const received = mockNativeChipSweep(NATIVE_SIGNED);

    await expect(build()).resolves.toEqual(SIGNED_SWEEP);

    expect(received.key).toEqual(KEY);
    expect(mocks.wollet.buildChipSweepTxAsync).toHaveBeenCalledTimes(1);
    expect(mocks.wollet.buildChipSweepTxAsync).toHaveBeenCalledWith(
      mocks.signer,
      expect.any(ArrayBuffer),
      INPUTS,
      RECIPIENT,
      0.1,
    );
  });

  it('reports a wallet short of L-BTC as a result, not an error', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    mockNativeChipSweep({ tag: 'InsufficientFee' });

    await expect(build()).resolves.toEqual({ kind: 'insufficientFee' });
  });

  it.each([
    ['signs', NATIVE_SIGNED, { kind: 'signed' }],
    ['needs more L-BTC for the fee', { tag: 'InsufficientFee' }, { kind: 'insufficientFee' }],
    ['rejects', uniffiError('chip sweep: boom'), undefined],
  ])(
    'zeroes its copy of the key when the build %s and leaves the caller its key',
    async (_, outcome, result) => {
      await openWallet({ synced: true, viaMnemonic: false });
      const received = mockNativeChipSweep(outcome);
      const chipKey = callerKey();
      logger.clearHistory();

      const settled = build(chipKey);
      if (result) {
        await expect(settled).resolves.toMatchObject(result);
      } else {
        await expect(settled).rejects.toBeInstanceOf(LwkServiceError);
        await expect(settled).rejects.toMatchObject({ type: LwkErrorType.CHIP_SWEEP_FAILED });
      }

      expect(new Uint8Array(received.buffer!).every(byte => byte === 0)).toBe(true);
      expect(chipKey).toEqual(KEY);
      expectNoSecretsLogged(KEY_AS_LOGGED);
    },
  );

  it.each([
    ['descriptor', false, true],
    ['mnemonic', true, false],
  ])('reports a wallet opened from the %s', async (_, viaMnemonic, openedFromDescriptor) => {
    await openWallet({ synced: false, viaMnemonic });

    expect(lwkService.getWalletState()?.openedFromDescriptor).toBe(openedFromDescriptor);
  });
});

describe.each([
  {
    spend: 'a chip sweep',
    type: LwkErrorType.CHIP_SWEEP_FAILED,
    label: 'chip sweep',
    native: mocks.wollet.buildChipSweepTxAsync,
    build: () =>
      lwkService.buildChipSweep({
        chipKey: new Uint8Array(32),
        inputs: [],
        recipient: RECIPIENT,
        walletId: WALLET_ID,
      }),
  },
  {
    spend: 'a Taxi send',
    type: LwkErrorType.PAYJOIN_FAILED,
    label: 'taxi',
    native: mocks.wollet.buildTaxiTxAsync,
    build: () =>
      lwkService.buildTaxiTransaction({
        amount: 1,
        address: RECIPIENT,
        assetId: AssetLiquidId.USDt,
        sendAll: false,
        walletId: WALLET_ID,
      }),
  },
])('LwkService refuses to build $spend', ({ type, label, native, build }) => {
  const NOT_SYNCED = 'the wallet has not finished its first sync';
  const FROM_MNEMONIC = 'the wallet was opened from the mnemonic, not the GDK descriptor';
  const OTHER_WALLET = 'LWK is logged in to another wallet';

  it.each([
    ['before the first sync', NOT_SYNCED, () => openWallet({ synced: false, viaMnemonic: false })],
    [
      'on a wallet opened from the mnemonic',
      FROM_MNEMONIC,
      () => openWallet({ synced: true, viaMnemonic: true }),
    ],
    [
      'on a mnemonic wallet opened after a descriptor wallet was closed',
      FROM_MNEMONIC,
      async () => {
        await openWallet({ synced: true, viaMnemonic: false });
        await lwkService.logout();
        await openWallet({ synced: true, viaMnemonic: true });
      },
    ],
    [
      'on a mnemonic wallet opened after a failed descriptor login',
      FROM_MNEMONIC,
      async () => {
        jest.mocked(lwk.createWolletAsync).mockRejectedValueOnce(new Error('store locked'));
        await expect(openWallet({ synced: true, viaMnemonic: false })).rejects.toThrow(
          'store locked',
        );
        expect(mocks.signer.uniffiDestroy).toHaveBeenCalledTimes(1);
        expect(mocks.descriptor.uniffiDestroy).toHaveBeenCalledTimes(1);
        await openWallet({ synced: true, viaMnemonic: true });
      },
    ],
    [
      'while LWK is logged in to another wallet',
      OTHER_WALLET,
      () => openWallet({ synced: true, viaMnemonic: false, walletId: 'wallet2' }),
    ],
  ])('%s', async (_, reason, open) => {
    await open();

    await expect(build()).rejects.toMatchObject({ type, message: `${label}: ${reason}` });
    expect(native).not.toHaveBeenCalled();
  });

  it('queued behind a logout', async () => {
    await openWallet({ synced: true, viaMnemonic: false });

    const loggedOut = lwkService.logout();
    await expect(build()).rejects.toMatchObject({ type: LwkErrorType.NOT_LOGGED_IN });
    await loggedOut;

    expect(native).not.toHaveBeenCalled();
  });
});

describe('LwkService taxi build', () => {
  const inner = { txHex: 'ab', networkFee: 49n, assetFee: 7_784_882n };
  const signed = { kind: 'signed', txHex: 'ab', networkFee: 49, assetFee: 7_784_882 };

  it.each([
    [
      'a signed build',
      { tag: 'Signed', inner: { ...inner, unblindedOutputs: TAXI_SECRETS } },
      { ...signed, blindingData: TAXI_BLINDING_DATA },
    ],
    [
      'a signed build that came without secrets',
      { tag: 'Signed', inner: { ...inner, unblindedOutputs: [] } },
      { ...signed, blindingData: undefined },
    ],
    [
      'a refusal to spend other wallet funds',
      { tag: 'UnapprovedSpend', inner: { asset: AssetLiquidId.LBTC, amount: 5_000n } },
      { kind: 'unapprovedSpend', assetId: AssetLiquidId.LBTC, amount: 5_000 },
    ],
  ])('returns %s as the native build reported it', async (_, native, expected) => {
    await openWallet({ synced: true, viaMnemonic: false });
    mocks.wollet.buildTaxiTxAsync.mockResolvedValueOnce(native);

    await expect(
      lwkService.buildTaxiTransaction({
        amount: 50_000_000,
        address: RECIPIENT,
        assetId: AssetLiquidId.USDt,
        sendAll: false,
        walletId: WALLET_ID,
      }),
    ).resolves.toEqual(expected);
  });
});

describe('LwkService explicit send', () => {
  const globalRef = globalThis as unknown as { __DEV__: boolean };
  const originalDev = globalRef.__DEV__;

  afterEach(() => {
    globalRef.__DEV__ = originalDev;
  });

  it('is refused in a release build before any native call', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    globalRef.__DEV__ = false;

    await expect(
      lwkService.buildExplicitSendTx({ address: 'ex1-recipient', amount: 1, assetId: 'asset' }),
    ).rejects.toMatchObject({ type: LwkErrorType.CHIP_SWEEP_FAILED });

    expect(mocks.network.txBuilder).not.toHaveBeenCalled();
    expect(mocks.signer.signAsync).not.toHaveBeenCalled();
  });
});
