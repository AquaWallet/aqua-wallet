import { Asset, AssetId } from './types';
import type { AssetPreferences } from '../settings/types';

export const formatFingerprint = (id: string): string => {
  if (id.length !== 8) return id;
  return `${id.substring(0, 4).toUpperCase()} ${id.substring(4, 8).toUpperCase()}`;
};

/**
 * Whether an asset is switched on — the shared region/Manage-Assets gate.
 *
 * - With an explicit preference, enabled only when `order > 0`. Disabled values are not a single
 *   sentinel: region-disable writes `-1`, while a manual hide in Manage Assets writes
 *   `-(position + 1)` to preserve the sort slot — both are `<= 0`.
 * - With no preference, fall back to `asset.isEnabledByDefault()` (BTC, L-BTC, L-USDt on; the
 *   regionals off).
 *
 * This is the Manage Assets switch state; what the wallet shows is `isAssetVisible`.
 */
export function isAssetEnabled(asset: Asset, preferences: AssetPreferences): boolean {
  const pref = preferences[asset.id];
  if (pref) {
    return pref.order > 0;
  }
  return asset.isEnabledByDefault();
}

/**
 * Shown on Home, in the Send/Receive menus and in Swap: switched on, or held (a non-zero balance,
 * `useWallet().heldAssetIds`) so funds never vanish.
 */
export function isAssetVisible(
  asset: Asset,
  preferences: AssetPreferences,
  heldAssetIds: ReadonlySet<string>,
): boolean {
  return heldAssetIds.has(asset.id) || isAssetEnabled(asset, preferences);
}

/** The Manage Assets slot of a pref order, shown or hidden; `fallback` when it stores none (`-1`). */
export function decodeAssetOrder(pref: { order: number } | undefined, fallback: number): number {
  if (!pref || pref.order === -1) return fallback;
  if (pref.order < -1) return Math.abs(pref.order) - 1;
  return pref.order;
}

/** By Manage Assets slot, decoded so a held asset that is switched off keeps its place. */
export function compareAssetOrder(preferences: AssetPreferences): (a: Asset, b: Asset) => number {
  return (a: Asset, b: Asset): number =>
    decodeAssetOrder(preferences[a.id], a.order) - decodeAssetOrder(preferences[b.id], b.order);
}

/** What `useAssetVisibility()` returns: the one place screens learn what to show and in which order. */
export interface AssetVisibility {
  isVisible(asset: Asset): boolean;
  compareOrder(a: Asset, b: Asset): number;
}

/** The Wallet tab's order: BTC first, then the rest by their Manage Assets position. */
export function sortByWalletOrder(
  assets: readonly Asset[],
  compareOrder: AssetVisibility['compareOrder'],
): Asset[] {
  const btc = assets.filter(asset => asset.isBTC());
  const rest = assets.filter(asset => !asset.isBTC()).sort(compareOrder);
  return [...btc, ...rest];
}

/** Send/Receive menu head, in display order. L-USDt (and with it the USDt group) only while visible. */
const CORE_MENU_ASSET_IDS: readonly AssetId[] = [
  AssetId.BTC,
  AssetId.LBTC,
  AssetId.LIGHTNING,
  AssetId.USDT_LIQUID,
];

/**
 * Asset list for the Send/Receive menus: the core assets, then the visible regionals sorted by
 * pref order. The result is in final display order.
 */
export function buildMenuAssetList(walletAssets: Asset[], visibility: AssetVisibility): Asset[] {
  const core = CORE_MENU_ASSET_IDS.map(id => Asset.fromId(id)).filter(
    asset => !asset.isUsdtLiquid() || visibility.isVisible(asset),
  );
  const regionals = walletAssets
    .filter(asset => !CORE_MENU_ASSET_IDS.includes(asset.id) && visibility.isVisible(asset))
    .sort(visibility.compareOrder);
  return [...core, ...regionals];
}

export function buildLiquidSendAssetIds(
  walletAssets: Asset[],
  visibility: AssetVisibility,
): AssetId[] {
  return buildMenuAssetList(walletAssets, visibility)
    .filter(asset => asset.isLiquidNetwork() && !asset.isAltUsdt())
    .map(asset => asset.id);
}
