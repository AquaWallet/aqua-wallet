import type { GiftCardPaymentTarget } from './payment/types';

export const GiftCardProviderId = {
  TBC: 'tbc',
  BITGIFTED: 'bitgifted',
  USEBITCOIN: 'usebitcoin',
} as const;

export type GiftCardProviderId = (typeof GiftCardProviderId)[keyof typeof GiftCardProviderId];

const PROVIDER_LABELS: Record<GiftCardProviderId, string> = {
  [GiftCardProviderId.TBC]: 'The Bitcoin Company',
  [GiftCardProviderId.BITGIFTED]: 'Bitgifted',
  [GiftCardProviderId.USEBITCOIN]: 'UseBitcoin',
};

export function isGiftCardProviderId(value: string): value is GiftCardProviderId {
  return Object.prototype.hasOwnProperty.call(PROVIDER_LABELS, value);
}

/** Brand name, so deliberately not translated. Falls back to the raw id. */
export function giftCardProviderLabel(id: string): string {
  return PROVIDER_LABELS[id as GiftCardProviderId] ?? id;
}

/** `wide` is card artwork that fills its slot; `square` is a brand mark that fits inside it. */
export type GiftCardImageShape = 'square' | 'wide';

/** One chip of a filter row. */
export interface GiftCardFilterOption {
  value: string;
  label: string;
}

export interface GiftCardPriceRange {
  min: number;
  max: number;
}

/** Free amount entry: any value from `min` to `max` in increments of `step` (major units). */
export interface GiftCardAmountRange extends GiftCardPriceRange {
  step: number;
}

/** How a card can be bought: listed face values, free amounts, or both. */
export interface GiftCardAmounts {
  fixed: number[];
  ranges: GiftCardAmountRange[];
}

export interface GiftCardSummary {
  id: string;
  name: string;
  /** ~1.6:1 card artwork, when the provider has any. */
  wideImageUrl?: string;
  /** 1:1 brand mark, when the provider has any. */
  squareImageUrl?: string;
  /** The part of `wideImageUrl` that is the card itself, when the artwork pads it. */
  imageCrop?: GiftCardImageCrop;
  priceRange?: GiftCardPriceRange;
  /** ISO currency of face-value amounts (provider-defined). */
  currency: string;
  /** Provider-supplied symbol for amount entry (e.g. `$`, `€`). */
  currencySymbol: string;
  discountPercentage?: number;
  /** Provider category names, verbatim. Drives the filter chips. */
  categories: string[];
  countries: string[];
}

/** Fractions of the source image, which is `sourceAspectRatio` (width / height) wide. */
export interface GiftCardImageCrop {
  sourceAspectRatio: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GiftCardDescriptionPart {
  text: string;
  url?: string;
}

/** `marker` is `•` or the item's own number. */
export type GiftCardDescriptionBlock =
  | { kind: 'heading'; parts: GiftCardDescriptionPart[] }
  | { kind: 'paragraph'; parts: GiftCardDescriptionPart[] }
  | { kind: 'listItem'; marker: string; parts: GiftCardDescriptionPart[] };

export interface GiftCardProduct extends GiftCardSummary {
  amounts: GiftCardAmounts;
  description: GiftCardDescriptionBlock[];
}

// ──────────────────── Purchase flow ─────────────────────

export type GiftCardPurchaseIntent = 'buy' | 'gift';

export type GiftCardsTab = 'buy' | 'your';

/** Who the card goes to. The gift fields stay empty on a self-purchase. */
export interface GiftCardContact {
  /** Delivery email: the buyer's own, or the recipient's for a gift. */
  email: string;
  recipientName: string;
  senderName: string;
  message: string;
}

export interface GiftCardQuote {
  /** What the wallet pays, in sats. */
  amount: number;
  /** Discount already applied to `amount`: in sats, and in the card's own currency. */
  discount: number;
  discountFiat: number;
}

/** Everything needed to pay a just-created order, straight from the creation response. */
export interface GiftCardOrder {
  uuid: string;
  payment: GiftCardPaymentTarget;
}

/** A reserved order about to be paid, with the product, amount and quote it was shown with. */
export interface GiftCardPendingPayment {
  product: GiftCardProduct;
  amount: number;
  quote: GiftCardQuote;
  order: GiftCardOrder;
}

/**
 * Where an order sits between payment and fulfilment. 'confirming' is the
 * on-chain wait, 'processing' the provider's; they are split because the user
 * can only act on the first (wait for blocks) and not the second.
 */
export type PaymentPhase = 'unpaid' | 'confirming' | 'processing' | 'delivered' | 'failed';

export interface GiftCardCodeField {
  label: string;
  value: string;
}

export interface GiftCardCode {
  fields: GiftCardCodeField[];
  redeemUrl?: string;
}

export interface GiftCardOrderDetails {
  orderId: string;
  provider: GiftCardProviderId;
  name: string;
  imageUrl?: string;
  imageCrop?: GiftCardImageCrop;
  amountFiat: number;
  currency: string;
  discount: number;
  phase: PaymentPhase;
  codes: GiftCardCode[];
}

export interface GiftCardOrderSummary {
  uuid: string;
  provider: GiftCardProviderId;
  name: string;
  logo: string | null;
  amountFiat: number;
  currency: string;
  currencySymbol: string | null;
  /** Milliseconds since the epoch — providers normalise their own units into this. */
  date: number;
  phase: PaymentPhase;
}
