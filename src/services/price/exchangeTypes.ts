import type { CurrencyCode } from '../utils/types';

/**
 * Exchange rate sources supported by Blockstream pricing API
 */
export enum ExchangeRateSource {
  BITFINEX = 'BITFINEX',
  BITSTAMP = 'BITSTAMP',
  KRAKEN = 'KRAKEN',
  COINGECKO = 'COINGECKO',
  BULLBITCOIN = 'BULLBITCOIN',
}

export const DEFAULT_EXCHANGE_SOURCES: Partial<Record<CurrencyCode, ExchangeRateSource>> = {
  USD: ExchangeRateSource.BITSTAMP,
  EUR: ExchangeRateSource.KRAKEN,
  CAD: ExchangeRateSource.BULLBITCOIN,
  GBP: ExchangeRateSource.COINGECKO,
  CHF: ExchangeRateSource.COINGECKO,
  AUD: ExchangeRateSource.COINGECKO,
  BRL: ExchangeRateSource.COINGECKO,
  CNY: ExchangeRateSource.COINGECKO,
  CZK: ExchangeRateSource.COINGECKO,
  DKK: ExchangeRateSource.COINGECKO,
  HKD: ExchangeRateSource.COINGECKO,
  ILS: ExchangeRateSource.COINGECKO,
  INR: ExchangeRateSource.COINGECKO,
  JPY: ExchangeRateSource.COINGECKO,
  MXN: ExchangeRateSource.COINGECKO,
  MYR: ExchangeRateSource.COINGECKO,
  NGN: ExchangeRateSource.COINGECKO,
  NOK: ExchangeRateSource.COINGECKO,
  NZD: ExchangeRateSource.COINGECKO,
  PLN: ExchangeRateSource.COINGECKO,
  RUB: ExchangeRateSource.COINGECKO,
  SEK: ExchangeRateSource.COINGECKO,
  SGD: ExchangeRateSource.COINGECKO,
  THB: ExchangeRateSource.COINGECKO,
  TRY: ExchangeRateSource.COINGECKO,
  VND: ExchangeRateSource.COINGECKO,
  ZAR: ExchangeRateSource.COINGECKO,
};

/**
 * Response from /venues/{exchange}/pairs/XBT/{currency}
 */
export interface BstrPriceRateResponse {
  rate: string;
}

/**
 * Response from /venues
 */
export interface BstrVenuesResponse {
  [exchange: string]: { pairs: [string, string][] };
}

export interface BstrCurrencyData {
  all: string[];
  per_exchange: Record<string, string[]>;
}

export interface ExchangeRateData {
  rate: number; // Exchange rate (e.g., 45000.00 for BTC/USD)
  currency: CurrencyCode;
  currencySymbol: string;
  source: ExchangeRateSource;
  timestamp: number;
}
