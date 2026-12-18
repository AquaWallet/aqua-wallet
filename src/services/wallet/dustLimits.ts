import type { Asset } from './types';

/**
 * On-chain send minimums (smallest units). Fed into the send amount screen's validation so
 * a below-minimum on-chain amount is caught up front.
 */
export const GDK_MIN_SEND_BTC_SATS = 546;
export const GDK_MIN_SEND_LBTC_SATS = 100;
// GDK accepts smaller Liquid asset sends; this floor only keeps them out of the dust range.
export const MIN_SEND_LIQUID_ASSET_AMOUNT = 546;

export function getOnChainDustMinimum(asset: Asset): number {
  if (asset.isBTC()) return GDK_MIN_SEND_BTC_SATS;
  if (asset.isLBTC()) return GDK_MIN_SEND_LBTC_SATS;
  return MIN_SEND_LIQUID_ASSET_AMOUNT;
}
