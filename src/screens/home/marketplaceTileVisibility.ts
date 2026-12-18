import type { MarketplaceTileConfig } from '../../services/marketplace/types';
import { isTileSupportedInRegion } from './marketplaceTileRegions';

export interface VisibleTile {
  name: string;
  comingSoon: boolean;
}

/** Tiles to render for a region: live ones, plus inactive ones the server marks as coming soon. */
export function selectVisibleTiles(
  tiles: readonly MarketplaceTileConfig[],
  regionIso: string | undefined,
): VisibleTile[] {
  return tiles
    .filter(tile => tile.is_active || tile.coming_soon === true)
    .filter(tile => isTileSupportedInRegion(tile.name, regionIso))
    .map(tile => ({ name: tile.name, comingSoon: !tile.is_active }));
}
