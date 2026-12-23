import type { CurrencyCode } from '../utils/types';
import type { GiftCardPaymentMethodId } from './payment/types';
import type {
  GiftCardContact,
  GiftCardImageCrop,
  GiftCardOrder,
  GiftCardPendingPayment,
  GiftCardProduct,
  GiftCardProviderId,
  GiftCardQuote,
  GiftCardSummary,
} from './types';

/** Orders are kept on the device, in `GiftCardOrderStorage`. */
export interface GiftCardDeviceOrders {
  /** Called just before payment; throwing stops it. */
  record(walletId: string, payment: GiftCardPendingPayment): Promise<void>;
  markPaid(walletId: string, orderId: string): Promise<void>;
  sync(walletId: string): Promise<void>;
}

export interface GiftCardProvider {
  readonly id: GiftCardProviderId;
  /** How an order can be paid; the Payment step offers each method's assets. */
  readonly paymentMethods: GiftCardPaymentMethodId[];
  /**
   * Whether the provider delivers the card to an email, so the flow asks for one and can send it
   * as a gift. Without it the buyer gets the code back in the app.
   */
  readonly collectsContact: boolean;
  /** The box the card artwork sits in, when the provider's images carry padding around it. */
  readonly imageCrop?: GiftCardImageCrop;
  /**
   * @param country ISO-3166 alpha-2 code of the wallet's region.
   * @param preferredCurrency Face-value currency to show when a card is sold in several.
   */
  listProducts(country: string, preferredCurrency?: CurrencyCode): Promise<GiftCardSummary[]>;
  getProduct(cardId: string, preferredCurrency?: CurrencyCode): Promise<GiftCardProduct>;
  quote(walletId: string, product: GiftCardProduct, amount: number): Promise<GiftCardQuote>;
  createOrder(
    walletId: string,
    product: GiftCardProduct,
    amount: number,
    contact: GiftCardContact,
  ): Promise<GiftCardOrder>;
  readonly deviceOrders: GiftCardDeviceOrders;
}
