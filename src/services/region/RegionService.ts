import { Region, RegionApiResponse, parseApiRegion } from './types';
import StaticRegions from '../../../assets/regions.json';
import { logger } from '../../utils/logger';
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
const CACHE_DURATION_MS = 60 * 60 * 1000;

// Pinned to the top of the list, in this order: Antarctica, Luna, Mars.
const PINNED_REGION_ISOS = ['AQ', 'LN', 'XM'];

const sortRegions = (regions: Region[]): Region[] => {
  const pinned: Region[] = [];
  const rest: Region[] = [];
  for (const region of regions) {
    (PINNED_REGION_ISOS.includes(region.iso) ? pinned : rest).push(region);
  }
  pinned.sort((a, b) => PINNED_REGION_ISOS.indexOf(a.iso) - PINNED_REGION_ISOS.indexOf(b.iso));
  rest.sort((a, b) => a.name.localeCompare(b.name));
  return [...pinned, ...rest];
};

class RegionServiceClass {
  private cachedRegions: Region[] | null = null;
  private cacheTimestamp: number = 0;
  private fetchPromise: Promise<Region[]> | null = null;

  async getRegions(): Promise<Region[]> {
    if (this.cachedRegions && Date.now() - this.cacheTimestamp < CACHE_DURATION_MS) {
      return this.cachedRegions;
    }

    if (this.fetchPromise) {
      return this.fetchPromise;
    }

    this.fetchPromise = this.fetchRegions();

    try {
      const regions = await this.fetchPromise;
      return regions;
    } finally {
      this.fetchPromise = null;
    }
  }

  private async fetchRegions(): Promise<Region[]> {
    try {
      logger.log(LOG_TAG, 'Fetching regions from API...');

      const response = await fetch(`${getAnkaraBaseUrl()}${REGIONS_PATH}`, {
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
        this.cachedRegions = regions;
        this.cacheTimestamp = Date.now();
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
    this.cachedRegions = regions;
    this.cacheTimestamp = Date.now();
    logger.log(LOG_TAG, `Loaded ${regions.length} regions from static JSON`);
    return regions;
  }

  getCachedRegions(): Region[] | null {
    return this.cachedRegions;
  }

  getRegionByIso(iso: string): Region | undefined {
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
