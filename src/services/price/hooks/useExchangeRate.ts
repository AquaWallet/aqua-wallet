/**
 * Two modes:
 *
 * 1. **Global mode** — `useExchangeRate()` with no arguments.
 *    Subscribes to the background polling loop. `rate` auto-updates every
 *    5 seconds, and at once on a currency/source switch (to `null` until the
 *    new pair is fetched). Use for asset balances (e.g. `AssetDropdown`), fees, tx
 *    list, feature gates. Note: the Home-screen total and asset rows do NOT go
 *    through this hook — `WalletService` subscribes to `exchangeRateService`
 *    directly (non-React) and surfaces them via `useWallet().fiatValuation`.
 *
 * 2. **Per-currency mode** — `useExchangeRate(currency, source?)`.
 *    One-shot fetch via `getRateForCurrency`, no polling subscription. Used by
 *    amount-entry screens to show fiat conversion in a locally-selected
 *    currency (chip override) without touching the user's global
 *    preference. Seeded synchronously from whichever cache is warmer
 *    (the global rate if its currency AND source both match the request,
 *    else the per-currency cache) to avoid a skeleton flash on chip toggle
 *    back to a recently-viewed currency.
 *
 * Note: For formatting fiat amounts, use useUtils().format.fiat() instead.
 */

import { useState, useEffect, useCallback } from 'react';
import { exchangeRateService } from '../ExchangeRateService';
import type { ExchangeRateData, ExchangeRateSource } from '../exchangeTypes';
import type { CurrencyCode } from '../../utils/types';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useExchangeRate';

const seedRateFor = (
  currency: CurrencyCode,
  source?: ExchangeRateSource,
): ExchangeRateData | null => {
  const global = exchangeRateService.getGlobalRate();
  // Require source match too — otherwise a global hit could seed with a rate
  // from a different source than the caller requested.
  if (global?.currency === currency && (!source || global.source === source)) return global;
  return exchangeRateService.getCachedRateFor(currency, source);
};

interface GlobalPair {
  currency: CurrencyCode;
  source: ExchangeRateSource;
}

const readGlobalPair = (): GlobalPair => ({
  currency: exchangeRateService.getCurrency(),
  source: exchangeRateService.getSource(),
});

const sameOr = (prev: GlobalPair, next: GlobalPair): GlobalPair =>
  prev.currency === next.currency && prev.source === next.source ? prev : next;

/**
 * Keeps the held object when nothing a consumer reads has changed: the service also notifies
 * when only the USD cross-rate moved, which matters to WalletService's total but not to renders.
 */
const keepIfSame = (prev: ExchangeRateData | null, next: ExchangeRateData | null) =>
  prev &&
  next &&
  prev.rate === next.rate &&
  prev.currency === next.currency &&
  prev.source === next.source
    ? prev
    : next;

/**
 * Hook for accessing exchange rate data.
 *
 * @param currency - switches to per-currency mode
 * @param source   - defaults to the source used by the rest of
 *                   the service for the given currency
 */
export function useExchangeRate(currency?: CurrencyCode, source?: ExchangeRateSource) {
  const isPerCurrency = currency !== undefined;

  const [rate, setRate] = useState<ExchangeRateData | null>(() =>
    isPerCurrency ? seedRateFor(currency, source) : exchangeRateService.getGlobalRate(),
  );
  const [globalPair, setGlobalPair] = useState(readGlobalPair);

  useEffect(() => {
    if (!isPerCurrency) {
      // The pair is refreshed on every notify rather than read during render: a switch to an
      // uncached pair notifies `null`, which alone would not re-render a consumer already at null.
      const syncPair = () => setGlobalPair(prev => sameOr(prev, readGlobalPair()));
      syncPair();
      return exchangeRateService.subscribe(next => {
        setRate(prev => keepIfSame(prev, next));
        syncPair();
      });
    }

    // Per-currency mode: seed then fetch. No polling subscription — avoids
    // re-renders from global ticks the caller doesn't care about.
    let cancelled = false;
    setRate(seedRateFor(currency, source));

    exchangeRateService
      .getRateForCurrency(currency, source)
      .then(data => {
        if (!cancelled) setRate(data);
      })
      .catch(err => logger.error(LOG_TAG, `Fetch for ${currency} failed:`, err));

    return () => {
      cancelled = true;
    };
  }, [isPerCurrency, currency, source]);

  /**
   * Convert satoshi to fiat using the hook's bound `(currency, source)`.
   * Throws if the rate for that currency is not cached — caller should
   * guard on `rate !== null` before calling.
   *
   * Memoized on `(currency, source)` so downstream `useCallback`/`useMemo`
   * deps stay stable across renders when the binding hasn't changed.
   */
  const satoshiToFiat = useCallback(
    (satoshi: number): number => exchangeRateService.satoshiToFiat(satoshi, currency, source),
    [currency, source],
  );

  /** Convert fiat to satoshi. Same contract as `satoshiToFiat`. */
  const fiatToSatoshi = useCallback(
    (fiat: number): number => exchangeRateService.fiatToSatoshi(fiat, currency, source),
    [currency, source],
  );

  return {
    rate,

    isLoading: rate === null,

    currency: currency ?? globalPair.currency,

    source: source ?? globalPair.source,

    satoshiToFiat,

    fiatToSatoshi,
  };
}
