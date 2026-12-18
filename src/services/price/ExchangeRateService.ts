/**
 * Exchange Rate Service
 *
 * Fetches BTC/fiat exchange rates directly from Blockstream's pricing API.
 * This is the same Blockstream-hosted proxy that GDK calls internally —
 * we just call it directly to avoid coupling to GDK sessions.
 *
 * API details:
 * - Base URL: https://green-bitcoin-mainnet.blockstream.com/prices/v0
 * - Uses XBT (ISO 4217 code for Bitcoin), not BTC
 * - Aggregates rates from underlying exchanges (Bitstamp, Kraken, CoinGecko, etc.)
 * - GDK's own Rust client caches rates for ~60s client-side (`cache_refresh_secs`,
 *   see exchange_rates.rs below) — not a server-side cache. We mirror that window
 *   for our own on-demand per-currency cache (`RATE_CACHE_TTL_MS`).
 * - We poll every 5 seconds
 *
 * GDK source references (for understanding the upstream API):
 * - exchange_rates.rs: https://github.com/Blockstream/gdk/blob/master/subprojects/gdk_rust/gdk_rust/src/exchange_rates.rs
 * - network_parameters.cpp (price_url config): https://github.com/Blockstream/gdk/blob/master/src/network_parameters.cpp
 */

import { BLOCKSTREAM_PRICING_API_URL } from '../../config/urls';
import { CurrencyCode } from '../utils/types';
import { getCurrencyFormat } from '../utils/helpers';
import { utilsService } from '../utils/UtilsService';
import { DisplayUnit } from '../utils/units';
import {
  ExchangeRateSource,
  type ExchangeRateData,
  type BstrPriceRateResponse,
  type BstrVenuesResponse,
  type BstrCurrencyData,
} from './exchangeTypes';
import { getDefaultExchangeSource } from './utils';
import { logger } from '../../utils/logger';
import { getDefaultWalletSettings } from '../settings/types';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';

const LOG_TAG = 'ExchangeRateService';

const RATE_POLL_INTERVAL_MS = 5000;

const RATE_API_TIMEOUT_MS = 10_000;

/** TTL for on-demand per-currency fetches (matches GDK's own client-side rate cache window — see file header). */
const RATE_CACHE_TTL_MS = 60_000;

interface CachedRateEntry {
  data: ExchangeRateData;
  fetchedAt: number;
}

class ExchangeRateService implements IObservable<ExchangeRateData | null> {
  private readonly observable = new ObservableManager<ExchangeRateData | null>(
    LOG_TAG,
    () => this.getGlobalRate() ?? undefined,
  );

  private currentCurrency: CurrencyCode = getDefaultWalletSettings().referenceCurrency;
  private currentSource: ExchangeRateSource = getDefaultWalletSettings().priceSource;
  /**
   * All rates the service has observed, keyed by `${source}:${currency}`.
   * Populated both by the background poller (current user preference) and
   * by `getRateForCurrency()` (per-currency local overrides, e.g. amount-screen chip).
   */
  private rateCache: Map<string, CachedRateEntry> = new Map();
  private cachedCurrencies: BstrCurrencyData | null = null;
  private pollIntervalId: NodeJS.Timeout | null = null;
  private isPolling = false;
  /** Last value pushed to subscribers — used to skip notifies when nothing they observe changed. */
  private lastNotifiedRate: ExchangeRateData | null = null;
  /** USD cross-rate as of the last notify: `usdToFiat` reads it, so a change must reach subscribers too. */
  private lastNotifiedUsdRate: number | null = null;
  /** One request per `${source}:${currency}`; concurrent callers of the same key join it. */
  private inFlight = new Map<string, Promise<ExchangeRateData>>();

  subscribe(observer: Observer<ExchangeRateData | null>): () => void {
    return this.observable.subscribe(observer);
  }

  private currentKey(): string {
    return `${this.currentSource}:${this.currentCurrency}`;
  }

  private keyFor(currency: CurrencyCode, source?: ExchangeRateSource): string {
    return `${this.resolveSource(currency, source)}:${currency}`;
  }

  /**
   * Resolve which source to use for a (currency, source?) pair.
   *
   * - If the caller passed an explicit `source`, use it.
   * - Else if the currency matches the user's current global preference,
   *   use the user's pinned `currentSource` (so `getRateForCurrency(USD)`
   *   hits the same cache bucket as the global polling loop when USD is
   *   the global currency, avoiding a duplicate fetch on a different key).
   * - Else fall back to the default source for that currency.
   */
  private resolveSource(currency: CurrencyCode, source?: ExchangeRateSource): ExchangeRateSource {
    if (source !== undefined) return source;
    if (currency === this.currentCurrency) return this.currentSource;
    return getDefaultExchangeSource(currency);
  }

  /**
   * Notifies at once (the new pair's rate if cached within `RATE_CACHE_TTL_MS`, else `null` until
   * it is fetched) so no consumer pairs a value from the old pair with the new currency; while
   * polling, the new pair is fetched right away.
   */
  applyPreferences(preferences: { currency: CurrencyCode; source: ExchangeRateSource }): void {
    logger.log(LOG_TAG, `Applying preferences: ${preferences.currency}/${preferences.source}`);
    if (
      preferences.currency === this.currentCurrency &&
      preferences.source === this.currentSource
    ) {
      return;
    }

    this.currentCurrency = preferences.currency;
    this.currentSource = preferences.source;

    this.publish(this.getGlobalRate());

    if (this.isPolling) {
      this.fetchCurrentRate().catch(error => {
        logger.error(LOG_TAG, 'Failed to fetch rate after a preference change:', error);
      });
    }
  }

  startPolling(): void {
    if (this.isPolling) return;

    this.isPolling = true;

    this.fetchCurrentRate().catch(error => {
      logger.error(LOG_TAG, 'Failed to fetch initial rate:', error);
    });

    this.pollIntervalId = setInterval(() => {
      this.fetchCurrentRate().catch(error => {
        logger.error(LOG_TAG, 'Failed to fetch rate during polling:', error);
      });
    }, RATE_POLL_INTERVAL_MS);

    logger.log(LOG_TAG, 'Started polling for exchange rates');
  }

  stopPolling(): void {
    if (this.pollIntervalId) {
      clearInterval(this.pollIntervalId);
      this.pollIntervalId = null;
    }
    this.isPolling = false;
    logger.log(LOG_TAG, 'Stopped polling for exchange rates');
  }

  /**
   * The current pair's rate, kept fresh by the 5 s poll. Null when nothing is cached or the entry
   * is older than `RATE_CACHE_TTL_MS`: the cache outlives wallet switches, so a pair last polled
   * hours ago must read as unknown, not as current.
   */
  getGlobalRate(): ExchangeRateData | null {
    const entry = this.rateCache.get(this.currentKey());
    return entry !== undefined && Date.now() - entry.fetchedAt < RATE_CACHE_TTL_MS
      ? entry.data
      : null;
  }

  /**
   * Get a cached rate for a specific currency without triggering a fetch.
   *
   * Intended for consumers (e.g. `useAmountInput`) that want to seed local
   * state synchronously and avoid a skeleton flash when the entry is already
   * in cache. No TTL check — a slightly stale seed is acceptable because the
   * caller is expected to also start an async `getRateForCurrency()` right after.
   */
  getCachedRateFor(currency: CurrencyCode, source?: ExchangeRateSource): ExchangeRateData | null {
    return this.rateCache.get(this.keyFor(currency, source))?.data ?? null;
  }

  /**
   * Return a rate for any currency, fetching if necessary.
   *
   * Used by amount screens to show a fiat conversion in the locally-selected
   * currency (chip override) without touching the user's global settings.
   * Honors the TTL-based cache — repeat calls within `RATE_CACHE_TTL_MS` for
   * the same (source, currency) pair are cache hits and make no network call.
   *
   * Note: does NOT notify global listeners. On-demand fetches are silent —
   * only polling ticks broadcast to `useExchangeRate` subscribers (otherwise
   * every chip interaction would re-render every global consumer).
   */
  async getRateForCurrency(
    currency: CurrencyCode,
    source?: ExchangeRateSource,
  ): Promise<ExchangeRateData> {
    const effectiveSource = this.resolveSource(currency, source);
    const key = `${effectiveSource}:${currency}`;
    const cached = this.rateCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < RATE_CACHE_TTL_MS) {
      return cached.data;
    }
    return this.fetchAndStore(currency, effectiveSource);
  }

  /**
   * Single write path for every rate the service fetches. Polling and `getRateForCurrency` both
   * go through this, and at most one request per key is in flight, so results for a key land
   * in order.
   */
  private fetchAndStore(
    currency: CurrencyCode,
    source?: ExchangeRateSource,
  ): Promise<ExchangeRateData> {
    const src = source ?? getDefaultExchangeSource(currency);
    const key = `${src}:${currency}`;
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const request = this.fetchRate(src, currency)
      .then(rate => {
        const data: ExchangeRateData = {
          rate,
          currency,
          currencySymbol: getCurrencyFormat(currency).symbol,
          source: src,
          timestamp: Date.now(),
        };
        this.rateCache.set(key, { data, fetchedAt: Date.now() });
        return data;
      })
      .finally(() => {
        if (this.inFlight.get(key) === request) this.inFlight.delete(key);
      });
    this.inFlight.set(key, request);
    return request;
  }

  private isValidRate(rate: number): boolean {
    return typeof rate === 'number' && !isNaN(rate) && isFinite(rate) && rate > 0;
  }

  /**
   * Fetch a single BTC/fiat rate from the Blockstream pricing API
   *
   * GET /venues/{source}/pairs/XBT/{currency} → { rate: "70256" }
   *
   * @returns The fiat price of 1 BTC
   */
  private async fetchRate(source: ExchangeRateSource, currency: CurrencyCode): Promise<number> {
    const url = `${BLOCKSTREAM_PRICING_API_URL}/venues/${source}/pairs/XBT/${currency}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), RATE_API_TIMEOUT_MS);

    try {
      const response = await fetch(url, { signal: controller.signal });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data: BstrPriceRateResponse = await response.json();
      const rate = parseFloat(data.rate);

      if (!this.isValidRate(rate)) {
        throw new Error(`Invalid exchange rate received: ${data.rate}`);
      }

      return rate;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Fetch current exchange rate and update cache
   *
   * Also fetches BTC/USD when the user's currency is not USD.
   * Why: USDT is pegged to USD. To display a USDT balance in a non-USD
   * currency (e.g., EUR), usdToFiat() needs a cross-rate:
   *   usdAmount * (BTC_EUR / BTC_USD)
   * Both rates are fetched in parallel to avoid extra latency.
   */
  private async fetchCurrentRate(): Promise<void> {
    const currency = this.currentCurrency;
    const source = this.currentSource;
    try {
      const isUsd = currency === CurrencyCode.USD;
      const usdKey = this.keyFor(CurrencyCode.USD);

      // USD failure is non-fatal: the previous USD entry in `rateCache` is left
      // untouched (fetchAndStore throws before writing), so `usdToFiat` keeps
      // using the last successful value.
      const userRatePromise = this.fetchAndStore(currency, source);
      const usdRatePromise = isUsd
        ? null
        : this.fetchAndStore(CurrencyCode.USD).catch(err => {
            logger.warn(LOG_TAG, 'Failed to fetch USD cross-rate:', err);
            if (!this.rateCache.has(usdKey)) {
              logger.warn(
                LOG_TAG,
                'No cached USD rate to fall back on — USDT fiat conversion unavailable',
              );
            }
            return null;
          });

      const userRate = await userRatePromise;
      if (usdRatePromise) {
        await usdRatePromise;
      }

      // The pair changed while these were in flight: both results stay cached under their own
      // keys, but publishing them now would hand the old currency's rate to the new one's readers.
      if (this.currentCurrency !== currency || this.currentSource !== source) {
        return;
      }

      // Every fetch builds a fresh ExchangeRateData (its timestamp differs even
      // when the rate doesn't), so notifying unconditionally forces subscribers
      // (useExchangeRate → useUtils → screens) into a re-render every poll tick.
      // The pair itself needs no check: the guard above and applyPreferences keep it current.
      const usdRate = this.cachedUsdCrossRate();
      if (this.lastNotifiedRate?.rate === userRate.rate && this.lastNotifiedUsdRate === usdRate) {
        return;
      }
      this.publish(userRate, usdRate);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to fetch exchange rate:', error);
      throw error;
    }
  }

  /**
   * Resolve a cached rate entry for the given currency/source, or the current
   * user preference if no currency is provided. Throws if not cached.
   */
  private requireCachedRate(
    currency?: CurrencyCode,
    source?: ExchangeRateSource,
  ): ExchangeRateData {
    const key = currency === undefined ? this.currentKey() : this.keyFor(currency, source);
    const cached = this.rateCache.get(key);
    if (!cached) {
      throw new Error(
        currency === undefined
          ? 'No exchange rate available'
          : `No cached rate for ${currency} — call getRateForCurrency() first`,
      );
    }
    return cached.data;
  }

  /**
   * Convert satoshi to fiat amount.
   *
   * Without `currency`: uses the user's current global rate (populated by
   * polling). With `currency`: uses the entry previously fetched via
   * `getRateForCurrency(currency)` — caller is responsible for ensuring it is cached.
   */
  satoshiToFiat(satoshi: number, currency?: CurrencyCode, source?: ExchangeRateSource): number {
    const rate = this.requireCachedRate(currency, source);
    const btcAmount = utilsService.units.convertSatsToUnit(satoshi, DisplayUnit.BTC);
    return btcAmount * rate.rate;
  }

  /**
   * Convert fiat to satoshi amount.
   *
   * Without `currency`: uses the user's current global rate. With `currency`:
   * uses the entry previously fetched via `getRateForCurrency(currency)`.
   */
  fiatToSatoshi(fiat: number, currency?: CurrencyCode, source?: ExchangeRateSource): number {
    const rate = this.requireCachedRate(currency, source);
    const btcAmount = fiat / rate.rate;
    return utilsService.units.convertUnitToSats(btcAmount, DisplayUnit.BTC);
  }

  /**
   * Convert a USD amount to the user's current fiat currency
   *
   * Uses cross-rate: USD → BTC → user's fiat
   * Formula: usdAmount * (BTC_price_in_user_fiat / BTC_price_in_USD)
   *
   * @param usdAmount - Amount in USD (e.g., USDT balance in main units)
   */
  usdToFiat(usdAmount: number): number {
    if (this.currentCurrency === CurrencyCode.USD) {
      return usdAmount;
    }

    const current = this.rateCache.get(this.currentKey())?.data;
    const usd = this.rateCache.get(this.keyFor(CurrencyCode.USD))?.data;
    if (!current || !usd) {
      throw new Error('No exchange rate available');
    }

    return usdAmount * (current.rate / usd.rate);
  }

  private publish(rate: ExchangeRateData | null, usdRate = this.cachedUsdCrossRate()): void {
    this.lastNotifiedRate = rate;
    this.lastNotifiedUsdRate = usdRate;
    this.observable.notify(rate);
  }

  private cachedUsdCrossRate(): number | null {
    if (this.currentCurrency === CurrencyCode.USD) return null;
    return this.rateCache.get(this.keyFor(CurrencyCode.USD))?.data.rate ?? null;
  }

  getCurrency(): CurrencyCode {
    return this.currentCurrency;
  }

  getSource(): ExchangeRateSource {
    return this.currentSource;
  }

  /**
   * Get available currencies from Blockstream pricing API
   *
   * Uses: GET /venues
   * Returns cached result immediately if available, fetches fresh data in background.
   * Currency list rarely changes, so stale cache is acceptable.
   */
  async getAvailableCurrencies(): Promise<BstrCurrencyData> {
    if (this.cachedCurrencies) {
      this.fetchAvailableCurrencies().catch(err =>
        logger.warn(LOG_TAG, 'Background currency refresh failed:', err),
      );
      return this.cachedCurrencies;
    }

    const data = await this.fetchAvailableCurrencies();
    return data;
  }

  private async fetchAvailableCurrencies(): Promise<BstrCurrencyData> {
    const url = `${BLOCKSTREAM_PRICING_API_URL}/venues`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), RATE_API_TIMEOUT_MS);

    try {
      const response = await fetch(url, { signal: controller.signal });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const venues: BstrVenuesResponse = await response.json();
      this.cachedCurrencies = this.transformVenuesToCurrencyData(venues);
      return this.cachedCurrencies;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Transform venues API response into BstrCurrencyData
   *
   * Input:  { "BITSTAMP": { "pairs": [["XBT","USD"]] }, "COINGECKO": { "pairs": [["XBT","EUR"],["XBT","USD"]] } }
   * Output: { all: ["EUR","USD"], per_exchange: { "BITSTAMP": ["USD"], "COINGECKO": ["EUR","USD"] } }
   */
  private transformVenuesToCurrencyData(venues: BstrVenuesResponse): BstrCurrencyData {
    const allCurrencies = new Set<string>();
    const perExchange: Record<string, string[]> = {};

    for (const [exchange, data] of Object.entries(venues)) {
      const currencies: string[] = [];
      for (const [base, quote] of data.pairs) {
        if (base === 'XBT') {
          currencies.push(quote);
          allCurrencies.add(quote);
        }
      }
      if (currencies.length > 0) {
        perExchange[exchange] = currencies;
      }
    }

    return {
      all: Array.from(allCurrencies).sort(),
      per_exchange: perExchange,
    };
  }

  /**
   * Called only when the last wallet is deleted: a wallet switch or a reconnect keeps rates
   * running. Subscribers stay registered; each unsubscribes itself.
   */
  shutdown(): void {
    this.stopPolling();
    this.rateCache.clear();
    this.cachedCurrencies = null;
    this.lastNotifiedRate = null;
    this.lastNotifiedUsdRate = null;
    logger.log(LOG_TAG, 'Shutdown complete');
  }
}

// Export singleton instance
export const exchangeRateService = new ExchangeRateService();
export default exchangeRateService;
