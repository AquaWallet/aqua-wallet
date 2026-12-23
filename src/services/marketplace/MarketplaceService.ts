import { Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import BundledTiles from '../../../assets/defaultTiles.json';
import { getAnkaraEnvironment } from '../../config/ankaraConfig';
import { logger } from '../../utils/logger';
import { TABLES } from '../database';
import { getAnkaraConfigClient, type AnkaraConfigClient } from '../settings/AnkaraConfigClient';
import { readEavRow, upsertEavRow } from '../settings/eav';
import { MARKETPLACE_TILES_PREFIX } from '../settings/keys';
import {
  parseMarketplaceTiles,
  type BundledMarketplaceTiles,
  type MarketplaceTileData,
} from './types';

const LOG_TAG = 'MarketplaceService';

const CACHE_DURATION_MS = 60 * 60 * 1000;
// Home asks for the tiles on every return, so a fallback is kept for a short time too.
const FALLBACK_CACHE_DURATION_MS = 5 * 60 * 1000;

export interface MarketplaceServiceDeps {
  now: () => number;
  bundled: BundledMarketplaceTiles;
  client: Pick<AnkaraConfigClient, 'getSetup'>;
}

const DEFAULT_DEPS: MarketplaceServiceDeps = {
  now: () => Date.now(),
  bundled: BundledTiles as BundledMarketplaceTiles,
  client: getAnkaraConfigClient(),
};

/**
 * The marketplace tiles of one region, from the first source that has them: Ankara, the copy
 * saved from the last good response, the copy that shipped with the app.
 *
 * An Ankara response is cached for one hour, per environment and region. A fallback is cached for
 * five minutes, then Ankara is asked again. Concurrent calls for a region share one request.
 */
export class MarketplaceServiceClass {
  private readonly deps: MarketplaceServiceDeps;
  private readonly cache = new Map<string, { tiles: MarketplaceTileData[]; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<MarketplaceTileData[]>>();

  constructor(deps: Partial<MarketplaceServiceDeps> = {}) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

  async getTiles(region?: string): Promise<MarketplaceTileData[]> {
    const key = this.cacheKey(region);
    const cached = this.cache.get(key);
    if (cached && this.deps.now() < cached.expiresAt) {
      return cached.tiles;
    }

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.load(key, region).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    return pending;
  }

  prefetchTiles(region?: string): void {
    this.getTiles(region).catch(error => logger.warn(LOG_TAG, 'Prefetch failed', error));
  }

  getCachedTiles(region?: string): MarketplaceTileData[] | null {
    return this.cache.get(this.cacheKey(region))?.tiles ?? null;
  }

  clearCache(): void {
    this.cache.clear();
    logger.log(LOG_TAG, 'Cache cleared');
  }

  // Staging and prod hold different setups, so neither a cached nor a saved copy crosses over.
  private cacheKey(region?: string): string {
    return `${getAnkaraEnvironment()}_${region ? region.toUpperCase() : 'base'}`;
  }

  private async load(key: string, region?: string): Promise<MarketplaceTileData[]> {
    try {
      const tiles = await this.fetchTiles(region);
      this.cache.set(key, { tiles, expiresAt: this.deps.now() + CACHE_DURATION_MS });
      await this.save(key, tiles);
      return tiles;
    } catch (error) {
      logger.warn(LOG_TAG, 'Fetch failed, using the saved or bundled tiles', error);
      const tiles = (await this.readSaved(key)) ?? this.bundledTiles(region);
      this.cache.set(key, { tiles, expiresAt: this.deps.now() + FALLBACK_CACHE_DURATION_MS });
      return tiles;
    }
  }

  private async fetchTiles(region?: string): Promise<MarketplaceTileData[]> {
    // A call apart from the flags one: with a region sent, the flags in the response differ.
    const setup = await this.deps.client.getSetup({
      build: DeviceInfo.getBuildNumber(),
      os: Platform.OS,
      region: region?.toUpperCase(),
    });
    const tiles = parseMarketplaceTiles(setup?.marketplace_tiles);
    if (!tiles) {
      throw new Error('Unexpected tiles response');
    }
    logger.log(LOG_TAG, `Loaded ${tiles.length} marketplace tiles from API`);
    return tiles;
  }

  private async save(key: string, tiles: MarketplaceTileData[]): Promise<void> {
    const name = MARKETPLACE_TILES_PREFIX + key;
    const json = JSON.stringify(tiles);
    try {
      // Each write makes every reader of `app_settings` load again, so an unchanged copy stays.
      if ((await readEavRow(TABLES.appSettings, null, name)) === json) return;
      await upsertEavRow(TABLES.appSettings, null, name, json);
    } catch (error) {
      // The tiles are still good to show; only the offline copy is missing.
      logger.warn(LOG_TAG, 'Could not save the tiles', error);
    }
  }

  private async readSaved(key: string): Promise<MarketplaceTileData[] | null> {
    try {
      const raw = await readEavRow(TABLES.appSettings, null, MARKETPLACE_TILES_PREFIX + key);
      return raw === null ? null : parseMarketplaceTiles(JSON.parse(raw));
    } catch (error) {
      logger.warn(LOG_TAG, 'Could not read the saved tiles', error);
      return null;
    }
  }

  private bundledTiles(region?: string): MarketplaceTileData[] {
    const { base, regions } = this.deps.bundled;
    return (region && regions[region.toUpperCase()]) || base;
  }
}

export const marketplaceService = new MarketplaceServiceClass();
