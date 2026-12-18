import { logger } from '../../../../utils/logger';
import { TtlCache } from '../../../../utils/TtlCache';
import { appSettingsService } from '../../../settings/AppSettingsService';
import { toSupportedLanguage } from '../../../settings/types';
import { markdownToDescription } from '../../description';
import { toPriceRange } from '../../giftCardAmounts';
import type { DeviceOrdersGiftCardProvider } from '../../GiftCardProvider';
import { GiftCardPaymentMethodId } from '../../payment/types';
import {
  GiftCardProviderId,
  type GiftCardAmounts,
  type GiftCardImageCrop,
  type GiftCardOrder,
  type GiftCardProduct,
  type GiftCardQuote,
} from '../../types';
import { toOrder, toQuote } from './mappers';
import { UseBitcoinOrderTracker } from './UseBitcoinOrderTracker';
import { UseBitcoinApiClient, usebitcoinApiClient } from './UseBitcoinApiClient';
import {
  USEBITCOIN_LANGUAGES,
  type UseBitcoinLanguage,
  type UseBitcoinProduct,
  type UseBitcoinVariant,
} from './types';

const LOG_TAG = 'UseBitcoinProvider';

const CATALOG_TTL_MS = 5 * 60 * 1000;

const COUNTRY = 'JP';
const CURRENCY = 'JPY';

/**
 * Product images are a card centred on a transparent or white square (measured on all six
 * products, 800 and 5000 px). This box sits just inside the card on every one of them.
 */
const CARD_IMAGE_CROP: GiftCardImageCrop = {
  sourceAspectRatio: 1,
  x: 0.095,
  y: 0.245,
  width: 0.8,
  height: 0.485,
};

function inStockVariants(product: UseBitcoinProduct): UseBitcoinVariant[] {
  return product.variants.filter(variant => variant.stock > 0);
}

function toAmounts(variants: UseBitcoinVariant[]): GiftCardAmounts {
  const fixed = [...new Set(variants.map(variant => variant.priceJpy))].sort((a, b) => a - b);
  return { fixed, ranges: [] };
}

/** Sales are per variant; the card advertises the best one. */
function bestSalePercent(variants: UseBitcoinVariant[]): number | undefined {
  const best = Math.max(0, ...variants.map(variant => variant.salePercent));
  return best > 0 ? best : undefined;
}

/** `null` when nothing is in stock, so the card is left out rather than shown unbuyable. */
function toProduct(product: UseBitcoinProduct): GiftCardProduct | null {
  const variants = inStockVariants(product);
  if (variants.length === 0) {
    return null;
  }
  const amounts = toAmounts(variants);
  // The API has one image per product, so it fills both the card artwork and the brand mark.
  const imageUrl = product.imageUrls[0] || undefined;
  return {
    id: product.slug,
    name: product.name,
    wideImageUrl: imageUrl,
    squareImageUrl: imageUrl,
    imageCrop: imageUrl ? CARD_IMAGE_CROP : undefined,
    priceRange: toPriceRange(amounts),
    amounts,
    currency: CURRENCY,
    currencySymbol: '',
    discountPercentage: bestSalePercent(variants),
    description: markdownToDescription(product.description),
    categories: [],
    countries: [COUNTRY],
  };
}

export class UseBitcoinProvider implements DeviceOrdersGiftCardProvider {
  readonly id = GiftCardProviderId.USEBITCOIN;
  readonly paymentMethods = [GiftCardPaymentMethodId.LIGHTNING];
  readonly collectsContact = false;
  readonly imageCrop = CARD_IMAGE_CROP;

  /** Raw products, so an amount can be mapped back to its variant's sku. */
  private readonly catalog = new TtlCache<UseBitcoinLanguage, UseBitcoinProduct[]>();

  constructor(
    private readonly api: UseBitcoinApiClient = usebitcoinApiClient,
    readonly deviceOrders = new UseBitcoinOrderTracker(api),
  ) {}

  private async loadCatalog(): Promise<UseBitcoinProduct[]> {
    const { languageCode } = await appSettingsService.getSettings();
    const language = toSupportedLanguage(USEBITCOIN_LANGUAGES, languageCode, 'en');
    return this.catalog.get(language, async () => ({
      value: await this.api.getProducts(language),
      ttlMs: CATALOG_TTL_MS,
    }));
  }

  async listProducts(): Promise<GiftCardProduct[]> {
    const raw = await this.loadCatalog();
    const products = raw
      .map(toProduct)
      .filter((product): product is GiftCardProduct => product !== null);
    logger.log(LOG_TAG, `Loaded ${products.length}/${raw.length} in-stock products`);
    return products;
  }

  private async findProduct(cardId: string): Promise<UseBitcoinProduct> {
    const raw = (await this.loadCatalog()).find(product => product.slug === cardId);
    if (!raw) {
      throw new Error(`Unknown UseBitcoin product: ${cardId}`);
    }
    return raw;
  }

  /** Amounts are the in-stock variants' face values, so each one maps back to a variant. */
  private async findVariant(cardId: string, amount: number): Promise<UseBitcoinVariant> {
    const variant = inStockVariants(await this.findProduct(cardId)).find(
      candidate => candidate.priceJpy === amount,
    );
    if (!variant) {
      throw new Error(`UseBitcoin product ${cardId} has no in-stock variant for ${amount} JPY`);
    }
    return variant;
  }

  async getProduct(cardId: string): Promise<GiftCardProduct> {
    const product = toProduct(await this.findProduct(cardId));
    if (!product) {
      throw new Error(`UseBitcoin product ${cardId} is out of stock`);
    }
    return product;
  }

  async quote(_walletId: string, product: GiftCardProduct, amount: number): Promise<GiftCardQuote> {
    return toQuote(await this.findVariant(product.id, amount));
  }

  async createOrder(
    _walletId: string,
    product: GiftCardProduct,
    amount: number,
  ): Promise<GiftCardOrder> {
    const { sku, priceSats } = await this.findVariant(product.id, amount);
    const invoice = await this.api.createInvoice({ sku, quantity: 1 });
    logger.log(LOG_TAG, `Created order for ${sku}`);
    const order = toOrder(invoice);
    if (order.payment.amount !== priceSats) {
      // Stale cached price: make the next quote refetch.
      this.catalog.clear();
    }
    return order;
  }

  /** Anonymous access, so no session to forget; the wallet purge already deletes its stored orders. */
  clearWallet(): Promise<void> {
    return Promise.resolve();
  }
}

export const usebitcoinProvider = new UseBitcoinProvider();
