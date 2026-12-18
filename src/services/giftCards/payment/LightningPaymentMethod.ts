import type { swapOrderStorage } from '../../swap/SwapOrderStorage';
import { SwapProviderError, SwapProviderErrorCode } from '../../swap/errors';
import type { swapService } from '../../swap/SwapService';
import { SwapFlowState, SwapOrderStatus } from '../../swap/types';
import { AssetId } from '../../wallet/types';
import { GiftCardInvoiceAlreadyPaidError, GiftCardInvoiceExpiredError } from './errors';
import {
  GiftCardPaymentMethodId,
  type GiftCardPaymentMethod,
  type GiftCardPaymentResult,
  type GiftCardPayOptions,
  type LightningPaymentTarget,
} from './types';

/**
 * Pays the order's invoice from L-BTC through a submarine swap — the same path a Lightning send
 * takes, so the swap is persisted and shows in swap history.
 */
export class LightningPaymentMethod implements GiftCardPaymentMethod {
  readonly id = GiftCardPaymentMethodId.LIGHTNING;

  constructor(
    readonly assetIds: AssetId[],
    private readonly swaps: Pick<typeof swapService, 'createSubmarineSwap' | 'executeSwap'>,
    private readonly swapOrders: Pick<typeof swapOrderStorage, 'getByInvoice'>,
    private readonly now: () => number = Date.now,
  ) {}

  async pay(
    target: LightningPaymentTarget,
    _assetId: AssetId,
    { approvedLnFees }: GiftCardPayOptions,
  ): Promise<GiftCardPaymentResult> {
    if (!approvedLnFees) {
      throw new Error('Lightning gift card payment needs the approved swap fees');
    }
    // The tx hash is saved only after broadcast, so a swap without one may still have paid.
    await this.assertNotAlreadyPaid(target.invoice);
    this.assertNotExpired(target);

    const order = await this.swaps.createSubmarineSwap(
      { invoice: target.invoice, approvedFees: approvedLnFees },
      target.amount,
    );
    // Executing broadcasts the lockup; the quote round-trip above may have outlived the invoice.
    this.assertNotExpired(target);

    const executed = await this.swaps.executeSwap(order.id);
    if (executed.status === SwapFlowState.FAILED) {
      throw (
        executed.error ??
        new SwapProviderError({
          code: SwapProviderErrorCode.SWAP_EXECUTION_FAILED,
          message: executed.errorMessage || 'Lightning swap failed',
        })
      );
    }
    return {
      txId: executed.txHash || executed.serviceOrderId || '',
      assetId: AssetId.LIGHTNING,
      amount: target.amount,
      recipient: target.invoice,
      swapOrderId: executed.serviceOrderId,
    };
  }

  private async assertNotAlreadyPaid(invoice: string): Promise<void> {
    const earlier = (await this.swapOrders.getByInvoice(invoice)).find(
      order => order.status !== SwapOrderStatus.REFUNDED,
    );
    if (earlier) {
      throw new GiftCardInvoiceAlreadyPaidError(earlier.orderId);
    }
  }

  private assertNotExpired(target: LightningPaymentTarget): void {
    if (target.expiresAt <= this.now()) {
      throw new GiftCardInvoiceExpiredError();
    }
  }
}
