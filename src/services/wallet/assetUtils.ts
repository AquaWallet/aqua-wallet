import { Asset, AssetId } from './types';
import type { AssetPreferences } from '../settings/types';

export const formatFingerprint = (id: string): string => {
  if (id.length !== 8) return id;
  return `${id.substring(0, 4).toUpperCase()} ${id.substring(4, 8).toUpperCase()}`;
};

/**
 * Whether an asset is enabled (visible) for the user — the shared region/Manage-Assets gate.
 *
 * - With an explicit preference, enabled only when `order > 0`. Disabled values are not a single
 *   sentinel: region-disable writes `-1`, while a manual hide in Manage Assets writes
 *   `-(position + 1)` to preserve the sort slot — both are `<= 0`.
 * - With no preference, fall back to the asset default: non-removable core assets (BTC, L-BTC,
 *   L-USDt) are visible; removable assets are hidden.
 *
 * Used directly by WalletTab, ManageAssetsScreen (for its own toggle-state preview), and the
 * Swap-tab gate (`isSwapAssetVisible` in `src/services/swap/types.ts`).
 */
export function isAssetEnabled(asset: Asset, preferences: AssetPreferences): boolean {
  const pref = preferences[asset.id];
  if (pref) {
    return pref.order > 0;
  }
  return !asset.isRemovable();
}

function walletOrder(asset: Asset, preferences: AssetPreferences): number {
  return preferences[asset.id]?.order ?? asset.order;
}

/** The Wallet tab's order: BTC first, then the rest by their Manage Assets position. */
export function sortByWalletOrder(
  assets: readonly Asset[],
  preferences: AssetPreferences,
): Asset[] {
  const btc = assets.filter(asset => asset.isBTC());
  const rest = assets
    .filter(asset => !asset.isBTC())
    .sort((a, b) => walletOrder(a, preferences) - walletOrder(b, preferences));
  return [...btc, ...rest];
}

/** Core assets always present in Send/Receive menus, in display order. */
const CORE_MENU_ASSET_IDS = [
  AssetId.BTC,
  AssetId.LBTC,
  AssetId.LIGHTNING,
  AssetId.USDT_LIQUID,
] as const;

/**
 * Asset list for the Send/Receive menus: static core assets, then removable ones (regionals)
 * enabled in Manage Assets, sorted by pref order. The result is in final display order.
 */
export function buildMenuAssetList(walletAssets: Asset[], preferences: AssetPreferences): Asset[] {
  const regionals = walletAssets
    .filter(asset => asset.isRemovable() && isAssetEnabled(asset, preferences))
    // Enabled ⇒ pref.order > 0, so plain `??` matches ManageAssetsScreen's decodeAssetOrder here
    .sort((a, b) => walletOrder(a, preferences) - walletOrder(b, preferences));
  return [...CORE_MENU_ASSET_IDS.map(id => Asset.fromId(id)), ...regionals];
}

export function buildLiquidSendAssetIds(
  walletAssets: Asset[],
  preferences: AssetPreferences,
): AssetId[] {
  return buildMenuAssetList(walletAssets, preferences)
    .filter(asset => asset.isLiquidNetwork() && !asset.isAltUsdt())
    .map(asset => asset.id);
}
