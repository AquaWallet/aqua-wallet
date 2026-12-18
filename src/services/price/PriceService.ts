/**
 * Spot price and chart series from Ankara, one cache and one poll interval per
 * timeframe. A cache holds one currency at a time; read in another, it is a miss.
 *
 * `WalletEvent.PRICE_UPDATED` in WalletService is a same-named but unrelated event,
 * driven by exchange-rate polling rather than by this service.
 */
import { EventEmitter } from 'events';
import type { DailyPriceResponse, PriceChartData, ChartDataItem, BitcoinPriceData } from './types';
import { PriceTimeframe } from './types';
import { CurrencyCode } from '../utils/types';
import { getCurrencyFormat } from '../utils/helpers';
import { MS_PER_HOUR } from '../utils/date';
import { formatTrendPercent } from './utils';

import { getAnkaraBaseUrl, getAnkaraRequestHeaders } from '../../config/urls';
import { logger } from '../../utils/logger';

import { utilsService } from '../utils/UtilsService';
import { exchangeRateService } from './ExchangeRateService';

const LOG_TAG = 'PriceService';

export enum PriceEvent {
  /** DAY only. Payload: latest price. */
  PRICE_UPDATED = 'price_updated',
  /** Payload: the timeframe. Also fires on a failed refresh so staleness gets re-derived. */
  CACHE_UPDATED = 'cache_updated',
}

/** Timeout for API requests in milliseconds (must be less than polling interval) */
const API_TIMEOUT_MS = 4_000;

interface PriceCache {
  priceData: BitcoinPriceData | null;
  chartData: PriceChartData | null;
  currency: CurrencyCode | null;
  timestamp: number;
}

export const PRICE_CACHE_DURATION_MS = 30 * 1000;

export const PRICE_POLL_INTERVAL_MS = 5_000;

// Cache expiration is detected on the next poll after the TTL.
export const PRICE_REFRESH_INTERVAL_MS = PRICE_CACHE_DURATION_MS + PRICE_POLL_INTERVAL_MS;

// Sampling interval in minutes; a no-op when the endpoint is already coarser.
const SAMPLING_INTERVAL_MINUTES: Record<PriceTimeframe, number> = {
  [PriceTimeframe.DAY]: 10, // ~144 points across 24h
  [PriceTimeframe.WEEK]: 120, // ~84 points across 7d (every 2 h)
  [PriceTimeframe.MONTH]: 360, // ~120 points across 30d (every 6 h)
  [PriceTimeframe.YEAR]: 360, // attempt 6-hour density; falls back to daily if API only returns daily closes
  [PriceTimeframe.YTD]: 360, // same as YEAR
  [PriceTimeframe.ALL]: 4320, // every 3 days — keeps the curve responsive on multi-year history
};

// The enum values are the Ankara path segments, except ALL which is served by `/daily/`.
const timeframeUrlPath = (timeframe: PriceTimeframe): string =>
  timeframe === PriceTimeframe.ALL ? 'daily' : timeframe;

// These endpoints end at yesterday's close, so the live spot is appended as the final point.
const DAILY_RESOLUTION_TIMEFRAMES = new Set<PriceTimeframe>([
  PriceTimeframe.YEAR,
  PriceTimeframe.YTD,
  PriceTimeframe.ALL,
]);

// Ankara ignores `?currency=` on every endpoint except `/last-day/`; these are scaled client-side.
const USD_ONLY_TIMEFRAMES = new Set<PriceTimeframe>([
  PriceTimeframe.WEEK,
  PriceTimeframe.MONTH,
  PriceTimeframe.YEAR,
  PriceTimeframe.YTD,
  PriceTimeframe.ALL,
]);

const MS_PER_MINUTE = MS_PER_HOUR / 60;

interface ParsedPrice {
  parsed: number;
  ts: number;
}

const EMPTY_CACHE: PriceCache = {
  priceData: null,
  chartData: null,
  currency: null,
  timestamp: 0,
};

class PriceService extends EventEmitter {
  private caches: Map<PriceTimeframe, PriceCache> = new Map();
  private pendingRefreshes: Map<PriceTimeframe, Promise<void>> = new Map();
  private failedRefreshes: Set<PriceTimeframe> = new Set();
  // Refcounted: one interval per timeframe regardless of how many hooks want it.
  private pollSubscribers: Map<PriceTimeframe, number> = new Map();
  private pollIntervals: Map<PriceTimeframe, ReturnType<typeof setInterval>> = new Map();

  /** Pair with stopPolling(). Subscribers react via CACHE_UPDATED. */
  startPolling(timeframe: PriceTimeframe): void {
    const count = this.pollSubscribers.get(timeframe) ?? 0;
    this.pollSubscribers.set(timeframe, count + 1);
    if (count > 0) return; // interval already running for this timeframe

    // Emit on failure too: staleness is time-derived (see isPriceStale), so
    // subscribers must re-derive it even when no new data arrived.
    const refresh = () =>
      this.refreshPriceData(timeframe).catch(() => {
        this.emit(PriceEvent.CACHE_UPDATED, timeframe);
      });
    refresh();
    const interval = setInterval(refresh, PRICE_POLL_INTERVAL_MS);
    this.pollIntervals.set(timeframe, interval);
  }

  stopPolling(timeframe: PriceTimeframe): void {
    const count = this.pollSubscribers.get(timeframe) ?? 0;
    if (count <= 1) {
      this.pollSubscribers.delete(timeframe);
      const interval = this.pollIntervals.get(timeframe);
      if (interval) {
        clearInterval(interval);
        this.pollIntervals.delete(timeframe);
      }
    } else {
      this.pollSubscribers.set(timeframe, count - 1);
    }
  }

  /**
   * The price is polled every 5s, so a phone with no signal would otherwise log an error twelve
   * times a minute and evict the whole 5000-entry ring buffer that "Export & Share Logs" sends to
   * support. Log the first failure of a run and stay quiet until the message changes or the price
   * comes back.
   */
  private lastFailureMessage: string | null = null;

  private logFailure(message: string): void {
    if (this.lastFailureMessage === message) return;
    this.lastFailureMessage = message;
    logger.warn(LOG_TAG, message);
  }

  private clearFailureState(): void {
    if (this.lastFailureMessage !== null) {
      logger.log(LOG_TAG, 'Price refresh recovered');
      this.lastFailureMessage = null;
    }
  }

  private getErrorDetails(error: unknown): string {
    if (!(error instanceof Error)) {
      return `Unknown error: ${String(error)}`;
    }

    const name = error.name;
    const message = error.message;

    if (name === 'AbortError' || message === 'Aborted') {
      return `Request timed out after ${API_TIMEOUT_MS}ms`;
    }

    if (name === 'TypeError' && message.includes('Network request failed')) {
      return 'Network request failed - device may be offline';
    }

    if (message.includes('getaddrinfo') || message.includes('ENOTFOUND')) {
      return 'DNS resolution failed - check network connection';
    }

    if (message.includes('ECONNREFUSED')) {
      return 'Connection refused - server may be down';
    }

    if (message.includes('ETIMEDOUT') || message.includes('ECONNRESET')) {
      return `Connection error: ${message}`;
    }

    if (message.includes('HTTP error')) {
      return message;
    }

    return `${name}: ${message}`;
  }

  private isCacheValid(cache: PriceCache): boolean {
    const now = Date.now();
    const cacheAge = now - cache.timestamp;
    return cacheAge < PRICE_CACHE_DURATION_MS;
  }

  private isValidPrice(price: number): boolean {
    return typeof price === 'number' && !isNaN(price) && isFinite(price) && price > 0;
  }

  /** USD → user-currency multiplier from the Blockstream cross-rate; throws when no rate is cached. */
  private usdToFiatFactor(): number {
    try {
      return exchangeRateService.usdToFiat(1);
    } catch {
      throw new Error('No USD conversion rate available');
    }
  }

  // AbortController.abort() calls OkHttp.Call.cancel() on Android, which frees the
  // connection back to the pool rather than leaking it for the request's lifetime.

  private async fetchWithTimeout(url: string): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      return await fetch(url, {
        method: 'GET',
        headers: getAnkaraRequestHeaders(),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** Concurrent calls for the same timeframe await the in-flight promise. */
  async refreshPriceData(timeframe: PriceTimeframe = PriceTimeframe.DAY): Promise<void> {
    const existing = this.pendingRefreshes.get(timeframe);
    if (existing) {
      return existing;
    }

    const promise = this.doRefresh(timeframe);
    this.pendingRefreshes.set(timeframe, promise);
    try {
      await promise;
    } catch (error) {
      this.failedRefreshes.add(timeframe);
      throw error;
    } finally {
      this.pendingRefreshes.delete(timeframe);
    }
  }

  /** An expired cache alone is not a failure: the refresh replacing it may still be in flight. */
  hasLastRefreshFailed(timeframe: PriceTimeframe): boolean {
    return this.failedRefreshes.has(timeframe);
  }

  /** Valid rows only, oldest first. A NaN timestamp sorts to either end and poisons the feed extent. */
  private parseRows(rows: DailyPriceResponse[]): ParsedPrice[] {
    const parsed: ParsedPrice[] = [];
    for (const row of rows) {
      const price = parseFloat(row.price);
      const ts = new Date(row.timestamp).getTime();
      if (this.isValidPrice(price) && Number.isFinite(ts)) {
        parsed.push({ parsed: price, ts });
      }
    }
    return parsed.sort((a, b) => a.ts - b.ts);
  }

  /**
   * Returns true when the newest raw tick was among the dropped ones: the last valid
   * price is then older than the feed's true latest, so the result must read as stale.
   */
  private reportDroppedTicks(
    timeframe: PriceTimeframe,
    rows: DailyPriceResponse[],
    sorted: ParsedPrice[],
  ): boolean {
    const droppedCount = rows.length - sorted.length;
    if (droppedCount === 0) return false;

    let newestRawTs = -Infinity;
    for (const row of rows) {
      const ts = new Date(row.timestamp).getTime();
      if (Number.isFinite(ts) && ts > newestRawTs) newestRawTs = ts;
    }
    const latestTickInvalid = newestRawTs > sorted[sorted.length - 1].ts;
    logger.warn(
      LOG_TAG,
      `Dropped ${droppedCount} invalid price tick(s) for ${timeframe}${
        latestTickInvalid ? ' — newest tick invalid, marking result stale' : ''
      }`,
    );
    return latestTickInvalid;
  }

  /**
   * The DAY spot, which terminates daily-resolution series at "now" and anchors USD
   * conversion. Awaiting it dedups into any in-flight DAY request. Only trusted when
   * fresh and in `currency`: a cross-currency or hours-stale spot would corrupt both
   * the terminal point and the trend.
   */
  private async resolveDaySpot(currency: CurrencyCode): Promise<number | undefined> {
    await this.refreshPriceData(PriceTimeframe.DAY).catch(() => undefined);
    const dayCache = this.caches.get(PriceTimeframe.DAY);
    const spot =
      dayCache && dayCache.currency === currency && this.isCacheValid(dayCache)
        ? dayCache.priceData?.price
        : undefined;
    return spot !== undefined && this.isValidPrice(spot) ? spot : undefined;
  }

  /** Thins the series to one point per interval, always keeping the newest. */
  private sampleByInterval(sorted: ParsedPrice[], intervalMinutes: number): ParsedPrice[] {
    const sampled: ParsedPrice[] = [];
    let lastTs: number | null = null;

    for (const price of sorted) {
      if (lastTs === null || (price.ts - lastTs) / MS_PER_MINUTE >= intervalMinutes) {
        sampled.push(price);
        lastTs = price.ts;
      }
    }

    const newest = sorted[sorted.length - 1];
    if (sampled.length === 0 || sampled[sampled.length - 1].ts !== newest.ts) {
      sampled.push(newest);
    }
    return sampled;
  }

  /**
   * The point the period trend is measured from. DAY targets exactly 24h back and falls
   * back to the dedicated `/daily/` lookup when the series has no sample close enough.
   */
  private async resolveTrendStart(
    timeframe: PriceTimeframe,
    currency: CurrencyCode,
    sorted: ParsedPrice[],
  ): Promise<ParsedPrice> {
    if (timeframe !== PriceTimeframe.DAY) return sorted[0];

    const latest = sorted[sorted.length - 1];
    const target24hAgo = latest.ts - 24 * MS_PER_HOUR;
    const price24hAgo = sorted.find(p => p.ts >= target24hAgo) ?? sorted[0];

    const minutesFromTarget = Math.abs(price24hAgo.ts - target24hAgo) / MS_PER_MINUTE;
    const hoursCovered = (latest.ts - price24hAgo.ts) / MS_PER_HOUR;
    if (hoursCovered >= 23 || minutesFromTarget <= 60) return price24hAgo;

    const daily = await this.fetch24hAgoPrice(currency);
    if (!daily) return price24hAgo;
    return { parsed: parseFloat(daily.price), ts: new Date(daily.timestamp).getTime() };
  }

  private async doRefresh(timeframe: PriceTimeframe): Promise<void> {
    const currency = exchangeRateService.getCurrency();
    const cache = this.caches.get(timeframe) ?? { ...EMPTY_CACHE };

    if (cache.currency === currency && this.isCacheValid(cache)) {
      return;
    }

    const url = `${getAnkaraBaseUrl()}/api/v1/prices/${timeframeUrlPath(
      timeframe,
    )}/?currency=${currency}`;

    try {
      const response = await this.fetchWithTimeout(url);

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const rows: DailyPriceResponse[] = await response.json();

      if (!rows || rows.length === 0) {
        throw new Error('No price data available');
      }

      const sorted = this.parseRows(rows);

      if (sorted.length === 0) {
        throw new Error('No valid price data available');
      }

      const latestTickInvalid = this.reportDroppedTicks(timeframe, rows, sorted);

      const needsConversion = USD_ONLY_TIMEFRAMES.has(timeframe) && currency !== CurrencyCode.USD;
      const isDailyResolution = DAILY_RESOLUTION_TIMEFRAMES.has(timeframe);
      const daySpot =
        needsConversion || isDailyResolution ? await this.resolveDaySpot(currency) : undefined;

      // Prefer spot ÷ newest USD row over the Blockstream cross-rate: both come
      // from Ankara at the same minute, so the series meets the appended spot with no step.
      if (needsConversion) {
        const usdLast = sorted[sorted.length - 1].parsed;
        const factor = daySpot !== undefined ? daySpot / usdLast : this.usdToFiatFactor();
        for (const row of sorted) row.parsed *= factor;
      }

      let latestPrice = sorted[sorted.length - 1].parsed;

      const sampled = this.sampleByInterval(sorted, SAMPLING_INTERVAL_MINUTES[timeframe]);
      if (isDailyResolution && daySpot !== undefined) {
        sampled.push({ parsed: daySpot, ts: Date.now() });
        latestPrice = daySpot;
      }

      const priceStart = (await this.resolveTrendStart(timeframe, currency, sorted)).parsed;
      const diffFiat = latestPrice - priceStart;
      const percent = priceStart === 0 ? 0 : (diffFiat / priceStart) * 100;

      const chartData: ChartDataItem[] = sampled.map((price, index) => ({
        x: index,
        y: price.parsed,
        ts: price.ts,
      }));
      const currencyFormat = getCurrencyFormat(currency);

      const priceData: BitcoinPriceData = {
        price: latestPrice,
        priceFormatted: utilsService.format.fiat(latestPrice, currency, { withSymbol: false }),
        symbol: currencyFormat.symbol,
        isSymbolLeading: currencyFormat.isSymbolLeading,
      };

      const priceChartData: PriceChartData = {
        priceChartData: chartData,
        isNegative: diffFiat < 0,
        // Unsigned: WalletHeader and the modal compose the sign after trendAmount.
        trendPercent:
          priceStart === 0
            ? null
            : formatTrendPercent(percent, p => utilsService.format.percent(p, currency)),
        trendAmount: utilsService.format.fiat(diffFiat, currency, {
          withSymbol: false,
          sign: 'always',
        }),
        startTimestamp: sampled[0].ts,
        endTimestamp: sampled[sampled.length - 1].ts,
      };

      this.caches.set(timeframe, {
        priceData,
        chartData: priceChartData,
        currency,
        // A degraded result is stamped already-expired so the next poll refetches.
        timestamp: latestTickInvalid ? 0 : Date.now(),
      });

      // Before the emits, so a CACHE_UPDATED listener never reads a failure this refresh replaced.
      this.failedRefreshes.delete(timeframe);
      if (timeframe === PriceTimeframe.DAY) {
        this.emit(PriceEvent.PRICE_UPDATED, latestPrice);
      }
      this.emit(PriceEvent.CACHE_UPDATED, timeframe);
      this.clearFailureState();
    } catch (error) {
      const errorDetails = this.getErrorDetails(error);
      this.logFailure(`Error refreshing price data from ${url}: ${errorDetails}`);
      throw error;
    }
  }

  // Callers format with the current currency's symbol, so another currency's cache is a miss.
  private currentCurrencyCache(timeframe: PriceTimeframe): PriceCache | undefined {
    const cache = this.caches.get(timeframe);
    return cache?.currency === exchangeRateService.getCurrency() ? cache : undefined;
  }

  /**
   * Cache read, no fetch. Hands out the internal object: its reference is stable until
   * the next successful refresh, so React state updates bail out when nothing changed.
   */
  getCurrentPrice(timeframe: PriceTimeframe = PriceTimeframe.DAY): BitcoinPriceData | null {
    return this.currentCurrencyCache(timeframe)?.priceData ?? null;
  }

  getLastRefreshAt(timeframe: PriceTimeframe): number | undefined {
    const timestamp = this.currentCurrencyCache(timeframe)?.timestamp;
    return timestamp ? timestamp : undefined;
  }

  /** Cache read, no fetch. Same stable-reference contract as `getCurrentPrice`. */
  getPriceHistory(timeframe: PriceTimeframe = PriceTimeframe.DAY): PriceChartData | null {
    return this.currentCurrencyCache(timeframe)?.chartData ?? null;
  }

  /**
   * Deliberately not a payload field: it flips false → true on its own as the clock
   * advances, so putting it on BitcoinPriceData/PriceChartData would force a fresh
   * object on every read. Re-read it after each CACHE_UPDATED instead.
   */
  isPriceStale(timeframe: PriceTimeframe = PriceTimeframe.DAY): boolean {
    const cache = this.currentCurrencyCache(timeframe);
    return !cache || !this.isCacheValid(cache);
  }

  private async fetch24hAgoPrice(currency: CurrencyCode): Promise<DailyPriceResponse | null> {
    const url = `${getAnkaraBaseUrl()}/api/v1/prices/daily/?currency=${currency}`;
    try {
      const response = await this.fetchWithTimeout(url);

      if (!response.ok) {
        return null;
      }

      const data: DailyPriceResponse = await response.json();

      const price = parseFloat(data.price);
      if (!this.isValidPrice(price)) {
        logger.warn(LOG_TAG, `Invalid 24h-ago price received: ${data.price}`);
        return null;
      }

      return data;
    } catch (error) {
      const errorDetails = this.getErrorDetails(error);
      this.logFailure(`Error fetching 24h-ago price from ${url}: ${errorDetails}`);
      return null;
    }
  }

  clearCache(): void {
    this.caches.clear();
  }
}

export const priceService = new PriceService();
