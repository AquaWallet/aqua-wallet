import { useEffect, useState } from 'react';
import { useRetryableLoad } from '../../hooks/useRetryableLoad';
import { marketplaceService } from './MarketplaceService';
import { MarketplaceTileConfig } from './types';
import { logger } from '../../utils/logger';

const LOG_TAG = 'useMarketplaceTiles';

export interface UseMarketplaceTilesResult {
  tiles: MarketplaceTileConfig[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  isTileActive: (name: string) => boolean;
}

async function loadTiles(): Promise<MarketplaceTileConfig[]> {
  const tiles = await marketplaceService.getTiles();
  logger.log(LOG_TAG, `Loaded ${tiles.length} tiles`);
  return tiles;
}

export function useMarketplaceTiles(): UseMarketplaceTilesResult {
  // Read the warm cache once per hook instance: a cache that fills in later must not
  // flip this instance's "skip the first fetch" decision on some unrelated re-render.
  const [seededTiles] = useState(() => marketplaceService.getCachedTiles());

  const {
    data: tiles,
    isLoading,
    error,
    retry,
  } = useRetryableLoad(loadTiles, [], { empty: [], seed: seededTiles, logTag: LOG_TAG });

  return {
    tiles,
    isLoading,
    error,
    retry,
    isTileActive: (name: string) => marketplaceService.isTileActive(name),
  };
}

export function useMarketplaceTilesPrefetch(): () => void {
  useEffect(() => marketplaceService.prefetchTiles(), []);
  return () => marketplaceService.prefetchTiles();
}
