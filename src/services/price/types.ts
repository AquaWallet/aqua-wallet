import { ExchangeRateSource } from './exchangeTypes';
import type { CurrencyCode } from '../utils/types';

export enum PriceTimeframe {
  DAY = 'last-day',
  WEEK = 'last-week',
  MONTH = 'last-month',
  YEAR = 'last-year',
  YTD = 'ytd',
  ALL = 'all',
}

export const TIMEFRAME_PILLS: { label: string; value: PriceTimeframe }[] = [
  { label: '1D', value: PriceTimeframe.DAY },
  { label: '1W', value: PriceTimeframe.WEEK },
  { label: '1M', value: PriceTimeframe.MONTH },
  { label: '1Y', value: PriceTimeframe.YEAR },
  { label: 'YTD', value: PriceTimeframe.YTD },
  { label: 'ALL', value: PriceTimeframe.ALL },
];

export interface ChartDataItem {
  x: number;
  y: number;
  /** Sample time; samples are interval-thinned, so it is not derivable from `x`. */
  ts: number;
}

// Both payload interfaces are readonly: the service hands out its internal cached
// object by reference, so consumers must not mutate it.
export interface PriceChartData {
  readonly priceChartData: readonly ChartDataItem[];
  readonly isNegative: boolean;
  readonly trendPercent?: string | null;
  readonly trendAmount?: string | null;
  readonly startTimestamp: number;
  readonly endTimestamp: number;
}

export interface DailyPriceResponse {
  timestamp: string; // ISO date string
  price: string;
}

export interface BitcoinPriceData {
  readonly price: number;
  readonly priceFormatted: string;
  readonly symbol: string;
  readonly isSymbolLeading: boolean;
}

/**
 * Currency information for UI display
 * Simplified view of FiatCurrencyInfo for rendering in lists/screens
 */
export interface CurrencyDisplayInfo {
  code: CurrencyCode;
  name: string;
  symbol: string;
  countryCode: string; // ISO country code for flag (e.g., "US", "EU")
  sources: ExchangeRateSource[];
}
