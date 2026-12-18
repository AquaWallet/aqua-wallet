import type { CurrencyCode } from '../utils/types';
import type { GiftCardDeviceOrders, GiftCardProvider } from './GiftCardProvider';
import { GiftCardPriceChangedError } from './payment/errors';
import type { GiftCardPaymentMethodId } from './payment/types';
import { tbcProvider } from './providers/tbc/TbcProvider';
import { usebitcoinProvider } from './providers/usebitcoin/UseBitcoinProvider';
import {
  GiftCardProviderId,
  type GiftCardContact,
  type GiftCardImageCrop,
  type GiftCardOrder,
  type GiftCardOrderSummary,
  type GiftCardProduct,
  type GiftCardQuote,
  type GiftCardSummary,
} from './types';

/** Room for drift between a cached quote and the order's live price. */
const MAX_ORDER_ABOVE_QUOTE_PERCENT = 1;

interface GiftCardCheckout {
  quote: GiftCardQuote;
  order: GiftCardOrder;
}

/**
 * Single entry point for gift-card provider operations. Only one provider is
 * ever active for new purchases at a time — which one is decided outside this
 * service, by which marketplace tile the user opened (see marketplaceTileRegistry).
 * Providers stay keyed by id, not held as a single field, so a saved row or
 * order from a since-retired provider can still be resolved back to the
 * implementation that owns it.
 */
export class GiftCardService {
  constructor(private readonly providers: Partial<Record<GiftCardProviderId, GiftCardProvider>>) {}

  private provider(id: GiftCardProviderId): GiftCardProvider {
    const provider = this.providers[id];
    if (!provider) {
      throw new Error(`Unknown gift card provider: ${id}`);
    }
    return provider;
  }

  listProducts(
    provider: GiftCardProviderId,
    country: string,
    preferredCurrency?: CurrencyCode,
  ): Promise<GiftCardSummary[]> {
    return this.provider(provider).listProducts(country, preferredCurrency);
  }

  getProduct(
    provider: GiftCardProviderId,
    cardId: string,
    preferredCurrency?: CurrencyCode,
  ): Promise<GiftCardProduct> {
    return this.provider(provider).getProduct(cardId, preferredCurrency);
  }

  listOrders(provider: GiftCardProviderId, walletId: string): Promise<GiftCardOrderSummary[]> {
    const vendor = this.provider(provider);
    if (!vendor.listOrders) {
      throw new Error(`Gift card provider ${provider} keeps its orders on the device`);
    }
    return vendor.listOrders(walletId);
  }

  // These run during render: an unknown provider answers "none" rather than throwing.
  paymentMethodIds(provider: GiftCardProviderId): GiftCardPaymentMethodId[] {
    return this.providers[provider]?.paymentMethods ?? [];
  }

  collectsContact(provider: GiftCardProviderId): boolean {
    return this.providers[provider]?.collectsContact ?? false;
  }

  deviceOrders(provider: GiftCardProviderId): GiftCardDeviceOrders | undefined {
    return this.providers[provider]?.deviceOrders;
  }

  imageCrop(provider: GiftCardProviderId): GiftCardImageCrop | undefined {
    return this.providers[provider]?.imageCrop;
  }

  /**
   * Prices the purchase, then reserves the order with the provider. `onQuote`
   * fires in between so a screen can show the price while the order is created.
   */
  async prepareCheckout(
    provider: GiftCardProviderId,
    walletId: string,
    product: GiftCardProduct,
    amount: number,
    contact: GiftCardContact,
    methodId: GiftCardPaymentMethodId,
    onQuote?: (quote: GiftCardQuote) => void,
  ): Promise<GiftCardCheckout> {
    const vendor = this.provider(provider);
    if (!vendor.paymentMethods.includes(methodId)) {
      throw new Error(`Gift card provider ${provider} does not accept ${methodId}`);
    }
    const quote = await vendor.quote(walletId, product, amount);
    onQuote?.(quote);
    const order = await vendor.createOrder(walletId, product, amount, contact);
    if (order.payment.method !== methodId) {
      throw new Error(
        `Gift card provider ${provider} returned a ${order.payment.method} order for ${methodId}`,
      );
    }
    if (order.payment.amount * 100 > quote.amount * (100 + MAX_ORDER_ABOVE_QUOTE_PERCENT)) {
      throw new GiftCardPriceChangedError(quote.amount, order.payment.amount);
    }
    return { quote, order };
  }

  /** Every provider is tried before the first failure is reported. */
  async clearProviderSessions(walletId: string): Promise<void> {
    const results = await Promise.allSettled(
      Object.values(this.providers)
        .filter((vendor): vendor is GiftCardProvider => vendor !== undefined)
        .map(vendor => vendor.clearWallet(walletId)),
    );
    const failure = results.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failure) {
      throw failure.reason;
    }
  }
}

export const giftCardService = new GiftCardService({
  [GiftCardProviderId.TBC]: tbcProvider,
  [GiftCardProviderId.USEBITCOIN]: usebitcoinProvider,
});
