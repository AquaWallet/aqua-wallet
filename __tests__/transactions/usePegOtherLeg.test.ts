import { renderHook } from '@testing-library/react-native';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { TransactionType, type Transaction } from '../../src/services/transactions/types';

let mockListsByAssetId: Record<string, Transaction[]> = {};
let mockIsEnrichmentLoaded = true;
const mockLookedUpAssetIds: string[] = [];

jest.mock('../../src/services/transactions/hooks/useBlockHeight', () => ({
  useBlockHeight: () => 0,
}));
jest.mock('../../src/services/transactions/hooks/useTransactions', () => ({
  useTransactions: (asset: Asset) => {
    mockLookedUpAssetIds.push(asset.id);
    return {
      transactions: mockListsByAssetId[asset.id] ?? [],
      isEnrichmentLoaded: mockIsEnrichmentLoaded,
    };
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const {
  usePegOtherLeg,
  pegDepositAddress,
} = require('../../src/services/transactions/hooks/usePegOtherLeg');
/* eslint-enable @typescript-eslint/no-require-imports */

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);

const leg = (over: Partial<Transaction>): Transaction => ({
  id: 'deposit',
  txHash: 'deposit',
  type: TransactionType.PEG,
  timestamp: 0,
  amount: 1000,
  amountFormatted: '1000',
  amountCompactFormatted: '1000',
  isPending: false,
  asset: btc,
  fromAsset: btc,
  toAsset: lbtc,
  orderId: 'order',
  ...over,
});

const deposit = leg({});
const payout = leg({ id: 'payout', txHash: 'payout', asset: lbtc });
// A failed peg-in pays the BTC back, so the refund sits beside the deposit.
const refund = leg({ id: 'refund', txHash: 'refund', isRefund: true });

const otherLegOf = async (transaction: Transaction, previousLeg?: Transaction) =>
  (await renderHook(() => usePegOtherLeg(transaction, previousLeg))).result.current.otherLeg;

beforeEach(() => {
  mockListsByAssetId = {};
  mockIsEnrichmentLoaded = true;
  mockLookedUpAssetIds.length = 0;
});

describe('usePegOtherLeg', () => {
  it("finds the other chain's leg of the same order, from either side", async () => {
    const otherOrderPayout = leg({
      id: 'other',
      txHash: 'other',
      asset: lbtc,
      orderId: 'other order',
    });
    mockListsByAssetId = { [btc.id]: [refund, deposit], [lbtc.id]: [otherOrderPayout, payout] };

    expect(await otherLegOf(deposit)).toBe(payout);
    expect(await otherLegOf(payout)).toBe(deposit);

    // A pending peg's payout is still a ghost row, with no tx hash yet.
    const ghost = leg({ id: 'ghost_peg_order', txHash: undefined, asset: lbtc, isPending: true });
    mockListsByAssetId = { [lbtc.id]: [ghost] };
    expect(await otherLegOf(deposit)).toBe(ghost);
  });

  it('has no other leg for an atomic swap, and loads no second history for it', async () => {
    const swap = leg({ type: TransactionType.SWAP, asset: lbtc, fromAsset: lbtc, toAsset: usdt });
    mockListsByAssetId = { [usdt.id]: [{ ...swap, asset: usdt }] };

    expect(await otherLegOf(swap)).toBeNull();
    expect(mockLookedUpAssetIds.every(id => id === AssetId.UNKNOWN)).toBe(true);
  });

  it('reports a missing leg as unresolved until the other history has loaded its orders', async () => {
    mockIsEnrichmentLoaded = false;
    const { result, rerender } = await renderHook(() => usePegOtherLeg(payout));
    expect(result.current).toEqual({ otherLeg: null, isResolved: false });

    mockIsEnrichmentLoaded = true;
    await rerender({});

    expect(result.current).toEqual({ otherLeg: null, isResolved: true });
  });
});

describe('pegDepositAddress', () => {
  const resolvedNone = { otherLeg: null, isResolved: true };
  const withAddresses = (tx: Transaction, depositAddress: string) =>
    ({ ...tx, depositAddress, receiveAddress: 'first-output' } as Transaction);

  it('shows the address on the deposit leg, falling back to its first output', () => {
    const pair = { otherLeg: payout, isResolved: true };
    expect(pegDepositAddress(withAddresses(deposit, 'deposit-addr'), pair)).toBe('deposit-addr');
    expect(pegDepositAddress(withAddresses(deposit, ''), pair)).toBe('first-output');
  });

  it('shows it on a payout only with no deposit leg, once that is known, and never its output', () => {
    const lonePayout = withAddresses(payout, 'deposit-addr');
    expect(pegDepositAddress(lonePayout, resolvedNone)).toBe('deposit-addr');
    expect(pegDepositAddress(lonePayout, { otherLeg: null, isResolved: false })).toBeUndefined();
    expect(pegDepositAddress(lonePayout, { otherLeg: deposit, isResolved: true })).toBeUndefined();
    expect(pegDepositAddress(withAddresses(payout, ''), resolvedNone)).toBeUndefined();
  });

  it('has none for an atomic swap', () => {
    const swap = leg({ type: TransactionType.SWAP, depositAddress: 'x' });
    expect(pegDepositAddress(swap, resolvedNone)).toBeUndefined();
  });
});
