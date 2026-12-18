/**
 * Restoring a deliver amount (the "Try Again" path after a failed swap) has to write the field
 * *and* announce the change — `setAmount` alone never prices the receive side.
 */

import { renderHook } from '@testing-library/react-native';
import { useSwapAmounts } from '../../src/screens/home/useSwapAmounts';
import type { Asset } from '../../src/services';

// Everything else the hook reads off an amount input it only passes through to its caller.
const mockDeliverInput = { setAmount: jest.fn() };
const mockReceiveInput = { setAmount: jest.fn() };

// Only the deliver side passes `onChange` — that is what tells the two calls apart.
jest.mock('../../src/services', () => ({
  getSwapType: () => 'atomicSwap',
  isPegOrder: () => false,
  useSpendableBalance: () => 0,
  useUtils: () => ({ format: { amount: jest.fn() } }),
  useAmountInput: (options: { onChange?: unknown }) =>
    options.onChange ? mockDeliverInput : mockReceiveInput,
}));

jest.mock('../../src/screens/send/useSendMax', () => ({
  useSendMax: () => ({
    requestSendMax: jest.fn(),
    invalidateSendMax: jest.fn(),
    isEstimating: false,
  }),
}));

const ASSET = { isBTC: () => false } as unknown as Asset;

const onDeliverAmountChange = jest.fn();

const renderAmounts = async (initialDeliverAmount?: number) =>
  await renderHook(() =>
    useSwapAmounts({
      deliverAsset: ASSET,
      receiveAsset: ASSET,
      pegBtcFeeRate: 1,
      initialDeliverAmount,
      onDeliverAmountChange,
      onSendMaxError: jest.fn(),
    }),
  );

describe('useSwapAmounts initialDeliverAmount', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('restores the amount and announces it so the receive side is priced', async () => {
    await renderAmounts(50_000);

    expect(mockDeliverInput.setAmount).toHaveBeenCalledWith(50_000);
    expect(onDeliverAmountChange).toHaveBeenCalledWith(50_000);
  });

  it('seeds once, so later renders never overwrite what the user typed', async () => {
    const { rerender } = await renderAmounts(50_000);
    await rerender({});

    expect(mockDeliverInput.setAmount).toHaveBeenCalledTimes(1);
  });
});
