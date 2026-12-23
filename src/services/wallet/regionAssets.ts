import { AssetId } from './types';
import { getCurrencyForCountry } from '../utils/helpers';
import { CurrencyCode } from '../utils/types';

const REGIONAL_ASSET_BY_CURRENCY: Partial<Record<CurrencyCode, AssetId>> = {
  [CurrencyCode.MXN]: AssetId.MEXAS,
  [CurrencyCode.BRL]: AssetId.DEPIX,
  [CurrencyCode.EUR]: AssetId.EURX,
};

export function getRegionalAssetIds(regionIso: string): AssetId[] {
  const currency = getCurrencyForCountry(regionIso);
  const assetId = currency ? REGIONAL_ASSET_BY_CURRENCY[currency] : undefined;
  return assetId ? [assetId] : [];
}
