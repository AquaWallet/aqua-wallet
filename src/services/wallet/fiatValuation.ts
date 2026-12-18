import type { CurrencyCode } from '../utils/types';
import type { Asset, AssetId } from './types';

export interface FiatConverters {
  satoshiToFiat: (satoshi: number) => number;
  usdToFiat: (usd: number) => number;
  fromSmallestUnit: (smallestUnit: number, asset: Asset) => number;
}

export interface FiatValuationInputs {
  /** The currency the converters produce: that of the cached rate they read. */
  currency: CurrencyCode;
  /** `usdToFiat` can run: the user's currency is USD, or the USD cross-rate is cached. */
  usdRateAvailable: boolean;
  balances: ReadonlyArray<{ asset: Asset; balance: number }>;
}

/**
 * The wallet's fiat values from one rate, all in `currency`. The Home header shows `total` and
 * each row its `byAsset` entry, so the two cannot disagree on the rate or the currency.
 */
export interface FiatValuation {
  readonly currency: CurrencyCode;
  /**
   * `null` while an L-USDt balance needs the USD cross-rate that is not cached yet. An empty
   * wallet is `0`, never `null` - that difference is what lets the home header tell "no funds"
   * apart from "still loading".
   */
  readonly total: number | null;
  /** Each asset with a BTC rate (`hasFiatRate`), zero balances included. */
  readonly byAsset: ReadonlyMap<AssetId, number>;
}

export function computeFiatValuation(
  { currency, usdRateAvailable, balances }: FiatValuationInputs,
  convert: FiatConverters,
): FiatValuation {
  const byAsset = new Map<AssetId, number>();
  let total: number | null = 0;

  for (const { asset, balance } of balances) {
    if (asset.hasFiatRate()) {
      const value = convert.satoshiToFiat(balance);
      byAsset.set(asset.id, value);
      if (total !== null) total += value;
    } else if (asset.isUsdtLiquid() && balance !== 0 && total !== null) {
      total = usdRateAvailable
        ? total + convert.usdToFiat(convert.fromSmallestUnit(balance, asset))
        : null;
    }
    // Regional stablecoins (DePix, EURx, MEXAS) are pegged to other fiat currencies and need
    // a cross-rate before they can join the total.
  }
  return { currency, total, byAsset };
}

export function isSameValuation(a: FiatValuation | null, b: FiatValuation | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.currency !== b.currency || a.total !== b.total || a.byAsset.size !== b.byAsset.size) {
    return false;
  }
  for (const [assetId, value] of a.byAsset) {
    if (b.byAsset.get(assetId) !== value) return false;
  }
  return true;
}
