/**
 * TBC gift-card API types.
 *
 * Auth shapes are not in TBC's published OpenAPI spec and are treated as
 * authoritative pending TBC confirmation. Commerce shapes (quote / purchase /
 * status) are taken verbatim from the TBC OpenAPI spec.
 */

// ───────────────────────── Auth ─────────────────────────

export interface TbcTokenPair {
  accessToken: string;
  refreshToken: string;
}

/** GET /auth/sign-up-anon response; the recovery token re-logs the account in once the refresh token expires. */
export interface TbcTokens extends TbcTokenPair {
  recoveryToken: string;
}

// ─────────────────────── Catalog ────────────────────────

export type TbcDenominationType = 'Fixed' | 'Variable' | 'VariableNoCents';

/**
 * GET /v2/giftcards?country=XX response item.
 *
 * `brand` and `description` come back as empty strings for some offers, so the
 * catalog mapper treats them as absent rather than trusting them.
 */
export interface TbcGiftCardOffer {
  id: string;
  name: string;
  brand: string;
  description: string;
  terms: string;
  preWarning?: string;
  logo: string;
  panelImg: string;
  currency: string;
  currencySymbol: string;
  denominations: number[];
  defaultDenoms: number[];
  denominationType: TbcDenominationType;
  satsBackPercentage: number;
  defaultSatsBackPercentage: number;
  categories: string[];
  countries: string[];
  paymentTypes: string[];
  stock?: number;
}

// ─────────────────────── Commerce ───────────────────────

/** Payment rails accepted by POST /v2/giftcards/quote (spec enum). */
export type TbcPurchaseType =
  | 'Lightning'
  | 'Bitcoin'
  | 'On-chain'
  | 'User Balance'
  | 'Credit Card'
  | 'ApplePay'
  | 'GooglePay'
  | 'Liquid'
  | 'USDT'
  | 'Fiat';

/** PurchasedProduct.status values (spec enum). */
export const TbcPurchaseStatus = {
  Unpaid: 'Unpaid',
  Underpaid: 'Underpaid',
  Confirming: 'Confirming',
  Expired: 'Expired',
  Refunded: 'Refunded',
  Disputed: 'Disputed',
  ClawedBack: 'ClawedBack',
  Pending: 'Pending',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
  Sent: 'Sent',
  Claimed: 'Claimed',
  SentToFulfillment: 'SentToFulfillment',
  Shipped: 'Shipped',
} as const;

export type TbcPurchaseStatus = (typeof TbcPurchaseStatus)[keyof typeof TbcPurchaseStatus];

/** POST /v2/giftcards/quote request (QuoteGiftCardRequest). We always quote in discount mode, never reward. */
export interface TbcQuoteRequest {
  productId: string;
  cardValue: number;
  quantity: number;
  purchaseType: TbcPurchaseType;
  quoteMode: 'discount';
}

/** POST /v2/giftcards/quote response (GiftCardQuote). */
export interface TbcGiftCardQuote {
  fiatCost: number;
  satsCost: number;
  satsBack: number;
  donateSats: number;
  usdBalancePaid: number;
  satsBalancePaid: number;
  satsBackPercentage: number;
  bitcoinPrice: number;
  balanceSpendable: boolean;
  /** The discount applied for quoteMode: 'discount', in the product's fiat currency. Null for legacy responses. */
  customerDiscountFiat: number | null;
}

/**
 * Part of the POST /giftcards/purchase/bitcoin body. Required on every call
 * (not just gifts): it's the only delivery mechanism, since an anonymous
 * account has no email on file.
 */
export interface TbcAnonGiftPersonalization {
  email?: string;
  to: string;
  from: string;
  message?: string;
}

/** POST /giftcards/purchase/bitcoin body. */
export interface TbcAnonPurchaseRequest {
  productId: string;
  cardValue: number;
  quantity: number;
  useUsdBalance: boolean;
  useSatsBalance: boolean;
  label?: string;
  giftPersonalization: TbcAnonGiftPersonalization;
  quoteMode: 'discount';
}

/** POST /giftcards/purchase/bitcoin response. No expireTime — unlike TbcOrder, this endpoint doesn't report one. */
export interface TbcAnonBitcoinOrder {
  address: string;
  amount: number;
  invoice: string;
  orderId: number;
  uuid: string;
  satsBack: number;
  quoteMode: string;
  customerDiscountFiat: number;
}

export interface TbcBitcoinPaymentParams {
  address: string;
  invoice: string;
}

export interface TbcOrderClaimData {
  barcodeChars: string;
  barcodePath: string;
  barcodeType: string;
  claimLink: string;
  claimLinkChallengeAnswer: string;
  codes: Array<{ label: string | null; value: string }>;
}

/**
 * Unified order — POST /v2/giftcards/orders response and
 * GET /v2/giftcards/orders/{uuid} response (same shape at any lifecycle stage).
 */
export interface TbcOrder {
  amountFiat: number;
  amountPaid: number | null;
  amountSats: number | null;
  archived: boolean;
  bitcoinPaymentParams: TbcBitcoinPaymentParams | null;
  btcPrice: number | null;
  cardType: string;
  /** Absent (not just empty) on an unpaid order, despite the docs implying it's always present. */
  claimData: TbcOrderClaimData | null;
  currency: string;
  currencySymbol: string | null;
  date: number;
  deepLink: string | null;
  donationSats: number;
  exchangeFees: number | null;
  expireTime: number;
  gifted_on: string | null;
  gifted_to: string | null;
  id: number;
  label: string | null;
  logo: string | null;
  name: string | null;
  notes: string | null;
  paymentType: string;
  product: string;
  productId: string;
  quantity: number;
  satsBack: number;
  satsBackPercentage: number;
  satsBalancePaid: number | null;
  sent_to: string | null;
  status: TbcPurchaseStatus;
  terms: string | null;
  totalCostFiat: number | null;
  usdBalanceGranted: number | null;
  usdBalancePaid: number | null;
  userid: number;
  uuid: string;
  warning: string | null;
}
