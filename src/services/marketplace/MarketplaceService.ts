import { Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { MarketplaceTileConfig } from './types';
import { logger } from '../../utils/logger';
import { getAnkaraBaseUrl, getAnkaraRequestHeaders } from '../../config/urls';

const LOG_TAG = 'MarketplaceService';

const TILES_PATH = '/api/v1/marketplace/tiles/';
const CACHE_DURATION_MS = 60 * 60 * 1000; // 1 hour

/** Ankara needs the build and OS to hide tiles from a build under store review. */
export function tilesUrl(baseUrl: string, build: string, os: string): string {
  return `${baseUrl}${TILES_PATH}?build=${encodeURIComponent(build)}&os=${encodeURIComponent(os)}`;
}

/**
 * Fetches marketplace tile visibility config from Ankara and caches it for one hour.
 *
 * - Concurrent calls to getTiles() share a single in-flight fetch instead of issuing
 *   duplicate requests.
 * - isTileActive()/getCachedTiles() read that cache synchronously and never trigger a
 *   fetch themselves — call getTiles() (or the useMarketplaceTiles hook) first, or they
 *   silently return false/null.
 */
class MarketplaceServiceClass {
  private cachedTiles: MarketplaceTileConfig[] | null = null;
  private cacheTimestamp: number = 0;
  private fetchPromise: Promise<MarketplaceTileConfig[]> | null = null;

  async getTiles(): Promise<MarketplaceTileConfig[]> {
    if (this.cachedTiles && Date.now() - this.cacheTimestamp < CACHE_DURATION_MS) {
      return this.cachedTiles;
    }

    if (this.fetchPromise) {
      return this.fetchPromise;
    }

    this.fetchPromise = this.fetchTiles();

    try {
      return await this.fetchPromise;
    } finally {
      this.fetchPromise = null;
    }
  }

  private async fetchTiles(): Promise<MarketplaceTileConfig[]> {
    logger.log(LOG_TAG, 'Fetching marketplace tiles from API...');

    const url = tilesUrl(getAnkaraBaseUrl(), DeviceInfo.getBuildNumber(), Platform.OS);
    const response = await fetch(url, {
      method: 'GET',
      headers: getAnkaraRequestHeaders({ 'Content-Type': 'application/json' }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }

    const tiles: MarketplaceTileConfig[] = await response.json();

    this.cachedTiles = tiles;
    this.cacheTimestamp = Date.now();
    logger.log(LOG_TAG, `Loaded ${tiles.length} marketplace tiles from API`);

    return tiles;
  }

  prefetchTiles(): void {
    this.getTiles().catch(error => logger.warn(LOG_TAG, 'Prefetch failed', error));
  }

  isTileActive(name: string): boolean {
    return this.cachedTiles?.find(t => t.name === name)?.is_active ?? false;
  }

  getCachedTiles(): MarketplaceTileConfig[] | null {
    return this.cachedTiles;
  }

  clearCache(): void {
    this.cachedTiles = null;
    this.cacheTimestamp = 0;
    logger.log(LOG_TAG, 'Cache cleared');
  }
}

export const marketplaceService = new MarketplaceServiceClass();
