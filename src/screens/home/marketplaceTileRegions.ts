// TODO: At some point, this will depend only on the back-end and we will remove this file altogether.

// Antarctica, Luna, Mars: the regions where product previews tiles that are not ready elsewhere.
const PREVIEW_REGIONS: ReadonlySet<string> = new Set(['AQ', 'LN', 'XM']);

/** Tile keys (matching server `tile.name` / marketplaceTileRegistry keys) mapped to allowed regions */
export const MARKETPLACE_TILE_REGIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  chapsmart: new Set(['TZ']),
  moneybadger: new Set(['ZA']),
  gift_cards_usebitcoin: new Set(['JP']),
  top_up_depix: new Set(['BR']),
  dolphin_card: PREVIEW_REGIONS,
  lendasat: PREVIEW_REGIONS,
};

/**
 * Check if a marketplace tile is supported in the given region.
 *
 * @param tileName - server tile key (e.g. 'chapsmart')
 * @returns true if the tile has no region restriction, or the region matches
 */
export function isTileSupportedInRegion(tileName: string, regionIso: string | undefined): boolean {
  const allowedRegions = MARKETPLACE_TILE_REGIONS[tileName];
  if (!allowedRegions) return true;
  if (!regionIso) return false;
  return allowedRegions.has(regionIso.toUpperCase());
}
