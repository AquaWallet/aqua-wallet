import { address as liquidAddress, crypto as liquidCrypto } from 'liquidjs-lib';
/**
 * LightningSwapProvider against the real SQL storage: what it does with a swap
 * the provider no longer knows, with a status that arrives out of order, and
 * with the lockup amount the provider names for a send it has just created.
 *
 * The native module and the network are doubles; the order rows are real, so
 * every assertion is about what ends up in the database or on chain.
 */

let mockOpenWalletId = 'wA';
jest.mock('../../src/services/appService', () => ({
  appService: { getCurrentWallet: () => ({ id: mockOpenWalletId }) },
}));
jest.mock('../../src/services/lwk/LwkService', () => ({
  lwkService: { getNetworkType: () => 'mainnet' },
}));
jest.mock('../../src/services/swap/lightning/LnSwapNativeService', () => ({
  lnSwapNativeService: {
    createSubmarineSwap: jest.fn(),
    getSwapInfo: jest.fn(),
    restoreSwap: jest.fn(),
    disposeSwap: jest.fn(),
    refundSubmarineSwap: jest.fn(),
    claimReverseSwap: jest.fn(),
    createReverseSwap: jest.fn(),
    coopCloseSubmarine: jest.fn(),
    broadcastViaBoltz: jest.fn(),
    broadcastViaElectrum: jest.fn(),
  },
}));
jest.mock('../../src/services/swap/lightning/LnSwapKeyStorage', () => ({
  lnSwapKeyStorage: {
    getKeypair: jest.fn(),
    getPreimage: jest.fn(),
    deleteKeys: jest.fn(async () => undefined),
    saveKeypair: jest.fn(async () => undefined),
    savePreimage: jest.fn(async () => undefined),
  },
}));
jest.mock('../../src/services/swap/lightning/magicRouting', () => ({}));
jest.mock('../../src/services/swap/lightning/lnSwapLockupSpend', () => ({
  broadcastLnSwapTx: jest.fn(),
  findLnSwapLockupSpend: jest.fn(),
  hasLnSwapLockupHistory: jest.fn(),
}));
jest.mock('../../src/services/swap/lightning/NativeBoltzUniffi', () => ({
  __esModule: true,
  default: {},
  isBoltzUniffiAvailable: () => true,
}));

const mockSocket = {
  on: jest.fn(),
  connect: jest.fn(async () => undefined),
  disconnect: jest.fn(),
  subscribe: jest.fn(),
  unsubscribe: jest.fn(),
  isConnected: false,
};
jest.mock('../../src/services/swap/lightning/LnSwapSocket', () => ({
  LnSwapSocket: class {},
  getLnSwapSocket: () => mockSocket,
  resetLnSwapSocket: jest.fn(),
}));

const mockGetPairInfo = jest.fn();
const mockGetSwapStatus = jest.fn();
const mockGetLnSwapClientForHost = jest.fn();
jest.mock('../../src/services/swap/lightning/LnSwapClient', () => ({
  LnSwapClient: class {},
  getLnSwapClient: () => ({ getPairInfo: mockGetPairInfo, getSwapStatus: mockGetSwapStatus }),
  getLnSwapClientForHost: (kind: unknown, apiUrl: unknown) =>
    mockGetLnSwapClientForHost(kind, apiUrl),
  resetLnSwapClient: jest.fn(),
}));

jest.mock('../../src/services/swap/lightning/lnSwapHosts', () => ({
  getLnSwapApiUrl: () => 'https://indra.test/v2',
  requireLnSwapApiUrl: () => 'https://indra.test/v2',
  getLnSwapWsUrl: () => undefined,
  deriveLnSwapWsUrl: (apiUrl: string) => apiUrl,
  getLnProviderName: () => 'Indra',
}));
let mockSkipCoopRefund = false;
jest.mock('../../src/services/settings/FeatureFlagsService', () => ({
  featureFlagsService: {
    getFlag: async () => mockSkipCoopRefund,
    subscribeRemoteSetup: () => () => {},
    ensureRemoteSetup: async () => undefined,
    hasRemoteSetup: () => true,
    getRemoteBaseUrl: () => undefined,
  },
}));
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => true },
}));

import { databaseService } from '../../src/services/database';
import { swapOrderStorage, type SwapOrderInput } from '../../src/services/swap/SwapOrderStorage';
import {
  SwapOrderStatus,
  SwapOrderErrorMessage,
  SwapFlowState,
  type SwapOrder,
  ServiceType,
  ServiceFeeType,
  OrderType,
  SwapType,
} from '../../src/services/swap/types';
import * as Keychain from 'react-native-keychain';
import { secureStorage } from '../../src/services/storage/SecureStorageService';
import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';
import { VALID_BIP39_MNEMONICS } from '../kit/vectors/mnemonics';
import { SwapProviderError, SwapProviderErrorCode } from '../../src/services/swap/errors';
import { Asset, AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import { BOLT11_2500U } from '../kit/vectors/invoices';
import { lbtcAsset, lightningAsset } from '../utils/mocks.helper';
import { LightningSwapProvider } from '../../src/services/swap/providers/LightningSwapProvider';
import { lnSwapNativeService } from '../../src/services/swap/lightning/LnSwapNativeService';
import { lnSwapKeyStorage } from '../../src/services/swap/lightning/LnSwapKeyStorage';
import {
  broadcastLnSwapTx,
  findLnSwapLockupSpend,
  hasLnSwapLockupHistory,
} from '../../src/services/swap/lightning/lnSwapLockupSpend';
import {
  EsploraBroadcastRejectedError,
  EsploraUnavailableError,
} from '../../src/services/esplora/esploraErrors';
import {
  LnSwapKind,
  LnSwapStatus,
  type LnSwapStatusResponse,
  type LnSettlementRetryOutcome,
} from '../../src/services/swap/lightning/LnSwapTypes';
import {
  LnSwapLockupNotFoundError,
  LnSwapLockupRejectedError,
  LnSwapBroadcastError,
  LnSwapSignError,
} from '../../src/services/swap/lightning/lnSwapNativeErrors';
import { HttpError } from '../../src/services/http/HttpClient';
import type { NetworkService } from '../../src/services/network/NetworkService';
import { logger } from '../../src/utils/logger';

const native = lnSwapNativeService as jest.Mocked<typeof lnSwapNativeService>;
const keys = lnSwapKeyStorage as jest.Mocked<typeof lnSwapKeyStorage>;
const lockupSpend = findLnSwapLockupSpend as jest.MockedFunction<typeof findLnSwapLockupSpend>;
const explorerBroadcast = broadcastLnSwapTx as jest.MockedFunction<typeof broadcastLnSwapTx>;
const lockupHistory = hasLnSwapLockupHistory as jest.MockedFunction<typeof hasLnSwapLockupHistory>;

const SWAP_ID = 'swap-1';
const CURRENT_HEIGHT = 2000;

// Private key 1, whose public key is the curve's generator point.
const SECRET_KEY = '00'.repeat(31) + '01';
const PUBLIC_KEY = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const PREIMAGE = 'ab'.repeat(32);
const HASHLOCK = liquidCrypto.hash160(Buffer.from(PREIMAGE, 'hex')).toString('hex');
const REVERSE_SCRIPT = JSON.stringify({ receiver_pubkey: PUBLIC_KEY, hashlock: HASHLOCK });

/** A submarine send whose lockup is on chain and whose invoice the provider failed to pay. */
const failedSubmarine = (over: Partial<SwapOrderInput> = {}): SwapOrderInput => ({
  orderId: SWAP_ID,
  walletId: 'wA',
  fromAsset: AssetId.LBTC,
  toAsset: AssetId.LIGHTNING,
  depositAddress: 'lockup-address',
  settleAddress: 'lnbc1invoice',
  depositAmount: '1000',
  settleAmount: '978',
  serviceFeeType: ServiceFeeType.PERCENTAGE,
  serviceFeeValue: '0.1',
  status: SwapOrderStatus.FAILED,
  serviceType: ServiceType.BOLTZ,
  swapType: SwapType.LIGHTNING_SWAP,
  orderType: OrderType.FIXED,
  refundAddress: 'lq1refund',
  invoice: 'lnbc1invoice',
  htlcLocktime: CURRENT_HEIGHT - 1000,
  boltzSwapScript: '{}',
  lnSwapKeyIndex: 7,
  onchainTxHash: 'lockup-txid',
  ...over,
});

/** A reverse receive whose invoice the payer has paid; the lockup is the provider's. */
const paidReverse = (over: Partial<SwapOrderInput> = {}): SwapOrderInput =>
  failedSubmarine({
    fromAsset: AssetId.LIGHTNING,
    toAsset: AssetId.LBTC,
    status: SwapOrderStatus.PROCESSING,
    onchainTxHash: undefined,
    refundAddress: undefined,
    ...over,
  });

type Internals = {
  handleStatusUpdate(swapId: string, status: LnSwapStatusResponse): Promise<void>;
  fetchAndUpdateStatus(swapId: string, kind: LnSwapKind, apiUrl?: string): Promise<void>;
  resumePollingForActiveOrders(): Promise<void>;
  shouldTryCoopForSwap(order: { depositAmount?: string; settleAmount?: string }): Promise<boolean>;
  disconnect(): Promise<void>;
  attemptRefund(swapId: string, tryCooperative?: boolean): Promise<void>;
  attemptClaim(swapId: string, tryCooperative?: boolean): Promise<void>;
  executeSwap(order: SwapOrder): Promise<SwapOrder>;
  retrySettlement(orderId: string): Promise<LnSettlementRetryOutcome>;
  canSignSettlement(orderId: string): Promise<boolean>;
  pollTick(swapId: string): void;
  activePolling: Map<string, unknown>;
  executeSwap(order: SwapOrder): Promise<SwapOrder>;
};

/** The provider with its private settlement entry points exposed for the tests. */
const makeProvider = (network: Record<string, unknown> = {}): Internals => {
  const provider = new LightningSwapProvider();
  provider.initialize({
    getCurrentBlockHeight: () => CURRENT_HEIGHT,
    ...network,
  } as unknown as NetworkService);
  return provider as unknown as Internals;
};

beforeAll(async () => {
  await databaseService.initialize();
});

beforeEach(async () => {
  await databaseService.recreateDatabase();
  jest.resetAllMocks();
  mockOpenWalletId = 'wA';
  mockSkipCoopRefund = false;
  native.getSwapInfo.mockResolvedValue({} as never);
  lockupSpend.mockResolvedValue({ kind: 'unspent' });
  lockupHistory.mockResolvedValue(true);
  native.disposeSwap.mockResolvedValue(undefined as never);
  mockGetPairInfo.mockResolvedValue(null);
  mockGetLnSwapClientForHost.mockImplementation(() => ({
    getPairInfo: mockGetPairInfo,
    getSwapStatus: mockGetSwapStatus,
  }));
});

/** Lets the fire-and-forget first poll of a fresh poller run to completion. */
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

describe('LightningSwapProvider when the provider does not know the swap', () => {
  const apiNotFound = (): HttpError =>
    new HttpError(404, 'could not find swap', { error: 'could not find swap' });
  const proxyNotFound = (): HttpError => new HttpError(404, 'Unexpected response type');

  const statusAfter404 = async (
    seed: SwapOrderInput,
    kind: LnSwapKind,
    error: HttpError,
  ): Promise<SwapOrderStatus | undefined> => {
    await swapOrderStorage.save(seed);
    mockGetSwapStatus.mockRejectedValue(error);
    await makeProvider().fetchAndUpdateStatus(SWAP_ID, kind);
    return (await swapOrderStorage.getByOrderId(SWAP_ID))?.status as SwapOrderStatus | undefined;
  };

  it('ignores a 404 that carries no API body, as a proxy status page would', async () => {
    const unfunded = failedSubmarine({ status: SwapOrderStatus.WAITING, onchainTxHash: undefined });
    expect(await statusAfter404(unfunded, LnSwapKind.SUBMARINE, proxyNotFound())).toBe(
      SwapOrderStatus.WAITING,
    );
  });

  it('writes off an unfunded swap the API does not know', async () => {
    const unfunded = failedSubmarine({ status: SwapOrderStatus.WAITING, onchainTxHash: undefined });
    expect(await statusAfter404(unfunded, LnSwapKind.SUBMARINE, apiNotFound())).toBe(
      SwapOrderStatus.INVALID,
    );
    expect(keys.deleteKeys).toHaveBeenCalledWith(SWAP_ID, LnSwapKind.SUBMARINE);
  });

  it('leaves a completed order alone and stops polling it', async () => {
    const completed = failedSubmarine({ status: SwapOrderStatus.COMPLETED });
    expect(await statusAfter404(completed, LnSwapKind.SUBMARINE, apiNotFound())).toBe(
      SwapOrderStatus.COMPLETED,
    );
    expect(mockSocket.unsubscribe).toHaveBeenCalledWith(SWAP_ID);
  });

  it('keeps a paid receive it cannot claim yet', async () => {
    native.claimReverseSwap.mockRejectedValue(new LnSwapLockupNotFoundError('no lockup'));

    expect(await statusAfter404(paidReverse(), LnSwapKind.REVERSE, apiNotFound())).toBe(
      SwapOrderStatus.PROCESSING,
    );
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });

  it('refunds a forgotten lockup through the script path once its timelock has passed', async () => {
    native.refundSubmarineSwap.mockResolvedValue('n0nc00p');
    native.broadcastViaBoltz.mockResolvedValue('txid-9');
    const locked = failedSubmarine({ status: SwapOrderStatus.PROCESSING });

    expect(await statusAfter404(locked, LnSwapKind.SUBMARINE, apiNotFound())).toBe(
      SwapOrderStatus.REFUNDED,
    );
    expect(native.refundSubmarineSwap.mock.calls.map(call => call[3])).toEqual([false]);
  });

  it('waits for the timelock of a forgotten lockup', async () => {
    const locked = failedSubmarine({
      status: SwapOrderStatus.PROCESSING,
      htlcLocktime: CURRENT_HEIGHT + 10,
    });

    expect(await statusAfter404(locked, LnSwapKind.SUBMARINE, apiNotFound())).toBe(
      SwapOrderStatus.PROCESSING,
    );
    expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
  });
});

describe('LightningSwapProvider polling host', () => {
  it('polls the host stamped on the order, not the one configured now', async () => {
    await swapOrderStorage.save(
      failedSubmarine({ status: SwapOrderStatus.PROCESSING, lnApiUrl: 'https://old.test/v2' }),
    );
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.INVOICE_PENDING });
    const provider = makeProvider();

    await provider.resumePollingForActiveOrders();
    await flush();
    await provider.disconnect();

    expect(mockGetLnSwapClientForHost).toHaveBeenCalledWith(
      LnSwapKind.SUBMARINE,
      'https://old.test/v2',
    );
    expect(mockGetSwapStatus).toHaveBeenCalledWith(SWAP_ID);
  });
});

describe('LightningSwapProvider status ordering', () => {
  it('ignores a status that arrives after the swap has moved on', async () => {
    await swapOrderStorage.save(
      failedSubmarine({
        fromAsset: AssetId.LIGHTNING,
        toAsset: AssetId.LBTC,
        status: SwapOrderStatus.PROCESSING,
        onchainTxHash: undefined,
      }),
    );

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.CREATED,
    } as LnSwapStatusResponse);

    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.PROCESSING);
  });

  it('does not revive a locally expired invoice on a stale swap.created', async () => {
    await swapOrderStorage.save(paidReverse({ status: SwapOrderStatus.EXPIRED }));

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.CREATED,
    } as LnSwapStatusResponse);

    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.EXPIRED);
  });

  it('recovers a locally expired reverse swap once the provider reports the lockup', async () => {
    await swapOrderStorage.save(paidReverse({ status: SwapOrderStatus.EXPIRED }));
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.TX_MEMPOOL,
    } as LnSwapStatusResponse);

    const row = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(row?.status).toBe(SwapOrderStatus.CLAIMING);
    expect(row?.claimTxHash).toBe('claim-txid');
  });
});

describe('LightningSwapProvider concurrent status updates', () => {
  it('keeps a send completed when claim.pending lands after claimed', async () => {
    await swapOrderStorage.save(failedSubmarine({ status: SwapOrderStatus.EXCHANGING }));
    const provider = makeProvider();
    logger.clearHistory();

    await Promise.all([
      provider.handleStatusUpdate(SWAP_ID, {
        status: LnSwapStatus.TX_CLAIMED,
      } as LnSwapStatusResponse),
      provider.handleStatusUpdate(SWAP_ID, {
        status: LnSwapStatus.TX_CLAIM_PENDING,
      } as LnSwapStatusResponse),
    ]);

    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.COMPLETED);
    // Proves the stale update read the row before the claim settled it, so the race ran.
    expect(logger.getHistory()).toContain(
      `Ignoring ${LnSwapStatus.TX_CLAIM_PENDING} for ${SWAP_ID}: already settled`,
    );
  });
});

describe('LightningSwapProvider cooperative-close eligibility', () => {
  // Limits as the provider served them on 2026-09-18: the batched window is
  // empty, so nothing above the floor may be treated as batched.
  const servedLimits = {
    maximal: 100_000,
    minimal: 1000,
    maximalZeroConf: 0,
    minimalBatched: 1000,
  };

  it('measures the lockup, not the quote figure that sits below the invoice', async () => {
    mockGetPairInfo.mockResolvedValue({ limits: servedLimits });

    // A 1000-sat invoice: 1022 locked up, and a quote that reported 978. Read
    // off the quote, a swap at the provider's own floor never gets its
    // signature and the provider waits at transaction.claim.pending.
    await expect(
      makeProvider().shouldTryCoopForSwap({ depositAmount: '1022', settleAmount: '978' }),
    ).resolves.toBe(true);
  });

  it('still skips a swap genuinely inside the batched window', async () => {
    mockGetPairInfo.mockResolvedValue({
      limits: { ...servedLimits, minimalBatched: 100 },
    });

    await expect(
      makeProvider().shouldTryCoopForSwap({ depositAmount: '500', settleAmount: '478' }),
    ).resolves.toBe(false);
  });

  it('tries cooperatively when the provider will not say', async () => {
    mockGetPairInfo.mockResolvedValue(null);

    await expect(makeProvider().shouldTryCoopForSwap({ depositAmount: '500' })).resolves.toBe(true);
  });
});

describe('LightningSwapProvider payout address for a swap imported without one', () => {
  const getReceiveAddress = jest.fn();

  beforeEach(() => {
    getReceiveAddress.mockResolvedValue({ address: 'lq1fresh' });
    native.broadcastViaBoltz.mockResolvedValue('txid-9');
  });

  it('refunds to a fresh address of the open wallet and keeps it on the order', async () => {
    native.refundSubmarineSwap.mockResolvedValue('signed-refund');
    await swapOrderStorage.save(failedSubmarine({ refundAddress: undefined }));

    await makeProvider({ getReceiveAddress }).attemptRefund(SWAP_ID);

    expect(native.refundSubmarineSwap).toHaveBeenCalledWith(
      SWAP_ID,
      'lq1fresh',
      expect.any(Number),
      true,
    );
    const order = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(order).toMatchObject({ refundAddress: 'lq1fresh', status: SwapOrderStatus.REFUNDED });
  });

  it("never refunds another wallet's swap to the open wallet", async () => {
    await swapOrderStorage.save(failedSubmarine({ walletId: 'wB', refundAddress: undefined }));

    await makeProvider({ getReceiveAddress }).attemptRefund(SWAP_ID);

    expect(getReceiveAddress).not.toHaveBeenCalled();
    expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
    const order = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(order?.refundAddress).toBeUndefined();
    expect(order?.status).toBe(SwapOrderStatus.FAILED);
  });

  it('stores and signs nothing when the open wallet changes while the address is fetched', async () => {
    getReceiveAddress.mockImplementation(async () => {
      mockOpenWalletId = 'wB';
      return { address: 'lq1fresh' };
    });
    await swapOrderStorage.save(failedSubmarine({ refundAddress: undefined }));

    await makeProvider({ getReceiveAddress }).attemptRefund(SWAP_ID);

    expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
    const order = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(order?.refundAddress).toBeUndefined();
    expect(order?.status).toBe(SwapOrderStatus.FAILED);
  });

  it('holds the address on the order when signing, and a retry reuses it', async () => {
    let heldAtSigning: string | undefined;
    native.refundSubmarineSwap
      .mockImplementationOnce(async () => {
        heldAtSigning = (await swapOrderStorage.getByOrderId(SWAP_ID))?.refundAddress;
        throw new Error('signing failed');
      })
      .mockResolvedValueOnce('signed-refund');
    await swapOrderStorage.save(failedSubmarine({ refundAddress: undefined }));
    const provider = makeProvider({ getReceiveAddress });

    await provider.attemptRefund(SWAP_ID);
    expect(heldAtSigning).toBe('lq1fresh');
    await provider.attemptRefund(SWAP_ID);

    expect(getReceiveAddress).toHaveBeenCalledTimes(1);
    expect(native.refundSubmarineSwap.mock.calls.map(call => call[1])).toEqual([
      'lq1fresh',
      'lq1fresh',
    ]);
  });

  it('claims a reverse swap to a fresh address of the open wallet', async () => {
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    await swapOrderStorage.save(
      failedSubmarine({
        fromAsset: AssetId.LIGHTNING,
        toAsset: AssetId.LBTC,
        status: SwapOrderStatus.PROCESSING,
        settleAddress: '',
        refundAddress: undefined,
        onchainTxHash: undefined,
      }),
    );

    await makeProvider({ getReceiveAddress }).attemptClaim(SWAP_ID);

    expect(native.claimReverseSwap).toHaveBeenCalledWith(
      SWAP_ID,
      'lq1fresh',
      expect.any(Number),
      true,
    );
    const order = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(order).toMatchObject({
      settleAddress: 'lq1fresh',
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'txid-9',
    });
  });
});

describe('LightningSwapProvider resume selection', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);
  const ageRows = (days: number, ids: string[]): Promise<void> =>
    databaseService.mutate(['swap_orders'], async tx => {
      tx.execute(
        `UPDATE swap_orders SET created_at = ? WHERE order_id IN (${ids.map(() => '?').join(',')})`,
        [Date.now() - days * DAY_MS, ...ids],
      );
    });

  /** Runs one resume and reports which swaps got a status fetch. */
  const resumedIds = async (): Promise<string[]> => {
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.CREATED });
    const provider = makeProvider();
    await provider.resumePollingForActiveOrders();
    await flush();
    await provider.disconnect();
    return mockGetSwapStatus.mock.calls.map(call => call[0] as string).sort();
  };

  beforeEach(() => {
    keys.getKeypair.mockResolvedValue({ publicKey: '02ab', secretKey: 'cd' });
    keys.getPreimage.mockResolvedValue({ value: 'ef', sha256: '01', hash160: '23' });
  });

  it('resumes a reverse swap whose 24h order deadline passed with the lockup unclaimed', async () => {
    await swapOrderStorage.save(paidReverse({ expiresAt: daysAgo(2) }));
    expect(await resumedIds()).toEqual([SWAP_ID]);
  });

  it('resumes a reverse swap the local deadline sweep marked expired', async () => {
    await swapOrderStorage.save(
      paidReverse({ status: SwapOrderStatus.EXPIRED, expiresAt: daysAgo(2) }),
    );
    expect(await resumedIds()).toEqual([SWAP_ID]);
  });

  it('leaves an expired reverse swap alone once its keys are gone', async () => {
    keys.getKeypair.mockResolvedValue(null);
    await swapOrderStorage.save(
      paidReverse({ status: SwapOrderStatus.EXPIRED, expiresAt: daysAgo(2) }),
    );
    expect(await resumedIds()).toEqual([]);
  });

  it('requires a preimage for a reverse swap but not for a submarine one', async () => {
    keys.getPreimage.mockResolvedValue(null);
    await swapOrderStorage.save(
      paidReverse({ orderId: 'rev', status: SwapOrderStatus.EXPIRED, expiresAt: daysAgo(2) }),
    );
    await swapOrderStorage.save(
      failedSubmarine({ orderId: 'sub', status: SwapOrderStatus.EXPIRED }),
    );
    expect(await resumedIds()).toEqual(['sub']);
  });

  it('leaves a swap alone once its saved secrets proved unable to settle it', async () => {
    await swapOrderStorage.save(failedSubmarine({ orderId: 'refundable' }));
    await swapOrderStorage.save(
      failedSubmarine({
        orderId: 'mismatched',
        errorMessage: SwapOrderErrorMessage.SWAP_SECRETS_MISMATCH,
      }),
    );
    expect(await resumedIds()).toEqual(['refundable']);
  });

  it('keeps watching when the keychain will not answer', async () => {
    keys.getKeypair.mockRejectedValue(new Error('keychain locked'));
    await swapOrderStorage.save(
      paidReverse({ status: SwapOrderStatus.EXPIRED, expiresAt: daysAgo(2) }),
    );
    expect(await resumedIds()).toEqual([SWAP_ID]);
  });

  it('stops sweeping after 28 days unless a lockup is recorded', async () => {
    await swapOrderStorage.save(
      paidReverse({ orderId: 'old-reverse', status: SwapOrderStatus.EXPIRED }),
    );
    await swapOrderStorage.save(failedSubmarine({ orderId: 'old-lockup' }));
    await ageRows(30, ['old-reverse', 'old-lockup']);
    expect(await resumedIds()).toEqual(['old-lockup']);
    // Past the window the sweep fetches once and opens no status channel.
    expect(mockSocket.subscribe).not.toHaveBeenCalled();
  });

  it('sweeps a submarine swap whose lockup txid was never recorded, inside the window', async () => {
    await swapOrderStorage.save(
      failedSubmarine({ status: SwapOrderStatus.EXPIRED, onchainTxHash: undefined }),
    );
    expect(await resumedIds()).toEqual([SWAP_ID]);
  });

  it('claims the lockup it finds on resume', async () => {
    await swapOrderStorage.save(paidReverse({ expiresAt: daysAgo(2) }));
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.TX_CONFIRMED });
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    const provider = makeProvider();
    await provider.resumePollingForActiveOrders();
    await flush();
    await provider.disconnect();

    const row = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(row?.status).toBe(SwapOrderStatus.CLAIMING);
    expect(row?.claimTxHash).toBe('claim-txid');
  });
});

describe('LightningSwapProvider manual retry', () => {
  it('claims a reverse lockup on demand, without waiting for a provider status', async () => {
    await swapOrderStorage.save(paidReverse({ status: SwapOrderStatus.EXPIRED }));
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('settled');
    await provider.disconnect();

    expect(mockSocket.subscribe).toHaveBeenCalledWith(SWAP_ID);
    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.claimTxHash).toBe('claim-txid');
  });

  it('reports pending when the claim cannot be built yet', async () => {
    await swapOrderStorage.save(paidReverse({ status: SwapOrderStatus.EXPIRED }));
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    native.claimReverseSwap.mockRejectedValue(new Error('No Liquid UTXO detected for this script'));
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('pending');
    await provider.disconnect();
  });

  it('reports failed for an order it cannot find', async () => {
    const provider = makeProvider();
    await expect(provider.retrySettlement('nope')).resolves.toBe('failed');
  });

  it('claims exactly once when the re-armed poller also wants to claim', async () => {
    await swapOrderStorage.save(paidReverse({ status: SwapOrderStatus.EXCHANGING }));
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.TX_CONFIRMED });
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('settled');
    await flush();
    await provider.disconnect();

    expect(native.claimReverseSwap).toHaveBeenCalledTimes(1);
    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.CLAIMING);
  });

  it('refunds a funded submarine swap on demand', async () => {
    await swapOrderStorage.save(failedSubmarine());
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    native.refundSubmarineSwap.mockResolvedValue('signed-refund');
    native.broadcastViaBoltz.mockResolvedValue('refund-txid');
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('settled');
    await provider.disconnect();

    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.refundTxHash).toBe('refund-txid');
  });
});

describe('LightningSwapProvider expired send without a recorded lockup', () => {
  const expiredSend = (over: Partial<SwapOrderInput> = {}): SwapOrderInput =>
    failedSubmarine({
      status: SwapOrderStatus.PROCESSING,
      onchainTxHash: undefined,
      htlcLocktime: CURRENT_HEIGHT + 10,
      ...over,
    });

  const statusAfterExpiry = async (
    status: LnSwapStatus = LnSwapStatus.SWAP_EXPIRED,
  ): Promise<string | undefined> => {
    const provider = makeProvider();
    await provider.handleStatusUpdate(SWAP_ID, { status });
    await provider.disconnect();
    return (await swapOrderStorage.getByOrderId(SWAP_ID))?.status;
  };

  beforeEach(() => {
    native.refundSubmarineSwap.mockRejectedValue(new LnSwapSignError('no lockup transaction'));
  });

  it('closes the swap without a refund when nothing ever reached the lockup address', async () => {
    await swapOrderStorage.save(expiredSend());
    lockupHistory.mockResolvedValue(false);

    expect(await statusAfterExpiry()).toBe(SwapOrderStatus.ABANDONED);
    expect(lockupHistory).toHaveBeenCalledWith('lockup-address', 'Liquid');
    expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
    expect(mockSocket.unsubscribe).toHaveBeenCalledWith(SWAP_ID);
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });

  it('still refunds when the lockup address has history', async () => {
    await swapOrderStorage.save(expiredSend());
    lockupHistory.mockResolvedValue(true);

    expect(await statusAfterExpiry()).toBe(SwapOrderStatus.EXPIRED);
    expect(native.refundSubmarineSwap).toHaveBeenCalled();
  });

  it('still refunds when the lockup address cannot be checked', async () => {
    await swapOrderStorage.save(expiredSend());
    lockupHistory.mockRejectedValue(new Error('Request timed out after 5000ms'));

    expect(await statusAfterExpiry()).toBe(SwapOrderStatus.EXPIRED);
    expect(native.refundSubmarineSwap).toHaveBeenCalled();
  });

  it.each([LnSwapStatus.INVOICE_FAILED, LnSwapStatus.TX_LOCKUP_FAILED])(
    'refunds on %s without checking the address, since the provider saw a lockup',
    async status => {
      await swapOrderStorage.save(expiredSend());
      lockupHistory.mockResolvedValue(false);

      expect(await statusAfterExpiry(status)).toBe(SwapOrderStatus.FAILED);
      expect(lockupHistory).not.toHaveBeenCalled();
      expect(native.refundSubmarineSwap).toHaveBeenCalled();
    },
  );

  it('refunds a recorded lockup without checking the address', async () => {
    await swapOrderStorage.save(expiredSend({ onchainTxHash: 'lockup-txid' }));

    expect(await statusAfterExpiry()).toBe(SwapOrderStatus.EXPIRED);
    expect(lockupHistory).not.toHaveBeenCalled();
    expect(native.refundSubmarineSwap).toHaveBeenCalled();
  });
});

describe('LightningSwapProvider experimental script-path refunds', () => {
  const cooperativeFlagsPassedToNative = (): boolean[] =>
    native.refundSubmarineSwap.mock.calls.map(call => call[3] as boolean);

  beforeEach(() => {
    native.refundSubmarineSwap.mockResolvedValue('signed-refund');
    native.broadcastViaBoltz.mockResolvedValue('txid-1');
  });

  it('asks the provider to cosign first while the flag is off', async () => {
    await swapOrderStorage.save(failedSubmarine());
    await makeProvider().attemptRefund(SWAP_ID);
    expect(cooperativeFlagsPassedToNative()).toEqual([true]);
  });

  it('waits for the timelock instead of asking the provider while the flag is on', async () => {
    mockSkipCoopRefund = true;
    await swapOrderStorage.save(failedSubmarine({ htlcLocktime: CURRENT_HEIGHT + 10 }));
    await makeProvider().attemptRefund(SWAP_ID);
    expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
  });

  it('refunds through the script path once the timelock has passed while the flag is on', async () => {
    mockSkipCoopRefund = true;
    await swapOrderStorage.save(failedSubmarine());
    await makeProvider().attemptRefund(SWAP_ID);
    expect(cooperativeFlagsPassedToNative()).toEqual([false]);
  });
});

describe('Lightning payment dispatch boundary for plugin checkout', () => {
  const executionOrder = (maxTotal?: number): SwapOrder => ({
    id: 'execution-1',
    status: SwapFlowState.PENDING_EXECUTION,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    quote: {
      id: 'quote-1',
      type: SwapType.LIGHTNING_SWAP,
      sendAsset: Asset.fromId(AssetId.LBTC),
      receiveAsset: Asset.fromId(AssetId.LIGHTNING),
      sendAmount: 250000,
      receiveAmount: 250000,
      exchangeRate: 1,
      networkFee: 24,
      serviceFee: 0,
      minAmount: 1,
      maxAmount: 500000,
      expiresAt: Date.now() + 60000,
      providerData: { invoice: BOLT11_2500U.value, percentageFee: 0, maxTotal },
    },
  });
  beforeEach(async () => {
    (Keychain as unknown as { __reset(): void }).__reset();
    await secureStorage.save(
      SecureStorageKeys.walletMnemonic('wA'),
      VALID_BIP39_MNEMONICS[0].value,
    );
  });
  it.each([
    { amount: 250000, fee: 11, maxTotal: 250010, allowed: false },
    { amount: 250001, fee: 10, maxTotal: 250010, allowed: false },
    { amount: 250000, fee: 10, maxTotal: 250010, allowed: true },
    { amount: 250000, fee: 9, maxTotal: 250010, allowed: true },
    { amount: 250000, fee: undefined, maxTotal: 250010, allowed: false },
    { amount: 250000, fee: -1, maxTotal: 250010, allowed: false },
    { amount: 250000, fee: NaN, maxTotal: 250010, allowed: false },
    { amount: 250000, fee: 10, maxTotal: NaN, allowed: false },
    { amount: 250000, fee: 10, maxTotal: undefined, allowed: true },
  ])(
    'enforces the confirmed total for $amount plus $fee, limit $maxTotal',
    async ({ amount, fee, maxTotal, allowed }) => {
      native.createSubmarineSwap.mockResolvedValue({
        id: SWAP_ID,
        json: JSON.stringify({ swap_script: { locktime: 5000 }, key_index: 1 }),
        scriptAddress: 'lockup-address',
        outAmount: amount,
      } as never);
      const network = {
        getReceiveAddress: async () => ({ address: 'refund-address' }),
        createTransaction: async () => ({ fee }),
        signTransaction: jest.fn(async () => ({})),
        sendTransaction: jest.fn(async () => ({ txhash: 'funded-lockup' })),
      };
      const provider = new LightningSwapProvider();
      provider.initialize(network as unknown as NetworkService);
      const result = await provider.executeSwap(executionOrder(maxTotal));
      expect(result.status).toBe(allowed ? SwapFlowState.EXECUTING : SwapFlowState.FAILED);
      expect(network.signTransaction).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(network.sendTransaction).toHaveBeenCalledTimes(allowed ? 1 : 0);
      if (!allowed) {
        expect(result.paymentDispatched).toBe(false);
        expect(result.error).toMatchObject({ code: 'swap_order_mismatch' });
      }
      expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.onchainTxHash).toBe(
        allowed ? 'funded-lockup' : undefined,
      );
      await provider.disconnect();
    },
  );
  it('estimates the shared confidential P2TR output without a wallet address', async () => {
    const network = {
      createTransaction: jest.fn(async ({ addressees }: { addressees: { address: string }[] }) => {
        const script = liquidAddress.toOutputScript(addressees[0].address);
        return { fee: script.length === 34 ? 30 : 28 };
      }),
    };
    const provider = new LightningSwapProvider();
    provider.initialize(network as unknown as NetworkService);
    expect(await provider.estimateSubmarineLockupFee(250024)).toBe(30);
    const output = network.createTransaction.mock.calls[0][0].addressees[0].address;
    expect(liquidAddress.isConfidential(output)).toBe(true);
    expect(liquidAddress.toOutputScript(output).subarray(0, 2).toString('hex')).toBe('5120');
    expect(native.createSubmarineSwap).not.toHaveBeenCalled();
    await provider.disconnect();
  });

  it.each([LnSwapStatus.CREATED, LnSwapStatus.INVOICE_SET])(
    'reuses an unfunded %s swap after restart and estimates its actual amount',
    async status => {
      native.createSubmarineSwap.mockResolvedValue({
        id: SWAP_ID,
        invoice: BOLT11_2500U.value,
        json: JSON.stringify({
          swap_script: { locktime: 5000, sender_pubkey: PUBLIC_KEY },
          key_index: 1,
        }),
        scriptAddress: 'lockup-address',
        outAmount: 250024,
      } as never);
      const network = {
        getReceiveAddress: async () => ({ address: 'refund-address' }),
        createTransaction: jest.fn(async () => ({ fee: 30 })),
        signTransaction: jest.fn(async () => ({})),
        sendTransaction: jest.fn(async () => ({ txhash: 'funded-once' })),
      };
      let provider = new LightningSwapProvider();
      provider.initialize(network as unknown as NetworkService);
      const refused = await provider.executeSwap(executionOrder(250052));
      expect(refused).toMatchObject({
        status: SwapFlowState.FAILED,
        paymentDispatched: false,
        serviceOrderId: SWAP_ID,
      });
      expect(network.sendTransaction).not.toHaveBeenCalled();
      expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(
        SwapOrderStatus.ABANDONED,
      );
      await provider.disconnect();
      provider = new LightningSwapProvider();
      provider.initialize(network as unknown as NetworkService);
      await provider.resumePollingForActiveOrders();
      expect(mockSocket.subscribe).not.toHaveBeenCalled();
      expect(await swapOrderStorage.getActiveOrders()).toEqual([]);
      expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.isTerminal).toBe(true);
      await (provider as unknown as Internals).handleStatusUpdate(SWAP_ID, {
        status: LnSwapStatus.SWAP_EXPIRED,
      });
      expect(await provider.retrySettlement(SWAP_ID)).toBe('failed');
      expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
      expect(keys.deleteKeys).not.toHaveBeenCalled();
      const retry = executionOrder(250054);
      retry.quote.providerData = {
        ...retry.quote.providerData,
        retrySwapId: refused.serviceOrderId,
      };
      expect(
        await provider.estimateSubmarinePayment(9999, {
          invoice: BOLT11_2500U.value,
          swapId: SWAP_ID,
        }),
      ).toEqual({ lockupAmount: 250024, lockupTxFee: 30 });
      mockGetSwapStatus.mockResolvedValue({ status });
      native.getSwapInfo.mockResolvedValue({
        id: SWAP_ID,
        kind: 'Submarine',
        invoice: BOLT11_2500U.value,
        outAmount: 250024,
        scriptAddress: 'lockup-address',
      } as never);
      keys.getKeypair.mockResolvedValue({ publicKey: PUBLIC_KEY, secretKey: SECRET_KEY });
      keys.getPreimage.mockResolvedValue({ value: '', sha256: 'hash', hash160: 'short-hash' });
      native.getSwapInfo.mockRejectedValueOnce(new Error('not loaded after restart'));
      native.restoreSwap.mockResolvedValue({ id: SWAP_ID, kind: 'Submarine' } as never);
      const restricted = await provider.executeSwap({
        ...retry,
        quote: { ...retry.quote, networkFee: 23 },
      });
      expect(restricted).toMatchObject({
        status: SwapFlowState.FAILED,
        paymentDispatched: false,
        serviceOrderId: SWAP_ID,
        error: { code: SwapProviderErrorCode.SWAP_VERIFICATION_FAILED },
      });
      expect(network.sendTransaction).not.toHaveBeenCalled();
      const sent = await provider.executeSwap(retry);
      expect(native.restoreSwap).toHaveBeenCalledTimes(1);
      expect(JSON.parse(native.restoreSwap.mock.calls[0][0])).toMatchObject({
        id: SWAP_ID,
        invoice: BOLT11_2500U.value,
        out_amount: 250024,
        script_address: 'lockup-address',
      });
      expect(sent.status).toBe(SwapFlowState.EXECUTING);
      expect(native.createSubmarineSwap).toHaveBeenCalledTimes(1);
      expect(network.sendTransaction).toHaveBeenCalledTimes(1);
      expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.onchainTxHash).toBe('funded-once');
      const again = await provider.executeSwap(retry);
      expect(again).toMatchObject({ status: SwapFlowState.FAILED, paymentDispatched: true });
      expect(network.sendTransaction).toHaveBeenCalledTimes(1);
      await provider.disconnect();
    },
  );

  it.each(['creation timed out', 'a swap with this invoice already exists'])(
    'requires a fresh invoice after %s without suggesting a blind payment retry',
    async message => {
      native.createSubmarineSwap.mockRejectedValue(new Error(message));
      const network = { signTransaction: jest.fn(), sendTransaction: jest.fn() };
      const provider = new LightningSwapProvider();
      provider.initialize(network as unknown as NetworkService);
      const result = await provider.executeSwap(executionOrder(250054));
      expect(result).toMatchObject({
        status: SwapFlowState.FAILED,
        paymentDispatched: false,
        paymentNeedsNewInvoice: true,
      });
      expect(result.serviceOrderId).toBeUndefined();
      expect(network.sendTransaction).not.toHaveBeenCalled();
      await provider.disconnect();
    },
  );

  it.each(['wallet', 'invoice', 'funded', 'provider-funded', 'invoice-set-funded'])(
    'refuses an unsafe saved-swap retry: %s',
    async mismatch => {
      await swapOrderStorage.save(
        failedSubmarine({
          status: SwapOrderStatus.WAITING,
          invoice: BOLT11_2500U.value,
          walletId: mismatch === 'wallet' ? 'another-wallet' : 'wA',
          onchainTxHash: mismatch === 'funded' ? 'funded' : undefined,
        }),
      );
      const network = {
        createTransaction: jest.fn(),
        signTransaction: jest.fn(),
        sendTransaction: jest.fn(),
      };
      const provider = new LightningSwapProvider();
      provider.initialize(network as unknown as NetworkService);
      mockGetSwapStatus.mockResolvedValue({
        status:
          mismatch === 'invoice-set-funded' ? LnSwapStatus.INVOICE_SET : LnSwapStatus.TX_MEMPOOL,
        transaction: { id: 'already-funded' },
      });
      const retry = executionOrder(250054);
      retry.quote.providerData = {
        invoice: mismatch === 'invoice' ? 'other-invoice' : BOLT11_2500U.value,
        retrySwapId: SWAP_ID,
        maxTotal: 250054,
      };
      expect(await provider.executeSwap(retry)).toMatchObject({
        status: SwapFlowState.FAILED,
        paymentDispatched: true,
      });
      expect(network.createTransaction).not.toHaveBeenCalled();
      expect(network.sendTransaction).not.toHaveBeenCalled();
      expect(native.createSubmarineSwap).not.toHaveBeenCalled();
      await provider.disconnect();
    },
  );

  it.each(['build', 'sign', 'broadcast'])(
    'reports whether a %s failure may have sent funds',
    async stage => {
      native.createSubmarineSwap.mockResolvedValue({
        id: SWAP_ID,
        json: JSON.stringify({ swap_script: { locktime: 5000 }, key_index: 1 }),
        scriptAddress: 'lockup-address',
        outAmount: 250000,
      } as never);
      const fail = () => Promise.reject(new Error('boundary failure'));
      const network = {
        getReceiveAddress: async () => ({ address: 'refund-address' }),
        createTransaction: stage === 'build' ? fail : async () => ({ fee: 10 }),
        signTransaction: stage === 'sign' ? fail : async () => ({}),
        sendTransaction: jest.fn(fail),
      };
      const provider = new LightningSwapProvider();
      provider.initialize(network as unknown as NetworkService);
      const result = await provider.executeSwap(executionOrder());
      expect(result.errorMessage).toBe('boundary failure');
      expect(result.status).toBe(SwapFlowState.FAILED);
      expect(result.paymentDispatched).toBe(stage === 'broadcast');
      expect(network.sendTransaction).toHaveBeenCalledTimes(stage === 'broadcast' ? 1 : 0);
      expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(
        stage === 'broadcast' ? SwapOrderStatus.PROCESSING : SwapOrderStatus.ABANDONED,
      );
      expect(keys.deleteKeys).not.toHaveBeenCalled();
      await provider.disconnect();
      const resumed = new LightningSwapProvider();
      resumed.initialize(network as unknown as NetworkService);
      mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.INVOICE_SET });
      await resumed.resumePollingForActiveOrders();
      expect(mockSocket.subscribe).toHaveBeenCalledTimes(stage === 'broadcast' ? 1 : 0);
      await resumed.disconnect();
    },
  );
});

describe('LightningSwapProvider reverse lockup already spent', () => {
  const SCRIPT = JSON.stringify({ funding_addrs: 'lq1p-lockup', hashlock: 'c'.repeat(40) });
  const lockedReverse = (over: Partial<SwapOrderInput> = {}): SwapOrderInput =>
    paidReverse({ status: SwapOrderStatus.EXCHANGING, boltzSwapScript: SCRIPT, ...over });

  it('records a claim found on chain instead of signing another', async () => {
    await swapOrderStorage.save(lockedReverse());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'onchain-claim', confirmed: true });

    await makeProvider().attemptClaim(SWAP_ID);

    expect(lockupSpend).toHaveBeenCalledWith('lq1p-lockup', 'c'.repeat(40), 'Liquid');
    expect(native.claimReverseSwap).not.toHaveBeenCalled();
    expect(await swapOrderStorage.getByOrderId(SWAP_ID)).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      claimTxHash: 'onchain-claim',
    });
  });

  it('expires the order when the provider refunded the lockup', async () => {
    await swapOrderStorage.save(lockedReverse());
    lockupSpend.mockResolvedValue({ kind: 'refunded', txid: 'provider-refund', confirmed: true });

    await makeProvider().attemptClaim(SWAP_ID);

    expect(native.claimReverseSwap).not.toHaveBeenCalled();
    const row = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(row?.status).toBe(SwapOrderStatus.EXPIRED);
    expect(row?.refundTxHash).toBe('provider-refund');
    expect(row?.claimTxHash).toBeUndefined();
  });

  it('claims as before when the chain cannot be read', async () => {
    await swapOrderStorage.save(lockedReverse());
    lockupSpend.mockRejectedValue(new Error('Esplora returned HTTP 503'));
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().attemptClaim(SWAP_ID);

    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.claimTxHash).toBe('claim-txid');
  });

  it('settles a manual retry from the chain and reports it settled', async () => {
    await swapOrderStorage.save(lockedReverse());
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'onchain-claim', confirmed: true });
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('settled');
    await provider.disconnect();

    expect(native.claimReverseSwap).not.toHaveBeenCalled();
  });

  it('reports a manual retry failed when the provider refunded the lockup', async () => {
    await swapOrderStorage.save(lockedReverse());
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    lockupSpend.mockResolvedValue({ kind: 'refunded', txid: 'provider-refund', confirmed: true });
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('failed');
    await provider.disconnect();
  });

  it('never records the lockup a settled status carries as the claim', async () => {
    await swapOrderStorage.save(lockedReverse());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'onchain-claim', confirmed: true });

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.INVOICE_SETTLED,
      transaction: { id: 'lockup-txid' },
    } as LnSwapStatusResponse);

    expect(await swapOrderStorage.getByOrderId(SWAP_ID)).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      claimTxHash: 'onchain-claim',
    });
  });

  it('claims a settled swap whose claim never reached the chain', async () => {
    await swapOrderStorage.save(lockedReverse());
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.INVOICE_SETTLED,
      transaction: { id: 'lockup-txid' },
    } as LnSwapStatusResponse);

    expect(native.claimReverseSwap).toHaveBeenCalledTimes(1);
    expect(await swapOrderStorage.getByOrderId(SWAP_ID)).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
    });
  });

  it('keeps the claim open while a settled swap cannot be claimed yet', async () => {
    await swapOrderStorage.save(lockedReverse());
    native.claimReverseSwap.mockRejectedValue(new Error('electrum down'));

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.INVOICE_SETTLED,
      transaction: { id: 'lockup-txid' },
    } as LnSwapStatusResponse);

    const row = await swapOrderStorage.getByOrderId(SWAP_ID);
    expect(row?.status).toBe(SwapOrderStatus.EXCHANGING);
    expect(row?.claimTxHash).toBeUndefined();
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });
});

describe('LightningSwapProvider claiming receive with no claim on record', () => {
  const SCRIPT = JSON.stringify({ funding_addrs: 'lq1p-lockup', hashlock: 'c'.repeat(40) });
  // What the Flutter import and the repair of completed receives leave behind.
  const unrecorded = (): SwapOrderInput =>
    paidReverse({ status: SwapOrderStatus.CLAIMING, boltzSwapScript: SCRIPT });
  const settled = { status: LnSwapStatus.INVOICE_SETTLED } as LnSwapStatusResponse;
  const row = () => swapOrderStorage.getByOrderId(SWAP_ID);

  it('signs and sends a claim while the lockup is unspent', async () => {
    await swapOrderStorage.save(unrecorded());
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
      claimTxHex: 'signed-claim',
    });
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });

  it('completes with the claim the chain shows, without signing another', async () => {
    await swapOrderStorage.save(unrecorded());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'old-claim', confirmed: true });

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      claimTxHash: 'old-claim',
    });
    expect(native.claimReverseSwap).not.toHaveBeenCalled();
  });

  it('keeps claiming when the provider reports the swap expired', async () => {
    await swapOrderStorage.save(unrecorded());
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().handleStatusUpdate(SWAP_ID, {
      status: LnSwapStatus.SWAP_EXPIRED,
    } as LnSwapStatusResponse);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
    });
  });

  it('reads the chain when the provider no longer knows the swap', async () => {
    await swapOrderStorage.save(unrecorded());
    mockGetSwapStatus.mockRejectedValue(
      new HttpError(404, 'could not find swap', { error: 'could not find swap' }),
    );
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'old-claim', confirmed: true });

    await makeProvider().fetchAndUpdateStatus(SWAP_ID, LnSwapKind.REVERSE);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      claimTxHash: 'old-claim',
    });
    expect(keys.deleteKeys).toHaveBeenCalledWith(SWAP_ID, LnSwapKind.REVERSE);
  });

  it('says a receive imported without its keys cannot be claimed from this device', async () => {
    await swapOrderStorage.save(unrecorded());
    keys.getKeypair.mockResolvedValue(null);

    await expect(makeProvider().canSignSettlement(SWAP_ID)).resolves.toBe(false);
  });

  it('says a receive with its keypair and preimage can be claimed', async () => {
    await swapOrderStorage.save(unrecorded());
    keys.getKeypair.mockResolvedValue({ publicKey: '02ab', secretKey: 'cd' });
    keys.getPreimage.mockResolvedValue({ value: 'ef', sha256: '01', hash160: '23' });

    await expect(makeProvider().canSignSettlement(SWAP_ID)).resolves.toBe(true);
  });

  it('signs a new claim for a receive back at exchanging that the provider no longer knows', async () => {
    await swapOrderStorage.save(
      paidReverse({ status: SwapOrderStatus.EXCHANGING, boltzSwapScript: SCRIPT }),
    );
    mockGetSwapStatus.mockRejectedValue(
      new HttpError(404, 'could not find swap', { error: 'could not find swap' }),
    );
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().fetchAndUpdateStatus(SWAP_ID, LnSwapKind.REVERSE);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
    });
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });
});

describe('LightningSwapProvider reverse claim confirmation', () => {
  const SCRIPT = JSON.stringify({ funding_addrs: 'lq1p-lockup', hashlock: 'c'.repeat(40) });
  const broadcastReverse = (over: Partial<SwapOrderInput> = {}): SwapOrderInput =>
    paidReverse({
      status: SwapOrderStatus.CLAIMING,
      boltzSwapScript: SCRIPT,
      claimTxHash: 'claim-txid',
      claimTxHex: 'signed-claim',
      ...over,
    });
  const settled = { status: LnSwapStatus.INVOICE_SETTLED } as LnSwapStatusResponse;
  const row = () => swapOrderStorage.getByOrderId(SWAP_ID);
  const nodeRefusal = (reason: string) =>
    new EsploraBroadcastRejectedError(`sendrawtransaction RPC error -26: ${reason}`);

  it('stores the signed claim and waits for its confirmation after the broadcast', async () => {
    await swapOrderStorage.save(paidReverse({ boltzSwapScript: SCRIPT }));
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
      claimTxHex: 'signed-claim',
    });
    expect(keys.deleteKeys).not.toHaveBeenCalled();
    expect(explorerBroadcast).not.toHaveBeenCalled();
  });

  it('keeps the keys and the swap watched while the claim is in the mempool', async () => {
    await swapOrderStorage.save(broadcastReverse());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'claim-txid', confirmed: false });

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect((await row())?.status).toBe(SwapOrderStatus.CLAIMING);
    expect(keys.deleteKeys).not.toHaveBeenCalled();
    expect(mockSocket.unsubscribe).not.toHaveBeenCalled();
    expect(native.broadcastViaBoltz).not.toHaveBeenCalled();
  });

  it('completes the swap and deletes its keys once the claim is confirmed', async () => {
    await swapOrderStorage.save(broadcastReverse());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'claim-txid', confirmed: true });

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect((await row())?.status).toBe(SwapOrderStatus.COMPLETED);
    expect(keys.deleteKeys).toHaveBeenCalledWith(SWAP_ID, LnSwapKind.REVERSE);
  });

  it('records the confirmed claim when it is not the one it broadcast', async () => {
    await swapOrderStorage.save(broadcastReverse());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'other-claim', confirmed: true });

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      claimTxHash: 'other-claim',
    });
  });

  it.each([
    LnSwapStatus.TX_MEMPOOL,
    LnSwapStatus.TX_CONFIRMED,
    LnSwapStatus.SWAP_EXPIRED,
    LnSwapStatus.TX_FAILED,
  ])('leaves a broadcast claim to the chain when the provider says %s', async status => {
    await swapOrderStorage.save(broadcastReverse());
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'claim-txid', confirmed: false });

    await makeProvider().handleStatusUpdate(SWAP_ID, { status } as LnSwapStatusResponse);

    expect((await row())?.status).toBe(SwapOrderStatus.CLAIMING);
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });

  it('reports a manual retry pending when the stored claim could not be sent again', async () => {
    await swapOrderStorage.save(broadcastReverse());
    mockGetSwapStatus.mockRejectedValue(new Error('offline'));
    native.broadcastViaBoltz.mockRejectedValue(new Error('offline'));
    explorerBroadcast.mockRejectedValue(new EsploraUnavailableError('offline'));
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('pending');
    await provider.disconnect();
  });

  it('reports a manual retry settled when the stored claim was sent again', async () => {
    await swapOrderStorage.save(broadcastReverse());
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    explorerBroadcast.mockResolvedValue('claim-txid');
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('settled');
    await provider.disconnect();
  });

  it('sends the same claim again, to the provider and the explorers, when it dropped', async () => {
    await swapOrderStorage.save(broadcastReverse());
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    explorerBroadcast.mockResolvedValue('claim-txid');

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(native.claimReverseSwap).not.toHaveBeenCalled();
    expect(native.broadcastViaBoltz).toHaveBeenCalledWith(SWAP_ID, 'signed-claim');
    expect(explorerBroadcast).toHaveBeenCalledWith('signed-claim', 'Liquid');
    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
    });
  });

  it.each([
    ['only the provider', 'provider'],
    ['only the explorers', 'explorer'],
  ])('keeps the claim broadcast when %s took the re-send', async (_case, taker) => {
    await swapOrderStorage.save(broadcastReverse());
    if (taker === 'provider') {
      native.broadcastViaBoltz.mockResolvedValue('claim-txid');
      explorerBroadcast.mockRejectedValue(new EsploraUnavailableError('HTTP 503'));
    } else {
      native.broadcastViaBoltz.mockRejectedValue(new LnSwapBroadcastError('provider down'));
      explorerBroadcast.mockResolvedValue('claim-txid');
    }

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHex: 'signed-claim',
    });
  });

  it('signs a new claim on the next pass after the node refused the stored one', async () => {
    await swapOrderStorage.save(broadcastReverse());
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    explorerBroadcast.mockRejectedValueOnce(nodeRefusal('min relay fee not met'));
    const provider = makeProvider();

    await provider.handleStatusUpdate(SWAP_ID, settled);

    expect(native.claimReverseSwap).not.toHaveBeenCalled();
    const dropped = await row();
    expect(dropped?.status).toBe(SwapOrderStatus.EXCHANGING);
    expect(dropped?.claimTxHash).toBeUndefined();
    expect(dropped?.claimTxHex).toBeUndefined();

    native.claimReverseSwap.mockResolvedValue('second-claim');
    native.broadcastViaBoltz.mockResolvedValue('second-txid');
    await provider.handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'second-txid',
      claimTxHex: 'second-claim',
    });
    expect(keys.deleteKeys).not.toHaveBeenCalled();
  });

  it.each(['bad-txns-inputs-missingorspent', 'txn-mempool-conflict', 'txn-already-in-mempool'])(
    'keeps the stored claim when the node says %s',
    async reason => {
      await swapOrderStorage.save(broadcastReverse());
      native.broadcastViaBoltz.mockResolvedValue('claim-txid');
      explorerBroadcast.mockRejectedValue(nodeRefusal(reason));

      await makeProvider().handleStatusUpdate(SWAP_ID, settled);

      expect(native.claimReverseSwap).not.toHaveBeenCalled();
      expect(await row()).toMatchObject({
        status: SwapOrderStatus.CLAIMING,
        claimTxHex: 'signed-claim',
      });
    },
  );

  it('re-sends the signed claim after a broadcast whose outcome it never learned', async () => {
    await swapOrderStorage.save(paidReverse({ boltzSwapScript: SCRIPT }));
    native.claimReverseSwap.mockResolvedValue('signed-claim');
    native.broadcastViaBoltz.mockRejectedValueOnce(new LnSwapBroadcastError('timed out'));
    const provider = makeProvider();

    await provider.handleStatusUpdate(SWAP_ID, settled);
    expect(await row()).toMatchObject({
      status: SwapOrderStatus.EXCHANGING,
      claimTxHex: 'signed-claim',
    });

    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    explorerBroadcast.mockResolvedValue('claim-txid');
    await provider.handleStatusUpdate(SWAP_ID, settled);

    expect(native.claimReverseSwap).toHaveBeenCalledTimes(1);
    expect(await row()).toMatchObject({
      status: SwapOrderStatus.CLAIMING,
      claimTxHash: 'claim-txid',
    });
  });

  it('expires the swap when the provider refunded the lockup under a dropped claim', async () => {
    await swapOrderStorage.save(broadcastReverse());
    lockupSpend.mockResolvedValue({ kind: 'refunded', txid: 'provider-refund', confirmed: true });

    await makeProvider().handleStatusUpdate(SWAP_ID, settled);

    expect(await row()).toMatchObject({
      status: SwapOrderStatus.EXPIRED,
      refundTxHash: 'provider-refund',
    });
    expect(native.broadcastViaBoltz).not.toHaveBeenCalled();
  });

  it('picks a broadcast claim up again on resume and completes it', async () => {
    await swapOrderStorage.save(broadcastReverse());
    mockGetSwapStatus.mockResolvedValue(settled);
    lockupSpend.mockResolvedValue({ kind: 'claimed', txid: 'claim-txid', confirmed: true });
    const provider = makeProvider();

    await provider.resumePollingForActiveOrders();
    await flush();
    await provider.disconnect();

    expect((await row())?.status).toBe(SwapOrderStatus.COMPLETED);
  });

  it('offers the manual claim on a broadcast claim and re-sends it', async () => {
    await swapOrderStorage.save(broadcastReverse());
    mockGetSwapStatus.mockRejectedValue(new Error('provider down'));
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    explorerBroadcast.mockResolvedValue('claim-txid');
    const provider = makeProvider();

    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('settled');
    await provider.disconnect();

    expect(explorerBroadcast).toHaveBeenCalledWith('signed-claim', 'Liquid');
    expect(native.claimReverseSwap).not.toHaveBeenCalled();
  });
});

describe('LightningSwapProvider retry series', () => {
  const SECOND_MS = 1000;
  const MINUTE_MS = 60 * SECOND_MS;
  const HOUR_MS = 60 * MINUTE_MS;
  const DAY_MS = 24 * HOUR_MS;
  const fetches = (): number => mockGetSwapStatus.mock.calls.length;

  beforeEach(() => {
    // setImmediate stays real so `flush` still drains the handler.
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    keys.getKeypair.mockResolvedValue({ publicKey: '02ab', secretKey: 'cd' });
    keys.getPreimage.mockResolvedValue({ value: 'ef', sha256: '01', hash160: '23' });
    // A paid invoice the provider has not locked up yet: no claim to run, no final state.
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.INVOICE_PENDING });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** A paid reverse swap created `ageMs` ago, resumed once. */
  const resumedAt = async (
    ageMs: number,
    over: Partial<SwapOrderInput> = {},
  ): Promise<Internals> => {
    await swapOrderStorage.save(paidReverse(over));
    await databaseService.mutate(['swap_orders'], async tx => {
      tx.execute('UPDATE swap_orders SET created_at = ? WHERE order_id = ?', [
        Date.now() - ageMs,
        SWAP_ID,
      ]);
    });
    const provider = makeProvider();
    await provider.resumePollingForActiveOrders();
    await flush();
    return provider;
  };

  /** Lets `ms` pass on the poller's timer. */
  const after = (ms: number): Promise<void> => jest.advanceTimersByTimeAsync(ms);

  it('fetches once on every resume, even for an order already polled', async () => {
    const provider = await resumedAt(0);
    expect(fetches()).toBe(1);

    await provider.resumePollingForActiveOrders();
    await flush();
    expect(fetches()).toBe(2);
    expect(mockSocket.subscribe).toHaveBeenCalledTimes(1);
    await provider.disconnect();
  });

  it('doubles the delay between fetches', async () => {
    const provider = await resumedAt(0);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(2);

    await after(15 * SECOND_MS);
    expect(fetches()).toBe(2);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(3);

    await after(45 * SECOND_MS);
    expect(fetches()).toBe(3);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(4);
    await provider.disconnect();
  });

  it('settles at one fetch an hour from the tenth fetch', async () => {
    const provider = await resumedAt(0);
    await after(63 * MINUTE_MS + 45 * SECOND_MS);
    expect(fetches()).toBe(9);

    await after(HOUR_MS - SECOND_MS);
    expect(fetches()).toBe(9);
    await after(SECOND_MS);
    expect(fetches()).toBe(10);

    await after(HOUR_MS - SECOND_MS);
    expect(fetches()).toBe(10);
    await after(SECOND_MS);
    expect(fetches()).toBe(11);
    await provider.disconnect();
  });

  it('starts a fresh series for an old order on a cold start', async () => {
    const provider = await resumedAt(2 * DAY_MS);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(2);
    await provider.disconnect();
  });

  it('keeps the series across a foreground resume', async () => {
    const provider = await resumedAt(0);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(2);

    await provider.resumePollingForActiveOrders();
    await flush();
    expect(fetches()).toBe(3);

    // 15 s into a 30 s delay: the resume fetch did not start the series over.
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(3);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(4);
    await provider.disconnect();
  });

  it('lets a resume fetch take the turn of an overdue tick', async () => {
    const provider = await resumedAt(0);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(2);

    // A long background stay: the clock moves on while the timer does not, then the app
    // resumes and the overdue tick fires right after.
    jest.setSystemTime(Date.now() + 10 * MINUTE_MS);
    await provider.resumePollingForActiveOrders();
    await flush();
    expect(fetches()).toBe(3);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(3);
    await provider.disconnect();
  });

  it('polls every 15 seconds while the invoice is unpaid', async () => {
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.CREATED });
    const provider = await resumedAt(0, { status: SwapOrderStatus.WAITING });
    await after(5 * MINUTE_MS);
    expect(fetches()).toBe(21);

    // The payment arrives: the series starts here, from the fetch that saw it.
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.INVOICE_PENDING });
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(22);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(23);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(23);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(24);
    await provider.disconnect();
  });

  it("starts the series over when the provider's status moves", async () => {
    const provider = await resumedAt(0);
    await after(3 * HOUR_MS);
    expect(fetches()).toBe(10);

    // The lockup appears and its claim fails: the stored status stays PROCESSING.
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.TX_MEMPOOL });
    native.claimReverseSwap.mockRejectedValue(new Error('electrum down'));
    await after(3 * MINUTE_MS + 45 * SECOND_MS);
    expect(fetches()).toBe(11);
    expect(native.claimReverseSwap).toHaveBeenCalledTimes(1);

    // Without the restart the next claim would be an hour away.
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(12);
    expect(native.claimReverseSwap).toHaveBeenCalledTimes(2);
    await provider.disconnect();
  });

  it('retries a moved status at the next tick despite the fetch latency', async () => {
    // The status answers 300 ms after the tick, as a real round trip does.
    const slowStatus = (status: LnSwapStatus) => (): Promise<LnSwapStatusResponse> =>
      new Promise(resolve => setTimeout(() => resolve({ status } as LnSwapStatusResponse), 300));
    mockGetSwapStatus.mockImplementation(slowStatus(LnSwapStatus.INVOICE_PENDING));
    const provider = await resumedAt(0);
    await after(3 * HOUR_MS);
    expect(fetches()).toBe(10);

    mockGetSwapStatus.mockImplementation(slowStatus(LnSwapStatus.INVOICE_PAID));
    await after(3 * MINUTE_MS + 45 * SECOND_MS);
    expect(fetches()).toBe(11);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(12);
    await provider.disconnect();
  });

  it('keeps the series when only the stored status flips under one provider status', async () => {
    // The provider still reports the lockup confirmed while the chain shows its refund: every
    // fetch writes EXPIRED from the chain and EXCHANGING from the status.
    mockGetSwapStatus.mockResolvedValue({ status: LnSwapStatus.TX_CONFIRMED });
    lockupSpend.mockResolvedValue({ kind: 'refunded', txid: 'provider-refund', confirmed: true });
    const provider = await resumedAt(0, {
      status: SwapOrderStatus.EXCHANGING,
      boltzSwapScript: JSON.stringify({ funding_addrs: 'lq1p-lockup', hashlock: 'c'.repeat(40) }),
    });

    await after(30 * MINUTE_MS);
    expect(fetches()).toBe(7);
    expect(lockupSpend).toHaveBeenCalledTimes(7);
    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.EXPIRED);
    await provider.disconnect();
  });

  it('fetches at once when the clock is set back', async () => {
    const provider = await resumedAt(0);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(2);

    jest.setSystemTime(Date.now() - 2 * HOUR_MS);
    await after(15 * SECOND_MS);
    expect(fetches()).toBe(3);
    await provider.disconnect();
  });

  it('fetches once and starts no poller for an order past the window', async () => {
    const provider = await resumedAt(29 * DAY_MS);
    expect(fetches()).toBe(1);
    expect(provider.activePolling.size).toBe(0);
    expect(mockSocket.subscribe).not.toHaveBeenCalled();

    await after(HOUR_MS);
    expect(fetches()).toBe(1);
    await provider.disconnect();
  });

  it('retires a poller whose order ages past the window', async () => {
    const provider = await resumedAt(28 * DAY_MS - HOUR_MS);
    expect(provider.activePolling.size).toBe(1);

    await after(HOUR_MS);
    expect(provider.activePolling.size).toBe(0);
    expect(mockSocket.unsubscribe).toHaveBeenCalledWith(SWAP_ID);
    const before = fetches();
    await after(2 * HOUR_MS);
    expect(fetches()).toBe(before);
    await provider.disconnect();
  });
});

describe('LightningSwapProvider when the provider names the lockup of a new send', () => {
  const INVOICE = BOLT11_2500U.value;
  const INVOICE_AMOUNT = 250_000;
  /** 0.125% makes the service fee on this invoice fractional (312.5 sats); the provider rounds it up. */
  const APPROVED_FEES = { percentageFee: 0.00125, minerFee: 21 };
  const MAX_LOCKUP = INVOICE_AMOUNT + 313 + APPROVED_FEES.minerFee;

  const lockupNetwork = () => ({
    getReceiveAddress: async () => ({ address: 'lq1wallet' }),
    createTransaction: jest.fn(async () => ({ fee: 30, transaction_vsize: 300 })),
    signTransaction: jest.fn(async (tx: unknown) => tx),
    sendTransaction: jest.fn(async () => ({ txhash: 'lockup-txid' })),
  });

  const execute = async (order: SwapOrder) => {
    const network = lockupNetwork();
    const provider = makeProvider(network);
    const result = await provider.executeSwap(order);
    await flush();
    await provider.disconnect();
    return { result, network };
  };

  const submarineSwap = (outAmount: number) => ({
    id: 'sub-1',
    invoice: INVOICE,
    outAmount,
    scriptAddress: 'lockup-address',
    blindingKey: 'blinding-key',
    json: JSON.stringify({
      key_index: 7,
      swap_script: { locktime: 3000 },
      keys: { public_key: 'pub', secret_key: 'sec' },
    }),
  });

  const submarineOrder = (approvedFees?: {
    percentageFee: number;
    minerFee: number;
  }): SwapOrder => ({
    id: 'order-1',
    quote: {
      id: 'quote-1',
      type: SwapType.LIGHTNING_SWAP,
      sendAsset: lbtcAsset,
      receiveAsset: lightningAsset,
      sendAmount: INVOICE_AMOUNT,
      receiveAmount: INVOICE_AMOUNT,
      exchangeRate: 1,
      networkFee: APPROVED_FEES.minerFee,
      serviceFee: 313,
      minAmount: 1_000,
      maxAmount: 500_000,
      expiresAt: Date.now() + 600_000,
      providerData: {
        isSubmarineSwap: true,
        percentageFee: APPROVED_FEES.percentageFee,
        invoice: INVOICE,
        ...(approvedFees && { approvedFees }),
      },
    },
    status: SwapFlowState.PENDING_EXECUTION,
    createdAt: 0,
    updatedAt: 0,
  });

  beforeEach(async () => {
    // The suite-wide resetAllMocks strips the keychain double's implementations too.
    globalThis.__keychainMock?.__reset();
    await secureStorage.save(
      SecureStorageKeys.walletMnemonic('wA'),
      `${'abandon '.repeat(11)}about`,
    );
  });

  it('funds a lockup of exactly the invoice plus the approved fees', async () => {
    native.createSubmarineSwap.mockResolvedValue(submarineSwap(MAX_LOCKUP));

    const { result, network } = await execute(submarineOrder(APPROVED_FEES));

    expect(result.status).toBe(SwapFlowState.EXECUTING);
    expect(network.createTransaction).toHaveBeenCalledWith({
      addressees: [
        { address: 'lockup-address', satoshi: MAX_LOCKUP, asset_id: AssetLiquidId.LBTC },
      ],
    });
  });

  it.each([MAX_LOCKUP + 1, MAX_LOCKUP - 0.5])(
    'refuses an excessive or fractional lockup of %s without saving or funding it',
    async amount => {
      native.createSubmarineSwap.mockResolvedValue(submarineSwap(amount));

      const { result, network } = await execute(submarineOrder(APPROVED_FEES));

      expect(result.status).toBe(SwapFlowState.FAILED);
      expect(result.error).toBeInstanceOf(SwapProviderError);
      expect(result.error).toMatchObject({ code: SwapProviderErrorCode.SWAP_VERIFICATION_FAILED });
      expect(network.createTransaction).not.toHaveBeenCalled();
      expect(network.sendTransaction).not.toHaveBeenCalled();
      expect(await swapOrderStorage.getByOrderId('sub-1')).toBeNull();
      expect(keys.saveKeypair).not.toHaveBeenCalled();
    },
  );

  it('holds the provider to the fees Review showed rather than to its own quote', async () => {
    native.createSubmarineSwap.mockResolvedValue(submarineSwap(MAX_LOCKUP));

    const { result, network } = await execute(
      submarineOrder({ percentageFee: 0.001, minerFee: APPROVED_FEES.minerFee }),
    );

    expect(result.status).toBe(SwapFlowState.FAILED);
    expect(network.createTransaction).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'a string', minerFee: String(APPROVED_FEES.minerFee) },
    { label: 'Infinity', minerFee: Infinity },
  ])('refuses even an exact lockup when an approved fee is $label', async ({ minerFee }) => {
    native.createSubmarineSwap.mockResolvedValue(submarineSwap(MAX_LOCKUP));

    const { result, network } = await execute(
      submarineOrder({ ...APPROVED_FEES, minerFee: minerFee as number }),
    );

    expect(result.status).toBe(SwapFlowState.FAILED);
    expect(network.createTransaction).not.toHaveBeenCalled();
  });

  it.each([
    { lockup: MAX_LOCKUP, status: SwapFlowState.EXECUTING },
    { lockup: MAX_LOCKUP + 1, status: SwapFlowState.FAILED },
  ])(
    'holds the provider to its own quote when no fees were approved ($lockup sats: $status)',
    async ({ lockup, status }) => {
      native.createSubmarineSwap.mockResolvedValue(submarineSwap(lockup));

      const { result } = await execute(submarineOrder());

      expect(result.status).toBe(status);
    },
  );
});

describe('LightningSwapProvider with saved secrets that cannot settle the swap', () => {
  const OTHER_SECRET_KEY = '00'.repeat(31) + '02';

  type Settle = (provider: Internals, status: LnSwapStatus) => Promise<unknown>;
  const onStatus: Settle = (provider, status) => provider.handleStatusUpdate(SWAP_ID, { status });
  const onClaimNow: Settle = provider => provider.retrySettlement(SWAP_ID);

  it.each([
    {
      swap: 'a reverse swap whose preimage misses the hashlock',
      order: paidReverse({ boltzSwapScript: REVERSE_SCRIPT }),
      secretKey: SECRET_KEY,
      preimage: 'cd'.repeat(32),
      status: LnSwapStatus.TX_CONFIRMED,
      settle: onStatus,
    },
    {
      swap: 'a reverse swap whose key is not the claim key, on Claim now',
      order: paidReverse({ status: SwapOrderStatus.EXCHANGING, boltzSwapScript: REVERSE_SCRIPT }),
      secretKey: OTHER_SECRET_KEY,
      preimage: PREIMAGE,
      status: LnSwapStatus.TX_CONFIRMED,
      settle: onClaimNow,
    },
    {
      swap: 'a submarine swap whose key is not the refund key',
      order: failedSubmarine({ boltzSwapScript: JSON.stringify({ sender_pubkey: PUBLIC_KEY }) }),
      secretKey: OTHER_SECRET_KEY,
      preimage: '',
      status: LnSwapStatus.SWAP_EXPIRED,
      settle: onStatus,
    },
  ])(
    'fails $swap before the native module sees it, and keeps its keys',
    async ({ order, secretKey, preimage, status, settle }) => {
      await swapOrderStorage.save(order);
      native.getSwapInfo.mockRejectedValue(new Error('not in memory'));
      keys.getKeypair.mockResolvedValue({ publicKey: PUBLIC_KEY, secretKey });
      keys.getPreimage.mockResolvedValue({ value: preimage, sha256: '', hash160: '' });
      const provider = makeProvider();

      await settle(provider, status);
      // The socket and the poller deliver the same status, so it arrives again.
      await provider.handleStatusUpdate(SWAP_ID, { status });
      await provider.disconnect();

      expect(await swapOrderStorage.getByOrderId(SWAP_ID)).toMatchObject({
        status: SwapOrderStatus.FAILED,
        errorMessage: SwapOrderErrorMessage.SWAP_SECRETS_MISMATCH,
      });
      expect(native.restoreSwap).not.toHaveBeenCalled();
      expect(native.claimReverseSwap).not.toHaveBeenCalled();
      expect(native.refundSubmarineSwap).not.toHaveBeenCalled();
      expect(keys.getKeypair).toHaveBeenCalledTimes(1);
      expect(keys.deleteKeys).not.toHaveBeenCalled();
    },
  );

  it('still refunds a submarine swap whose provider only names the mismatch', async () => {
    const locktime = CURRENT_HEIGHT + 10;
    let height = CURRENT_HEIGHT;
    await swapOrderStorage.save(
      failedSubmarine({ status: SwapOrderStatus.PROCESSING, htlcLocktime: locktime }),
    );
    // The provider will not cosign, so only the script path after the timelock refunds.
    native.refundSubmarineSwap.mockImplementation(async (_id, _address, _fee, cooperative) => {
      if (cooperative) throw new LnSwapSignError('cosign refused');
      return 'signed-refund';
    });
    native.broadcastViaBoltz.mockResolvedValue('refund-txid');
    const provider = makeProvider({ getCurrentBlockHeight: () => height });
    const failed = {
      status: LnSwapStatus.INVOICE_FAILED,
      failureReason: SwapOrderErrorMessage.SWAP_SECRETS_MISMATCH,
    };

    await provider.handleStatusUpdate(SWAP_ID, failed);
    height = locktime;
    await provider.handleStatusUpdate(SWAP_ID, failed);
    await provider.disconnect();

    expect(await swapOrderStorage.getByOrderId(SWAP_ID)).toMatchObject({
      status: SwapOrderStatus.REFUNDED,
      refundTxHash: 'refund-txid',
    });
  });
});

describe('LightningSwapProvider reverse lockup checks', () => {
  const INVOICE_AMOUNT = 10_000;

  it('fails the order and never claims again when the claim refuses the lockup', async () => {
    await swapOrderStorage.save(paidReverse());
    native.claimReverseSwap.mockRejectedValue(new LnSwapLockupRejectedError('below promised'));
    const provider = makeProvider();

    await provider.handleStatusUpdate(SWAP_ID, { status: LnSwapStatus.TX_MEMPOOL });
    await provider.handleStatusUpdate(SWAP_ID, { status: LnSwapStatus.TX_CONFIRMED });
    expect(native.claimReverseSwap).toHaveBeenCalledTimes(1);
    await expect(provider.retrySettlement(SWAP_ID)).resolves.toBe('failed');
    await provider.disconnect();

    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.FAILED);
    expect(native.broadcastViaBoltz).not.toHaveBeenCalled();
  });

  it('waits for a lockup its Electrum does not show yet, then claims it', async () => {
    await swapOrderStorage.save(paidReverse());
    native.claimReverseSwap
      .mockRejectedValueOnce(new LnSwapLockupNotFoundError('no lockup'))
      .mockResolvedValueOnce('signed-claim');
    native.broadcastViaBoltz.mockResolvedValue('claim-txid');
    const provider = makeProvider();

    await provider.handleStatusUpdate(SWAP_ID, { status: LnSwapStatus.TX_MEMPOOL });
    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.status).toBe(SwapOrderStatus.PROCESSING);
    await provider.handleStatusUpdate(SWAP_ID, { status: LnSwapStatus.TX_CONFIRMED });
    await provider.disconnect();

    expect(native.claimReverseSwap.mock.calls.map(call => call[3])).toEqual([true, true]);
    expect((await swapOrderStorage.getByOrderId(SWAP_ID))?.claimTxHash).toBe('claim-txid');
  });

  it.each([
    ['the stored promise', { lnLockupAmount: 9_950 }, 9_950],
    ['the legacy floor', {}, 9_844],
  ])('restores a reverse swap for its claim with %s', async (_, over, expected) => {
    await swapOrderStorage.save(
      paidReverse({
        depositAmount: String(INVOICE_AMOUNT),
        boltzSwapScript: REVERSE_SCRIPT,
        ...over,
      }),
    );
    native.getSwapInfo.mockRejectedValue(new Error('not in memory'));
    native.restoreSwap.mockResolvedValue({ kind: 'Reverse' } as never);
    native.claimReverseSwap.mockRejectedValue(new LnSwapLockupNotFoundError('no lockup'));
    keys.getKeypair.mockResolvedValue({ publicKey: PUBLIC_KEY, secretKey: SECRET_KEY });
    keys.getPreimage.mockResolvedValue({ value: PREIMAGE, sha256: 's', hash160: HASHLOCK });

    await makeProvider().attemptClaim(SWAP_ID);

    const restored = JSON.parse(native.restoreSwap.mock.calls[0][0]);
    expect(restored.onchain_amount).toBe(expected);
  });

  describe('at creation', () => {
    // Floor: 10 000 − 25 service − 27 lockup = 9 948.
    const pairFees = { percentage: 0.25, minerFees: { lockup: 27, claim: 19 } };

    const createWithPromise = async (
      onchainAmount: number | null,
      fees: unknown = pairFees,
    ): Promise<SwapOrder> => {
      // The suite's resetAllMocks also clears the keychain mock's in-memory store.
      globalThis.__keychainMock?.__reset();
      await secureStorage.save(
        SecureStorageKeys.walletMnemonic('wA'),
        'abandon '.repeat(11) + 'about',
      );
      native.createReverseSwap.mockResolvedValue({
        id: SWAP_ID,
        invoice: 'lnbc1invoice',
        outAmount: INVOICE_AMOUNT,
        scriptAddress: 'lq1swapscript',
        blindingKey: 'bk',
        json: JSON.stringify({
          key_index: 7,
          onchain_amount: onchainAmount,
          keys: { public_key: 'pub', secret_key: 'sec' },
          swap_script: { locktime: 3_000_000, funding_addrs: 'lq1swapscript' },
        }),
        preimage: { value: 'v', sha256: 's', hash160: 'h' },
      });
      const provider = makeProvider({
        getReceiveAddress: async () => ({ address: 'lq1claim' }),
      });
      const result = await provider.executeSwap({
        id: 'flow-1',
        status: SwapFlowState.EXECUTING,
        createdAt: 0,
        updatedAt: 0,
        quote: {
          id: 'q',
          type: SwapType.LIGHTNING_SWAP,
          sendAsset: Asset.fromId(AssetId.LIGHTNING),
          receiveAsset: Asset.fromId(AssetId.LBTC),
          sendAmount: INVOICE_AMOUNT,
          receiveAmount: 9_956,
          exchangeRate: 1,
          networkFee: 19,
          serviceFee: 25,
          minAmount: 0,
          maxAmount: 0,
          expiresAt: 0,
          providerData: { isSubmarineSwap: false, percentageFee: 0.0025, pairFees: fees },
        },
      });
      await provider.disconnect();
      return result;
    };

    it.each([
      ['refuses a promise below the floor', 9_947, false],
      ['refuses a swap.json without a promise', null, false],
      ['accepts a promise at the floor', 9_948, true],
    ])('%s', async (_, onchainAmount, saved) => {
      const result = await createWithPromise(onchainAmount);

      expect({ status: result.status, error: result.errorMessage }).toMatchObject({
        status: saved ? SwapFlowState.EXECUTING : SwapFlowState.FAILED,
      });
      const order = await swapOrderStorage.getByOrderId(SWAP_ID);
      expect(order?.lnLockupAmount).toBe(saved ? onchainAmount : undefined);
      expect(result.providerData).toEqual(saved ? { lockupAmount: onchainAmount } : undefined);
    });

    it('keeps the floor when the pair reports fees that are not numbers', async () => {
      const result = await createWithPromise(1, { percentage: NaN, minerFees: { lockup: 'x' } });

      expect(result.status).toBe(SwapFlowState.FAILED);
      expect(await swapOrderStorage.getByOrderId(SWAP_ID)).toBeNull();
    });
  });
});
