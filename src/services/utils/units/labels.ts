import { type Asset } from '../../wallet/types';
import { DisplayUnit } from './types';

const LIQUID_PREFIX = 'L-';

/**
 * Get display unit label for an asset
 *
 * - BTC: "BTC", "Sats", "Bits"
 * - L-BTC: "L-BTC", "L-Sats", "L-Bits"
 * - Lightning: same as BTC (no prefix)
 * - Non-BTC assets: asset.ticker (e.g., "USDT")
 *
 * @example
 * getAssetUnitLabel(btcAsset, DisplayUnit.BTC)   // "BTC"
 * getAssetUnitLabel(btcAsset, DisplayUnit.Sats)  // "Sats"
 * getAssetUnitLabel(lbtcAsset, DisplayUnit.BTC)  // "L-BTC"
 * getAssetUnitLabel(lbtcAsset, DisplayUnit.Sats) // "L-Sats"
 * getAssetUnitLabel(usdtAsset, DisplayUnit.BTC)  // "USDT"
 */
export function getAssetUnitLabel(asset: Asset, displayUnit: DisplayUnit): string {
  if (!asset.isBtcLike()) {
    return asset.ticker;
  }

  if (asset.isLBTC()) {
    return `${LIQUID_PREFIX}${displayUnit}`;
  }

  return displayUnit;
}
