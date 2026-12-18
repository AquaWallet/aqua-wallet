import { renderHook } from '@testing-library/react-native';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { TransactionType, type Transaction } from '../../src/services/transactions/types';

let mockTransactions: Transaction[] = [];

jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('../../src/services/transactions/hooks/useBlockHeight', () => ({
  useBlockHeight: () => 0,
}));
jest.mock('../../src/services/transactions/hooks/useTransactions', () => ({
  useTransactions: () => ({ transactions: mockTransactions }),
}));
jest.mock('../../src/services/swap/hooks/useSwapOrders', () => ({
  useSwapOrder: () => ({ order: undefined }),
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { useLiveTransaction } = require('../../src/services/transactions/hooks/useLiveTransaction');
/* eslint-enable @typescript-eslint/no-require-imports */

const row = (over: Partial<Transaction>): Transaction => ({
  id: 'payout',
  txHash: 'payout',
  type: TransactionType.RECEIVE,
  timestamp: 0,
  amount: 1000,
  amountFormatted: '1000',
  amountCompactFormatted: '1000',
  isPending: false,
  asset: Asset.fromId(AssetId.LBTC),
  ...over,
});

const pegLeg = row({
  type: TransactionType.PEG,
  orderId: 'order',
  depositAddress: 'deposit-addr',
  confirmations: 0,
  blockHeight: undefined,
});

describe('useLiveTransaction', () => {
  it('keeps the passed-in peg leg while its order is missing, but ticks its confirmations', async () => {
    // The live row of a failed order read: same tx, none of the order's fields.
    mockTransactions = [row({ confirmations: 0 })];
    const { result, rerender } = await renderHook(() => useLiveTransaction(pegLeg));
    expect(result.current.isPending).toBe(true);
    expect(result.current.statusText).toBe('pending');

    mockTransactions = [row({ confirmations: 1, blockHeight: 100 })];
    await rerender({});

    expect(result.current.transaction).toMatchObject({
      type: TransactionType.PEG,
      orderId: 'order',
      depositAddress: 'deposit-addr',
      confirmations: 1,
      blockHeight: 100,
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.statusText).not.toBe('pending');
  });

  it('follows the live row once its order loads', async () => {
    mockTransactions = [row({ confirmations: 1 })];
    const { result, rerender } = await renderHook(() => useLiveTransaction(pegLeg));

    mockTransactions = [
      row({ type: TransactionType.PEG, orderId: 'order', provider: 'SideSwap', confirmations: 3 }),
    ];
    await rerender({});

    expect(result.current.transaction).toMatchObject({
      type: TransactionType.PEG,
      orderId: 'order',
      provider: 'SideSwap',
    });
    expect(result.current.confirmations).toBe(3);
  });

  it('keeps the passed-in leg as is while it is not listed', async () => {
    mockTransactions = [row({ id: 'other', txHash: 'other', confirmations: 5 })];

    const { result } = await renderHook(() => useLiveTransaction(pegLeg));

    expect(result.current.transaction).toBe(pegLeg);
  });

  it('follows a live row straight away when the passed-in one has no order either', async () => {
    const plain = row({ confirmations: 1 });
    mockTransactions = [row({ confirmations: 3 })];

    const { result } = await renderHook(() => useLiveTransaction(plain));

    expect(result.current.confirmations).toBe(3);
  });
});
