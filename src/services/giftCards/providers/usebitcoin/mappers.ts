import { isHttpsUrl } from '../../../../utils/isHttpsUrl';
import { invoiceAmountSats } from '../../../address/bolt11';
import { GiftCardPaymentMethodId } from '../../payment/types';
import type { GiftCardCode, GiftCardOrder, GiftCardQuote } from '../../types';
import type { UseBitcoinCode, UseBitcoinInvoice, UseBitcoinVariant } from './types';

/**
 * `priceSats` already has the sale taken off and `priceJpy` is the face value, so the sats
 * discount is worked back from the undiscounted price.
 */
export function toQuote(variant: UseBitcoinVariant): GiftCardQuote {
  const saleFraction = variant.salePercent / 100;
  if (saleFraction <= 0 || saleFraction >= 1) {
    return { amount: variant.priceSats, discount: 0, discountFiat: 0 };
  }
  const undiscounted = Math.round(variant.priceSats / (1 - saleFraction));
  return {
    amount: variant.priceSats,
    discount: undiscounted - variant.priceSats,
    discountFiat: variant.priceJpy * saleFraction,
  };
}

/**
 * The response carries no amount, so it is read from the invoice itself: sats are priced when
 * the invoice is created, and the catalog's `priceSats` may be stale by then.
 */
export function toOrder(invoice: UseBitcoinInvoice): GiftCardOrder {
  const amount = invoiceAmountSats(invoice.bolt11);
  if (amount === undefined) {
    throw new Error('UseBitcoin order has no payable invoice amount');
  }
  const expiresAt = Date.parse(invoice.expiresAt);
  if (Number.isNaN(expiresAt)) {
    throw new Error(`UseBitcoin order has an invalid expiry: ${invoice.expiresAt}`);
  }
  return {
    uuid: invoice.orderId,
    payment: {
      method: GiftCardPaymentMethodId.LIGHTNING,
      invoice: invoice.bolt11,
      amount,
      expiresAt,
    },
  };
}

export function toCodes(codes: UseBitcoinCode[]): GiftCardCode[] {
  return codes.map(code => ({
    fields: code.fields.map(({ label, value }) => ({ label, value })),
    redeemUrl: code.redeemUrl && isHttpsUrl(code.redeemUrl) ? code.redeemUrl : undefined,
  }));
}
