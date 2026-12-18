import { logger } from '../../utils/logger';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';
import type { FeeRates, MempoolFeeResponse } from './types';
import { TransactionPriority } from './types';
import {
  MEMPOOL_API_URL,
  BLOCKSTREAM_API_URL,
  FEE_CACHE_DURATION_MS,
  FEE_REFRESH_INTERVAL_MS,
  FEE_API_TIMEOUT_MS,
  BITCOIN_MIN_FEE_RATE,
  PRIORITY_BLOCK_TARGETS,
  MINIMUM_FEE_BLOCK_TARGET,
} from './constants';

const LOG_TAG = 'FeeEstimateService';

/** A malformed API value (NaN, Infinity, a string) would switch the Custom Fee floor off or block every rate. */
function toFeeRate(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(value, BITCOIN_MIN_FEE_RATE)
    : BITCOIN_MIN_FEE_RATE;
}

/**
 * - Bitcoin fee rates are cached (FEE_CACHE_DURATION_MS) and kept fresh by startPolling().
 * - Liquid rates are static constants returned synchronously.
 * - fetchBitcoinFeeRates() serializes concurrent callers behind a single in-flight request
 *   (polls the isFetching flag instead of firing a second fetch) and falls back Mempool ->
 *   Blockstream -> last-known cache before rejecting.
 */
class FeeEstimateService implements IObservable<FeeRates> {
  private readonly observable = new ObservableManager<FeeRates>(
    LOG_TAG,
    () => this.cachedRates ?? undefined,
  );

  private cachedRates: FeeRates | null = null;
  private cacheTimestamp: number = 0;
  private refreshIntervalId: ReturnType<typeof setInterval> | null = null;
  private isFetching = false;

  subscribe(observer: Observer<FeeRates>): () => void {
    return this.observable.subscribe(observer);
  }

  async getBitcoinFeeRates(): Promise<FeeRates> {
    if (this.cachedRates && this.isCacheValid()) {
      return this.cachedRates;
    }

    return this.fetchBitcoinFeeRates();
  }

  getCachedRates(): FeeRates | null {
    return this.cachedRates;
  }

  /**
   * Start auto-refresh polling (60 second interval)
   * Call this after wallet connects
   */
  startPolling(): void {
    if (this.refreshIntervalId) {
      logger.warn(LOG_TAG, 'Already polling');
      return;
    }

    this.fetchBitcoinFeeRates().catch(error => {
      logger.error(LOG_TAG, 'Initial fetch failed:', error);
    });

    this.refreshIntervalId = setInterval(() => {
      this.fetchBitcoinFeeRates().catch(error => {
        logger.error(LOG_TAG, 'Polling fetch failed:', error);
      });
    }, FEE_REFRESH_INTERVAL_MS);

    logger.log(LOG_TAG, 'Started fee rate polling');
  }

  stopPolling(): void {
    if (this.refreshIntervalId) {
      clearInterval(this.refreshIntervalId);
      this.refreshIntervalId = null;
      logger.log(LOG_TAG, 'Stopped fee rate polling');
    }
  }

  reset(): void {
    this.stopPolling();
    this.cachedRates = null;
    this.cacheTimestamp = 0;
    this.observable.clearListeners();
    logger.log(LOG_TAG, 'Service reset');
  }

  private async fetchBitcoinFeeRates(): Promise<FeeRates> {
    // Prevent concurrent fetches
    if (this.isFetching) {
      return new Promise((resolve, reject) => {
        const checkCache = () => {
          if (!this.isFetching) {
            if (this.cachedRates) {
              resolve(this.cachedRates);
            } else {
              reject(new Error('Fetch completed but no rates available'));
            }
          } else {
            setTimeout(checkCache, 100);
          }
        };
        checkCache();
      });
    }

    this.isFetching = true;

    try {
      const rates = await this.fetchFromMempool();
      this.updateCache(rates);
      return rates;
    } catch (mempoolError) {
      logger.warn(LOG_TAG, 'Mempool fetch failed, trying Blockstream fallback:', mempoolError);

      try {
        const rates = await this.fetchFromBlockstream();
        this.updateCache(rates);
        return rates;
      } catch (blockstreamError) {
        logger.error(LOG_TAG, 'Blockstream fallback also failed:', blockstreamError);

        if (this.cachedRates) {
          logger.warn(LOG_TAG, 'Using stale cached rates');
          return this.cachedRates;
        }

        throw new Error('Failed to fetch fee rates from all sources');
      }
    } finally {
      this.isFetching = false;
    }
  }

  private async fetchFromMempool(): Promise<FeeRates> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FEE_API_TIMEOUT_MS);

    try {
      const response = await fetch(MEMPOOL_API_URL, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Mempool API error: ${response.status}`);
      }

      const data: MempoolFeeResponse = await response.json();

      logger.log(LOG_TAG, 'Fetched from Mempool:', JSON.stringify(data));

      return {
        [TransactionPriority.ECONOMY]: toFeeRate(data.hourFee),
        [TransactionPriority.STANDARD]: toFeeRate(data.halfHourFee),
        [TransactionPriority.PRIORITY]: toFeeRate(data.fastestFee),
        minimum: toFeeRate(data.minimumFee),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async fetchFromBlockstream(): Promise<FeeRates> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FEE_API_TIMEOUT_MS);

    try {
      const response = await fetch(BLOCKSTREAM_API_URL, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Blockstream API error: ${response.status}`);
      }

      // Blockstream returns { "1": rate, "3": rate, "6": rate, ... }
      const data: Record<string, number> = await response.json();

      logger.log(LOG_TAG, 'Fetched from Blockstream:', JSON.stringify(data));

      const rateFor = (priority: TransactionPriority) =>
        toFeeRate(data[PRIORITY_BLOCK_TARGETS[priority]]);

      return {
        [TransactionPriority.ECONOMY]: rateFor(TransactionPriority.ECONOMY),
        [TransactionPriority.STANDARD]: rateFor(TransactionPriority.STANDARD),
        [TransactionPriority.PRIORITY]: rateFor(TransactionPriority.PRIORITY),
        minimum: toFeeRate(data[MINIMUM_FEE_BLOCK_TARGET]),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private updateCache(rates: FeeRates): void {
    this.cachedRates = rates;
    this.cacheTimestamp = Date.now();

    logger.log(LOG_TAG, 'Fee rates updated:', JSON.stringify(rates));

    this.observable.notify(rates);
  }

  private isCacheValid(): boolean {
    return Date.now() - this.cacheTimestamp < FEE_CACHE_DURATION_MS;
  }
}

export const feeEstimateService = new FeeEstimateService();
export default feeEstimateService;
