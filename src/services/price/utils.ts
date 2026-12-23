import { CurrencyCode } from '../utils/types';
import { FIAT_CURRENCIES } from '../utils/currencies.data';
import { getCurrencyForCountry } from '../utils/helpers';
import { t } from '../../i18n';
import { PriceTimeframe } from './types';
import type { CurrencyDisplayInfo } from './types';
import {
  ExchangeRateSource,
  type BstrCurrencyData,
  DEFAULT_EXCHANGE_SOURCES,
} from './exchangeTypes';

// Finest to coarsest. The chart walks this ladder as the user pans past a feed's
// earliest data or zooms into a window the finer feed covers. YTD is not a rung.
export const ZOOM_LADDER: readonly PriceTimeframe[] = [
  PriceTimeframe.DAY,
  PriceTimeframe.WEEK,
  PriceTimeframe.MONTH,
  PriceTimeframe.YEAR,
  PriceTimeframe.ALL,
];

export function nextCoarserTimeframe(tf: PriceTimeframe): PriceTimeframe | null {
  const i = ladderIndex(tf);
  if (i === -1 || i >= ZOOM_LADDER.length - 1) return null;
  return ZOOM_LADDER[i + 1];
}

export function nextFinerTimeframe(tf: PriceTimeframe): PriceTimeframe | null {
  const i = ladderIndex(tf);
  if (i <= 0) return null;
  return ZOOM_LADDER[i - 1];
}

function ladderIndex(tf: PriceTimeframe): number {
  const effective = tf === PriceTimeframe.YTD ? PriceTimeframe.YEAR : tf;
  return ZOOM_LADDER.indexOf(effective);
}

export const TREND_ROCKET = '🚀 %';

// Multi-year spans of Bitcoin's history produce percents like "+79,123.45%",
// which read as noise; the glyph carries the signal instead.
export const ROCKET_PERCENT_THRESHOLD = 1000;

/** Omit `isNegative` for an unsigned percent. */
export function formatTrendPercent(
  percent: number,
  formatPercent: (percent: number) => string,
  opts?: { isNegative?: boolean },
): string {
  if (Math.abs(percent) > ROCKET_PERCENT_THRESHOLD) return TREND_ROCKET;
  const sign = opts?.isNegative === undefined ? '' : opts.isNegative ? '-' : '+';
  return `${sign}${formatPercent(Math.abs(percent))}%`;
}

/** Signed amount with the unsigned percent in parentheses; null when neither is available. */
export function formatTrendLabel(
  amount: string | null | undefined,
  percent: string | null | undefined,
): string | null {
  if (!amount && !percent) return null;
  return `${amount ?? ''}${percent ? ` (${percent})` : ''}`;
}

/**
 * Get default exchange source for a currency
 */
export function getDefaultExchangeSource(currency: CurrencyCode): ExchangeRateSource {
  return DEFAULT_EXCHANGE_SOURCES[currency] || ExchangeRateSource.COINGECKO;
}

export function getCountryReferenceCurrency(
  countryIso: string,
): { currency: CurrencyCode; source: ExchangeRateSource } | null {
  const currency = getCurrencyForCountry(countryIso);
  return currency ? { currency, source: getDefaultExchangeSource(currency) } : null;
}

export function formatSourceName(source: string): string {
  if (!source) return '';
  return source.charAt(0).toUpperCase() + source.slice(1).toLowerCase();
}

/**
 * Transform Blockstream currency data into UI-ready display info
 * Sorted by CurrencyCode enum order (USD, EUR, CAD, GBP, ...)
 */
export function transformBstrCurrenciesToDisplayInfo(
  bstrData: BstrCurrencyData,
): CurrencyDisplayInfo[] {
  if (!bstrData.all || !bstrData.per_exchange) return [];

  const currencyOrder = Object.values(CurrencyCode);

  const currencies: CurrencyDisplayInfo[] = [];

  for (const code of bstrData.all) {
    const info = FIAT_CURRENCIES[code as CurrencyCode];
    if (!info) continue;

    const sources = Object.entries(bstrData.per_exchange)
      .filter(([_, currencies]) => currencies.includes(code.toUpperCase()))
      .map(([source]) => source as ExchangeRateSource);

    currencies.push({
      code: info.code,
      name: t(info.meta.displayNameKey),
      symbol: info.format.symbol,
      countryCode: info.meta.countryCode,
      sources,
    });
  }

  return currencies.sort((a, b) => {
    const indexA = currencyOrder.indexOf(a.code as CurrencyCode);
    const indexB = currencyOrder.indexOf(b.code as CurrencyCode);
    return indexA - indexB;
  });
}
