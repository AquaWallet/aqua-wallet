import { AssetId } from './types';

export const EURO_COUNTRIES: ReadonlySet<string> = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PT',
  'SK',
  'SI',
  'ES',
  'AD',
  'MC',
  'SM',
  'VA',
  'ME',
  'XK',
]);

export const REGIONAL_ASSET_IDS: ReadonlySet<AssetId> = new Set([
  AssetId.DEPIX,
  AssetId.EURX,
  AssetId.MEXAS,
]);

export function isEuroRegion(iso: string): boolean {
  return EURO_COUNTRIES.has(iso.toUpperCase());
}

export function getRegionalAssetIds(regionIso: string): AssetId[] {
  const iso = regionIso.toUpperCase();

  if (iso === 'MX') return [AssetId.MEXAS];
  if (iso === 'BR') return [AssetId.DEPIX];
  if (isEuroRegion(iso)) return [AssetId.EURX];

  return [];
}
