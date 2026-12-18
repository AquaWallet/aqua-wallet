export interface UseBitcoinVariant {
  name: string;
  sku: string;
  priceJpy: number;
  priceSats: number;
  salePercent: number;
  stock: number;
  imageUrls: string[];
}

export interface UseBitcoinProduct {
  slug: string;
  name: string;
  description: string;
  imageUrls: string[];
  variants: UseBitcoinVariant[];
}

export interface UseBitcoinProductsResponse {
  products: UseBitcoinProduct[];
}

export const USEBITCOIN_LANGUAGES = ['en', 'ja'] as const;

export type UseBitcoinLanguage = (typeof USEBITCOIN_LANGUAGES)[number];

export interface UseBitcoinInvoiceRequest {
  sku: string;
  quantity: number;
}

export interface UseBitcoinInvoice {
  orderId: string;
  bolt11: string;
  /** ISO 8601. */
  expiresAt: string;
}

export const UseBitcoinOrderStatus = {
  PENDING: 'pending',
  /** The invoice expired unpaid. */
  INVALID: 'invalid',
  FULFILLED: 'fulfilled',
} as const;

export type UseBitcoinOrderStatus =
  (typeof UseBitcoinOrderStatus)[keyof typeof UseBitcoinOrderStatus];

export interface UseBitcoinCodeField {
  label: string;
  value: string;
}

export interface UseBitcoinCode {
  /** Null for cards redeemed by code alone (e.g. Kyash). */
  redeemUrl: string | null;
  fields: UseBitcoinCodeField[];
}

export type UseBitcoinOrder =
  | { status: typeof UseBitcoinOrderStatus.PENDING }
  | { status: typeof UseBitcoinOrderStatus.INVALID }
  | {
      status: typeof UseBitcoinOrderStatus.FULFILLED;
      preimage: string;
      codes: UseBitcoinCode[];
    };
