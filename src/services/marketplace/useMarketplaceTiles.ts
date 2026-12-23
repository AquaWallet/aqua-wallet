import { useEffect, useState } from 'react';
import { useRetryableLoad } from '../../hooks/useRetryableLoad';
import { marketplaceService } from './MarketplaceService';
import type { MarketplaceTileData } from './types';

const LOG_TAG = 'useMarketplaceTiles';

export interface UseMarketplaceTilesResult {
  tiles: MarketplaceTileData[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
}

export function useMarketplaceTiles(region?: string): UseMarketplaceTilesResult {
  // Read the warm cache once per hook instance: a cache that fills in later must not
  // flip this instance's "skip the first fetch" decision on some unrelated re-render.
  const [seeded] = useState(() => ({
    region,
    tiles: marketplaceService.getCachedTiles(region),
  }));

  const {
    data: tiles,
    isLoading,
    error,
    retry,
  } = useRetryableLoad(() => marketplaceService.getTiles(region), [region], {
    empty: [],
    // The seed belongs to the region it was read for; another region must load its own tiles.
    seed: seeded.region === region ? seeded.tiles : null,
    logTag: LOG_TAG,
  });

  return { tiles, isLoading, error, retry };
}

export function useMarketplaceTilesPrefetch(region?: string): () => void {
  useEffect(() => marketplaceService.prefetchTiles(region), [region]);
  return () => marketplaceService.prefetchTiles(region);
}
