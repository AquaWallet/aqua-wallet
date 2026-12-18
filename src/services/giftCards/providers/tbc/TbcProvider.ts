import { logger } from '../../../../utils/logger';
import { DisplayUnit } from '../../../utils/units';
import { utilsService } from '../../../utils/UtilsService';
import { Asset, AssetId } from '../../../wallet/types';
import { textDescription, toPlainDescription } from '../../description';
import { toPriceRange } from '../../giftCardAmounts';
import type { RemoteOrdersGiftCardProvider } from '../../GiftCardProvider';
import { GiftCardPaymentMethodId } from '../../payment/types';
import {
  GiftCardProviderId,
  type GiftCardContact,
  type GiftCardAmounts,
  type GiftCardOrder,
  type GiftCardOrderSummary,
  type GiftCardProduct,
  type GiftCardQuote,
} from '../../types';
import { classifyPaymentPhase } from './orderPhase';
import { getTbcApiClient, TbcApiClient } from './TbcApiClient';
import { tbcSession, TbcSession } from './TbcSession';
import type {
  TbcAnonGiftPersonalization,
  TbcAnonPurchaseRequest,
  TbcGiftCardOffer,
  TbcGiftCardQuote,
  TbcOrder,
} from './types';

const LOG_TAG = 'TbcProvider';

/** TBC timestamps are Unix seconds; every app-facing date is milliseconds. */
const MILLISECONDS_PER_SECOND = 1000;

const BTC_ASSET = Asset.fromId(AssetId.BTC);

const CENT_STEP = 0.01;
const WHOLE_UNIT_STEP = 1;

/** Variable offers list their bounds as `denominations`. */
function toAmounts(offer: TbcGiftCardOffer): GiftCardAmounts {
  if (offer.denominationType === 'Fixed' || offer.denominations.length === 0) {
    return { fixed: [...offer.denominations].sort((a, b) => a - b), ranges: [] };
  }
  return {
    fixed: [],
    ranges: [
      {
        min: Math.min(...offer.denominations),
        max: Math.max(...offer.denominations),
        step: offer.denominationType === 'VariableNoCents' ? WHOLE_UNIT_STEP : CENT_STEP,
      },
    ],
  };
}

// `brand` and `description` come back as empty strings on some offers, and
// `terms` carries the sales copy when the description is blank.
function toProduct(offer: TbcGiftCardOffer): GiftCardProduct {
  const amounts = toAmounts(offer);
  return {
    id: offer.id,
    name: offer.name || offer.brand,
    wideImageUrl: offer.panelImg || undefined,
    squareImageUrl: offer.logo || undefined,
    priceRange: toPriceRange(amounts),
    amounts,
    currency: offer.currency,
    currencySymbol: offer.currencySymbol,
    discountPercentage: offer.satsBackPercentage > 0 ? offer.satsBackPercentage : undefined,
    description: textDescription(toPlainDescription(offer.description || offer.terms || '')),
    categories: offer.categories,
    countries: offer.countries,
  };
}

/** Out-of-stock offers cannot be bought, so they never reach the grid. */
function isPurchasable(offer: TbcGiftCardOffer): boolean {
  return offer.stock === undefined || offer.stock > 0;
}

/** TBC reports the discount in fiat only; converting at the quote's own bitcoinPrice keeps it consistent with satsCost. */
function toQuote(quote: TbcGiftCardQuote): GiftCardQuote {
  const discountFiat = quote.customerDiscountFiat ?? 0;
  const discountBtc = quote.bitcoinPrice > 0 ? discountFiat / quote.bitcoinPrice : 0;
  return {
    amount: quote.satsCost,
    discount: utilsService.units.convertToSmallestUnit(discountBtc, BTC_ASSET, DisplayUnit.BTC),
    discountFiat,
  };
}

function toGiftPersonalization(contact: GiftCardContact): TbcAnonGiftPersonalization {
  return {
    email: contact.email,
    to: contact.recipientName,
    from: contact.senderName,
    ...(contact.message ? { message: contact.message } : {}),
  };
}

/**
 * Order fields the docs describe as always-present have been observed missing or,
 * for `currency`, holding a bare symbol (e.g. "$") instead of an ISO code — every
 * field here has a fallback.
 */
function toOrderSummary(order: TbcOrder): GiftCardOrderSummary {
  return {
    uuid: order.uuid,
    provider: GiftCardProviderId.TBC,
    name: order.name || order.product || order.productId || '',
    logo: order.logo,
    amountFiat: order.amountFiat ?? 0,
    currency: order.currency || '',
    currencySymbol: order.currencySymbol,
    date: order.date != null ? order.date * MILLISECONDS_PER_SECOND : Date.now(),
    phase: classifyPaymentPhase(order),
  };
}

export class TbcProvider implements RemoteOrdersGiftCardProvider {
  readonly id = GiftCardProviderId.TBC;
  readonly paymentMethods = [GiftCardPaymentMethodId.ON_CHAIN];
  readonly collectsContact = true;

  constructor(
    private readonly api: TbcApiClient = getTbcApiClient(),
    private readonly session: TbcSession = tbcSession,
  ) {}

  async listProducts(country: string): Promise<GiftCardProduct[]> {
    const offers = await this.api.getOffers(country);
    const products = offers.filter(isPurchasable).map(toProduct);
    logger.log(LOG_TAG, `Loaded ${products.length}/${offers.length} offers for ${country}`);
    return products;
  }

  async getProduct(cardId: string): Promise<GiftCardProduct> {
    return toProduct(await this.api.getGiftCard(cardId));
  }

  async quote(walletId: string, product: GiftCardProduct, amount: number): Promise<GiftCardQuote> {
    const quote = await this.session.withAuth(walletId, token =>
      this.api.quoteCard(token, {
        productId: product.id,
        cardValue: amount,
        quantity: 1,
        purchaseType: 'On-chain',
        quoteMode: 'discount',
      }),
    );
    return toQuote(quote);
  }

  async createOrder(
    walletId: string,
    product: GiftCardProduct,
    amount: number,
    contact: GiftCardContact,
  ): Promise<GiftCardOrder> {
    const request: TbcAnonPurchaseRequest = {
      productId: product.id,
      cardValue: amount,
      quantity: 1,
      quoteMode: 'discount',
      // TBC rejects `true` with "Insufficient balance" when the account holds
      // nothing, rather than treating it as "nothing to apply".
      useUsdBalance: false,
      useSatsBalance: false,
      giftPersonalization: toGiftPersonalization(contact),
    };
    const order = await this.session.withAuth(walletId, token =>
      this.api.purchaseBitcoin(token, request),
    );
    logger.log(LOG_TAG, `Created order ${order.uuid} for wallet ${walletId}`);
    return {
      uuid: order.uuid,
      payment: {
        method: GiftCardPaymentMethodId.ON_CHAIN,
        address: order.address,
        amount: order.amount,
      },
    };
  }

  async listOrders(walletId: string): Promise<GiftCardOrderSummary[]> {
    const orders = await this.session.withAuth(walletId, token => this.api.listOrders(token));
    return orders.map(toOrderSummary);
  }

  clearWallet(walletId: string): Promise<void> {
    return this.session.clearTokens(walletId);
  }
}

export const tbcProvider = new TbcProvider();
