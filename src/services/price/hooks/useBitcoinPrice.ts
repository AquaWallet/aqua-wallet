import { useState, useEffect, useCallback, useRef } from 'react';
import { priceService, PriceEvent } from '../PriceService';
import { useExchangeRate } from './useExchangeRate';
import { PriceTimeframe } from '../types';
import type { BitcoinPriceData, PriceChartData } from '../types';

export interface UseBitcoinPriceResult {
  currentPrice: BitcoinPriceData | null;
  priceHistory: PriceChartData | null;
  /** Time-derived and kept out of the payloads so their references stay stable. */
  isPriceStale: boolean;
  hasRefreshFailed: boolean;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export interface UseBitcoinPriceOptions {
  /** False stops fetching and polling; state keeps its last value. For consumers mounted while hidden. */
  enabled?: boolean;
}

/**
 * A fresh Error object arrives on every failed refresh, so compare by message: an
 * unchanged failure then keeps the previous state reference, while a changed one
 * (a timeout becoming a DNS failure mid-outage) still gets through.
 */
const sameError = (a: Error | null, b: Error) => a?.message === b.message;

export function useBitcoinPrice(
  timeframe: PriceTimeframe = PriceTimeframe.DAY,
  options?: UseBitcoinPriceOptions,
): UseBitcoinPriceResult {
  const enabled = options?.enabled ?? true;
  const { currency } = useExchangeRate();
  // Seed from the warm singleton cache so a remount (e.g. returning to the
  // wallet tab) shows the last known price instead of flashing a skeleton.
  const [currentPrice, setCurrentPrice] = useState(() => priceService.getCurrentPrice(timeframe));
  const [priceHistory, setPriceHistory] = useState(() => priceService.getPriceHistory(timeframe));
  const [isPriceStale, setIsPriceStale] = useState(() => priceService.isPriceStale(timeframe));
  // Only failures of refreshes run while subscribed count: an older one says nothing about the
  // refresh this subscription starts.
  const [hasRefreshFailed, setHasRefreshFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(currentPrice === null);
  const [error, setError] = useState<Error | null>(null);

  const timeframeRef = useRef<PriceTimeframe>(timeframe);
  useEffect(() => {
    timeframeRef.current = timeframe;
  }, [timeframe]);

  // An empty cache does not wipe painted data, so a failed refresh keeps the last
  // price. `clearOnMiss` is for a timeframe change, where the painted data
  // belongs to another feed and must not linger under the new feed's skeleton.
  const paintFromCache = useCallback((tf: PriceTimeframe, clearOnMiss = false) => {
    const price = priceService.getCurrentPrice(tf);
    const history = priceService.getPriceHistory(tf);
    if (price || clearOnMiss) setCurrentPrice(price);
    if (history || clearOnMiss) setPriceHistory(history);
    setIsPriceStale(priceService.isPriceStale(tf));
  }, []);

  const fetchData = useCallback(
    async (showLoading: boolean = false) => {
      const tf = timeframeRef.current;
      try {
        if (showLoading) {
          setIsLoading(true);
        }

        setError(null);

        await priceService.refreshPriceData(tf);

        // The timeframe changed while awaiting; the newer fetch owns the state.
        if (timeframeRef.current !== tf) {
          return;
        }

        paintFromCache(tf);
        setHasRefreshFailed(false);

        if (showLoading) {
          setIsLoading(false);
        }
      } catch (err) {
        if (timeframeRef.current !== tf) {
          return;
        }

        const next = err instanceof Error ? err : new Error('Unknown error');
        setError(prev => (sameError(prev, next) ? prev : next));

        paintFromCache(tf);
        setHasRefreshFailed(true);

        setIsLoading(false);
      }
    },
    [paintFromCache],
  ); // timeframe is always read from the ref

  // A warm cache is painted synchronously and revalidated quietly: no skeleton
  // flicker when the modal swaps feeds mid-gesture. Re-runs on a currency switch.
  useEffect(() => {
    if (!enabled) return;
    const hasFreshCache =
      !!priceService.getPriceHistory(timeframe) && !priceService.isPriceStale(timeframe);

    setError(null);
    paintFromCache(timeframe, true);

    if (hasFreshCache) {
      setIsLoading(false);
      fetchData(false);
    } else {
      setIsLoading(true);
      fetchData(true);
    }
    return () => setHasRefreshFailed(false);
  }, [timeframe, enabled, fetchData, currency]);

  // The listener reads the live timeframe from the ref so a stale closure can't paint the wrong feed.
  useEffect(() => {
    if (!enabled) return;
    priceService.startPolling(timeframe);
    const handleCacheUpdated = (updatedTimeframe: PriceTimeframe): void => {
      if (updatedTimeframe !== timeframeRef.current) return;
      paintFromCache(updatedTimeframe);
      setHasRefreshFailed(priceService.hasLastRefreshFailed(updatedTimeframe));
    };
    priceService.on(PriceEvent.CACHE_UPDATED, handleCacheUpdated);
    return () => {
      priceService.off(PriceEvent.CACHE_UPDATED, handleCacheUpdated);
      priceService.stopPolling(timeframe);
    };
  }, [timeframe, enabled, paintFromCache]);

  const refresh = useCallback(() => fetchData(true), [fetchData]);

  return {
    currentPrice,
    priceHistory,
    isPriceStale,
    hasRefreshFailed,
    isLoading,
    error,
    refresh,
  };
}

// Avoid unnecessary re-renders; null disables tracking.
// Read the actual fetch time from cache, since CACHE_UPDATED can fire on failed refreshes.
export function useLastRefreshAtFor(timeframe: PriceTimeframe | null): number | undefined {
  const [lastRefreshAt, setLastRefreshAt] = useState(() =>
    timeframe === null ? undefined : priceService.getLastRefreshAt(timeframe),
  );

  useEffect(() => {
    if (timeframe === null) return;
    setLastRefreshAt(priceService.getLastRefreshAt(timeframe));
    const handleCacheUpdated = (updatedTimeframe: PriceTimeframe): void => {
      if (updatedTimeframe !== timeframe) return;
      setLastRefreshAt(priceService.getLastRefreshAt(timeframe));
    };
    priceService.on(PriceEvent.CACHE_UPDATED, handleCacheUpdated);
    return () => {
      priceService.off(PriceEvent.CACHE_UPDATED, handleCacheUpdated);
    };
  }, [timeframe]);

  return lastRefreshAt;
}

/**
 * Warms the cache for a feed without subscribing to it, so a later swap repaints
 * with no skeleton. `readCached` is a render-free peek at the warmed feed. Pass
 * null to stop warming.
 */
export function usePrewarmBitcoinPrice(timeframe: PriceTimeframe | null): {
  readCached: () => PriceChartData | null;
} {
  useEffect(() => {
    if (timeframe === null) return;
    priceService.startPolling(timeframe);
    return () => priceService.stopPolling(timeframe);
  }, [timeframe]);

  const readCached = useCallback(
    () => (timeframe === null ? null : priceService.getPriceHistory(timeframe)),
    [timeframe],
  );
  return { readCached };
}
