import DeviceInfo from 'react-native-device-info';
import { Region, RegionApiResponse, parseApiRegion } from './types';
import StaticRegions from '../../../assets/regions.json';
import { logger } from '../../utils/logger';
import { getAnkaraEnvironment } from '../../config/ankaraConfig';
import { getAnkaraBaseUrl, getAnkaraRequestHeaders } from '../../config/urls';

/**
 * Caches the region list for an hour and collapses concurrent callers onto a single
 * in-flight fetch.
 *
 * - If the API call fails or returns an empty list, falls back to the bundled static
 *   JSON — `getRegions()` always resolves, never rejects.
 */

const LOG_TAG = 'RegionService';

const REGIONS_PATH = '/api/v1/marketplace/regions';

// Ankara gives a request with no build the region codes of earlier releases (LN for Luna).
const regionsUrl = () =>
  `${getAnkaraBaseUrl()}${REGIONS_PATH}?build=${encodeURIComponent(DeviceInfo.getBuildNumber())}`;
const CACHE_DURATION_MS = 60 * 60 * 1000;

const sortRegions = (regions: Region[]): Region[] =>
  [...regions].sort((a, b) => a.name.localeCompare(b.name));

export class RegionServiceClass {
  private cachedRegions: Region[] | null = null;
  private cacheTimestamp: number = 0;
  private fetchPromise: Promise<Region[]> | null = null;
  // The environment the cache and the request in flight belong to.
  private environment = getAnkaraEnvironment();

  async getRegions(): Promise<Region[]> {
    this.followEnvironment();
    if (this.cachedRegions && Date.now() - this.cacheTimestamp < CACHE_DURATION_MS) {
      return this.cachedRegions;
    }

    this.fetchPromise ??= this.load();
    return this.fetchPromise;
  }

  /** Each environment has its own region list, so a change drops what the other one gave. */
  private followEnvironment(): void {
    const environment = getAnkaraEnvironment();
    if (environment === this.environment) return;
    this.environment = environment;
    this.fetchPromise = null;
    this.clearCache();
  }

  private async load(): Promise<Region[]> {
    const environment = this.environment;
    const regions = await this.fetchRegions();
    // The environment changed during the request, so this answer is from the other server.
    if (environment !== getAnkaraEnvironment()) return this.getRegions();
    this.cachedRegions = regions;
    this.cacheTimestamp = Date.now();
    this.fetchPromise = null;
    return regions;
  }

  private async fetchRegions(): Promise<Region[]> {
    try {
      logger.log(LOG_TAG, 'Fetching regions from API...');

      const response = await fetch(regionsUrl(), {
        method: 'GET',
        headers: getAnkaraRequestHeaders({ 'Content-Type': 'application/json' }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error: ${response.status}`);
      }

      const data: RegionApiResponse = await response.json();
      const apiRegions = data?.QueryResponse?.Regions;

      if (apiRegions && apiRegions.length > 0) {
        const regions = sortRegions(apiRegions.map(parseApiRegion));
        logger.log(LOG_TAG, `Loaded ${regions.length} regions from API`);
        return regions;
      }

      throw new Error('Empty regions response');
    } catch (error) {
      logger.warn(LOG_TAG, 'RegionService API fetch failed, using static fallback:', String(error));
      return this.getStaticRegions();
    }
  }

  private getStaticRegions(): Region[] {
    const regions = sortRegions(StaticRegions as Region[]);
    logger.log(LOG_TAG, `Loaded ${regions.length} regions from static JSON`);
    return regions;
  }

  getCachedRegions(): Region[] | null {
    this.followEnvironment();
    return this.cachedRegions;
  }

  getRegionByIso(iso: string): Region | undefined {
    this.followEnvironment();
    if (this.cachedRegions) {
      return this.cachedRegions.find(r => r.iso === iso);
    }
    return (StaticRegions as Region[]).find(r => r.iso === iso);
  }

  clearCache(): void {
    this.cachedRegions = null;
    this.cacheTimestamp = 0;
    logger.log(LOG_TAG, 'Cache cleared');
  }
}

export const regionService = new RegionServiceClass();
