import { act, renderHook } from '@testing-library/react-native';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { GdkTransactionType } from '../../src/services/gdk/models/GdkTransaction';
import type { GdkTransaction } from '../../src/services/gdk/models/GdkTransaction';
import { SwapOrder } from '../../src/services/database/models/SwapOrder';
import { FULL_SWAP_ORDER } from '../kit/models';
import { SwapOrderStatus } from '../../src/services/swap/types';
import { TransactionType } from '../../src/services/transactions/types';

jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { satoshiToFiat: jest.fn() },
}));

let mockWalletId = 'w1';
let mockGdkByAssetId: Record<string, GdkTransaction[]> = {};
const mockGetOrders = jest.fn();
const mockNoGhosts: never[] = [];

jest.mock('../../src/services/wallet/hooks/useWallet', () => ({
  useWallet: () => ({ getTransactions: (asset: Asset) => mockGdkByAssetId[asset.id] ?? [] }),
}));
jest.mock('../../src/services/useApp', () => ({
  useApp: () => ({ currentWallet: { id: mockWalletId } }),
}));
jest.mock('../../src/services/price/hooks/useExchangeRate', () => ({
  useExchangeRate: () => ({ rate: null }),
}));
jest.mock('../../src/services/utils/useUtils', () => ({
  useUtils: () => ({ displayUnit: 'BTC' }),
}));
jest.mock('../../src/services/swap/SwapOrderStorage', () => ({
  SwapOrderStatus: jest.requireActual('../../src/services/swap/types').SwapOrderStatus,
  swapOrderStorage: {
    getByTxHashes: (...args: unknown[]) => mockGetOrders(...args),
    updateStatus: () => Promise.resolve(),
  },
}));
jest.mock('../../src/services/transactions/TransactionMetadataStorage', () => ({
  transactionMetadataStorage: { getByTxHashes: () => Promise.resolve(new Map()) },
}));
jest.mock('../../src/services/transactions/hooks/useGhostSwapTransactions', () => ({
  useGhostSwapTransactions: () => mockNoGhosts,
}));
jest.mock('../../src/services/transactions/hooks/useGhostSendTransactions', () => ({
  useGhostSendTransactions: () => mockNoGhosts,
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { useTransactions } = require('../../src/services/transactions/hooks/useTransactions');
/* eslint-enable @typescript-eslint/no-require-imports */

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);

function deferredOrders() {
  let resolve!: (value: Map<string, SwapOrder>) => void;
  mockGetOrders.mockReturnValue(new Promise(r => (resolve = r)));
  return async () => await act(async () => resolve(new Map()));
}

beforeEach(() => {
  mockGetOrders.mockReset();
  mockWalletId = 'w1';
  mockGdkByAssetId = {
    [btc.id]: [
      {
        txhash: 'a',
        type: GdkTransactionType.INCOMING,
        satoshi: { [btc.toLiquidId()]: 1000 },
        created_at_ts: 0,
        block_height: 1,
      } as unknown as GdkTransaction,
    ],
  };
});

describe('useTransactions isEnrichmentLoaded', () => {
  it('is false until the swap orders for the listed hashes have been read', async () => {
    const resolveOrders = deferredOrders();
    const { result } = await renderHook(() => useTransactions(btc));
    expect(result.current.isEnrichmentLoaded).toBe(false);

    await resolveOrders();

    expect(result.current.isEnrichmentLoaded).toBe(true);
  });

  it('does not carry over a wallet switch with the same hash set', async () => {
    mockGetOrders.mockResolvedValue(new Map());
    const { result, rerender } = await renderHook(() => useTransactions(btc));
    await act(async () => {});
    expect(result.current.isEnrichmentLoaded).toBe(true);

    const resolveOrders = deferredOrders();
    mockWalletId = 'w2';
    await rerender({});
    expect(result.current.isEnrichmentLoaded).toBe(false);

    await resolveOrders();
    expect(result.current.isEnrichmentLoaded).toBe(true);
  });

  it('stays unloaded after a failed order read, and recovers on the next successful one', async () => {
    mockGetOrders.mockRejectedValue(new Error('SQLITE_IOERR'));
    const { result, rerender } = await renderHook(() => useTransactions(btc));
    await act(async () => {});
    expect(result.current.isEnrichmentLoaded).toBe(false);

    mockGetOrders.mockResolvedValue(new Map());
    mockGdkByAssetId[btc.id] = [
      ...mockGdkByAssetId[btc.id],
      {
        txhash: 'b',
        type: GdkTransactionType.INCOMING,
        satoshi: { [btc.toLiquidId()]: 1000 },
        created_at_ts: 1,
        block_height: 2,
      } as unknown as GdkTransaction,
    ];
    await rerender({});
    await act(async () => {});

    expect(result.current.isEnrichmentLoaded).toBe(true);
  });

  it('counts an empty history as loaded', async () => {
    mockGdkByAssetId = {};
    const { result } = await renderHook(() => useTransactions(btc));

    expect(result.current.isEnrichmentLoaded).toBe(true);
  });
});

describe('useTransactions Lightning send', () => {
  const invoice = 'lnbc10u1-paid-invoice';

  // The lockup is the invoice plus the provider's cut; GDK sees only our lockup tx and its fee.
  const lightningSend = (overrides: Partial<SwapOrder>) =>
    new SwapOrder({
      ...FULL_SWAP_ORDER,
      depositAddress: 'lq1-swap-lockup',
      depositAmount: '1023',
      settleAmount: '1000',
      settleAddress: invoice,
      invoice,
      lnurlSource: undefined,
      refundTxHash: undefined,
      ...overrides,
    });

  beforeEach(() => {
    mockGdkByAssetId = {
      [lbtc.id]: [
        {
          txhash: 'lockup',
          type: GdkTransactionType.OUTGOING,
          satoshi: { [lbtc.toLiquidId()]: 1053 },
          fee: 30,
          outputs: [{ address: 'ex1-swap-lockup' }],
          created_at_ts: 0,
          block_height: 1,
        } as unknown as GdkTransaction,
      ],
    };
  });

  it.each([
    ['the invoice when paid directly', undefined, invoice],
    ['the Lightning address the user typed', 'satoshi@example.com', 'satoshi@example.com'],
  ])('names %s as the recipient, never the swap address', async (_, lnurlSource, recipient) => {
    mockGetOrders.mockResolvedValue(new Map([['lockup', lightningSend({ lnurlSource })]]));
    const { result } = await renderHook(() => useTransactions(lbtc));
    await act(async () => {});

    expect(result.current.transactions[0].receiveAddress).toBe(recipient);
  });

  it('reports the full invoice as delivered and every sat above it as fees', async () => {
    mockGetOrders.mockResolvedValue(new Map([['lockup', lightningSend({})]]));
    const { result } = await renderHook(() => useTransactions(lbtc));
    await act(async () => {});

    const [tx] = result.current.transactions;
    expect(tx.recipientGetsAmount).toBe(1000);
    // 23 provider cut (1023 - 1000) + 30 lockup tx fee.
    expect(tx.feeAmount).toBe(53);
  });

  it('charges only the lockup tx fee on a failed send, which the provider refunds', async () => {
    mockGetOrders.mockResolvedValue(
      new Map([['lockup', lightningSend({ status: SwapOrderStatus.FAILED })]]),
    );
    const { result } = await renderHook(() => useTransactions(lbtc));
    await act(async () => {});

    expect(result.current.transactions[0].feeAmount).toBe(30);
  });
});

describe('useTransactions fee rows', () => {
  it("lists a Liquid chip sweep's L-BTC leg as a fee for receiving the swept asset", async () => {
    mockGetOrders.mockResolvedValue(new Map());
    mockGdkByAssetId = {
      [lbtc.id]: [
        {
          txhash: 'sweep',
          type: GdkTransactionType.MIXED,
          fee: 36,
          satoshi: { [lbtc.toLiquidId()]: -36, [usdt.toLiquidId()]: 100_000_000 },
          created_at_ts: 0,
          block_height: 1,
        } as unknown as GdkTransaction,
      ],
    };

    const { result } = await renderHook(() => useTransactions(lbtc));
    await act(async () => {});

    const [row] = result.current.transactions;
    expect(row.type).toBe(TransactionType.FEE);
    expect(row.feeForAsset?.id).toBe(AssetId.USDT_LIQUID);
    expect(row.feePurpose).toBe('receive');
    expect(row.amountFormatted).not.toContain('-');
  });
});
