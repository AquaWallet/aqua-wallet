import { isHttpsUrl } from '../../utils/isHttpsUrl';
import type { CurrencyCode } from '../utils/types';

/**
 * A fiat → BTC on-ramp currency option shown in the chip selector.
 * The list is loaded from the quotes endpoint; countryIso is derived client-side
 * for AquaCountryFlag display.
 */
export interface NativeBuysOffer {
  fiatCurrency: CurrencyCode;
  /** ISO 3166-1 alpha-2, used by AquaCountryFlag */
  countryIso: string;
}

// --- Quotes endpoint response ---

export interface NativeBuysQuoteMethod {
  type: string;
  percentageFee: number;
  fixedFee: number;
  min: string;
  max: string;
}

export interface NativeBuysQuote {
  id: string | null;
  provider: string;
  /** Exchange rate as a string (parse before use) */
  rate: string;
  /** BTC payout amount as a string (parse before use) */
  payout: string;
  methods: NativeBuysQuoteMethod[];
  /** ISO 8601 expiration timestamp for this quote */
  expiration: string;
  logo: string;
}

export interface NativeBuysQuoteError {
  provider: string;
  errorCode: string;
  message: string;
  details: Record<string, string>;
}

export interface NativeBuysGetQuotesResponse {
  quotes: NativeBuysQuote[];
  errors: NativeBuysQuoteError[];
}

// --- Provider identifiers ---

// A string map rather than an enum: an empty enum is numeric, which breaks every `string` comparison.
export const RampProvider = {} as const satisfies Record<string, string>;
export type RampProvider = (typeof RampProvider)[keyof typeof RampProvider];

const RAMP_PROVIDER_VALUES = new Set<string>(Object.values(RampProvider));

/** Normalize an API/provider slug to a known {@link RampProvider}, or null if unknown. */
export function parseRampProvider(raw: string): RampProvider | null {
  const normalized = raw.trim().toLowerCase();
  return RAMP_PROVIDER_VALUES.has(normalized) ? (normalized as RampProvider) : null;
}

export enum RampVerificationStatus {
  PENDING_PROVIDER_ACTION = 'PENDING_PROVIDER_ACTION',
  PENDING_USER_ACTION = 'PENDING_USER_ACTION',
  READY_FOR_USE = 'READY_FOR_USE',
  UNAVAILABLE = 'UNAVAILABLE',
  UNVERIFIED = 'UNVERIFIED',
}

// --- Orders endpoint ---

export interface RampOrderRequest {
  provider: string;
  region: string;
  currency: string;
  /** Formatted as "100.00" */
  amount: string;
  /** Sent as payment_method to the API */
  paymentMethod: string;
  address: string;
}

export interface RampOrder {
  providerId: string;
  orderId: string | null;
  orderIdOnProvider: string | null;
  orderStatus: string;
  referenceForPayment: string | null;
  amountToPay: string;
  currencyToPay: string;
  amountToReceiveBtc: string;
  destinationWalletAddress: string;
  checkoutUrl: string | null;
}

export interface RampOrderListItem extends RampOrder {
  /** ISO 8601, auto-camelCased from created_at */
  createdAt: string;
}

export function dropNonHttpsCheckoutUrl<T extends RampOrder>(order: T): T {
  return typeof order.checkoutUrl === 'string' && isHttpsUrl(order.checkoutUrl)
    ? order
    : { ...order, checkoutUrl: null };
}

export interface RampOrdersParams {
  dateFrom?: string;
  dateTo?: string;
  provider?: string;
  status?: string;
}
