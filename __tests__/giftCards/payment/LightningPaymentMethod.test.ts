import { LightningPaymentMethod } from '../../../src/services/giftCards/payment/LightningPaymentMethod';
import {
  GiftCardInvoiceAlreadyPaidError,
  GiftCardInvoiceExpiredError,
} from '../../../src/services/giftCards/payment/errors';
import {
  GiftCardPaymentMethodId,
  type LightningPaymentTarget,
} from '../../../src/services/giftCards/payment/types';
import { SwapFlowState, SwapOrderStatus } from '../../../src/services/swap/types';
import { AssetId } from '../../../src/services/wallet/types';

const NOW = 1_700_000_000_000;
const APPROVED_FEES = { percentageFee: 0.1, minerFee: 19 };
const OPTIONS = { approvedLnFees: APPROVED_FEES };
const INVOICE = 'lnbc96390n1p5ukhc0pp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypq';

const target = (over: Partial<LightningPaymentTarget> = {}): LightningPaymentTarget => ({
  method: GiftCardPaymentMethodId.LIGHTNING,
  invoice: INVOICE,
  amount: 9_639,
  expiresAt: NOW + 5 * 60 * 1000,
  ...over,
});

function setup() {
  let now = NOW;
  const swapOrder = { id: 'swap-1' };
  const swaps = {
    createSubmarineSwap: jest.fn().mockResolvedValue(swapOrder),
    executeSwap: jest.fn().mockResolvedValue({
      ...swapOrder,
      status: SwapFlowState.EXECUTING,
      txHash: 'lockup-tx',
      quote: { serviceFee: 10, networkFee: 19 },
      providerData: { lockupAmount: 9_700, lockupTxFee: 26 },
    }),
  };
  const swapOrders = { getByInvoice: jest.fn().mockResolvedValue([]) };
  const method = new LightningPaymentMethod(
    [AssetId.LIGHTNING],
    swaps as never,
    swapOrders as never,
    () => now,
  );
  return {
    method,
    swaps,
    swapOrders,
    advanceTo: (time: number) => {
      now = time;
    },
  };
}

describe('LightningPaymentMethod', () => {
  it('locks nothing up when the invoice expires while the swap is being created', async () => {
    const { method, swaps, advanceTo } = setup();
    const expiresAt = NOW + 1_000;
    swaps.createSubmarineSwap.mockImplementation(async () => {
      advanceTo(expiresAt);
      return { id: 'swap-1' };
    });

    await expect(method.pay(target({ expiresAt }), AssetId.LIGHTNING, OPTIONS)).rejects.toBeInstanceOf(
      GiftCardInvoiceExpiredError,
    );
    expect(swaps.executeSwap).not.toHaveBeenCalled();
  });

  it.each([
    ['was broadcast', { status: SwapOrderStatus.PROCESSING, onchainTxHash: 'lockup-tx' }],
    // The lockup may have gone out while the call still failed, before the hash was saved.
    ['failed with no saved lockup hash', { status: SwapOrderStatus.FAILED }],
    ['is still waiting with no saved lockup hash', { status: SwapOrderStatus.WAITING }],
  ])('refuses to pay again when a swap for this invoice %s', async (_label, earlier) => {
    const { method, swaps, swapOrders } = setup();
    swapOrders.getByInvoice.mockResolvedValue([{ orderId: 'swap-0', ...earlier }]);

    await expect(method.pay(target(), AssetId.LIGHTNING, OPTIONS)).rejects.toBeInstanceOf(GiftCardInvoiceAlreadyPaidError);
    expect(swapOrders.getByInvoice).toHaveBeenCalledWith(INVOICE);
    expect(swaps.createSubmarineSwap).not.toHaveBeenCalled();
  });

  it('bounds the swap by the fees shown on confirm', async () => {
    const { method, swaps } = setup();

    await method.pay(target(), AssetId.LIGHTNING, OPTIONS);

    expect(swaps.createSubmarineSwap).toHaveBeenCalledWith(
      { invoice: INVOICE, approvedFees: APPROVED_FEES },
      9_639,
    );
  });

  it('locks nothing up without the fees shown on confirm', async () => {
    const { method, swaps } = setup();

    await expect(method.pay(target(), AssetId.LIGHTNING, {})).rejects.toThrow();
    expect(swaps.createSubmarineSwap).not.toHaveBeenCalled();
  });

  it('pays again once every earlier swap for this invoice was refunded', async () => {
    const { method, swaps, swapOrders } = setup();
    swapOrders.getByInvoice.mockResolvedValue([
      { orderId: 'swap-00', status: SwapOrderStatus.REFUNDED, onchainTxHash: 'old-lockup' },
    ]);

    await method.pay(target(), AssetId.LIGHTNING, OPTIONS);

    expect(swaps.createSubmarineSwap).toHaveBeenCalledTimes(1);
  });
});
