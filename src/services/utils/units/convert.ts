import { DisplayUnit, DISPLAY_UNIT_CONFIG } from './types';
import type { Asset } from '../../wallet/types';

/**
 * - Amount unit conversion: BTC-like assets (BTC, L-BTC, Lightning) convert via DisplayUnit
 *   (BTC/Sats/Bits), all other assets convert via asset.precision.
 * - Exposed to the rest of the app via utilsService.units / useUtils().units — prefer these
 *   over hand-rolled unit math.
 */

/**
 * Convert satoshis to display unit value
 *
 * For BTC-like assets only (BTC, L-BTC, Lightning).
 * For other assets, use asset.precision directly.
 *
 * @example
 * convertSatsToUnit(12345, DisplayUnit.BTC)  // 0.00012345
 * convertSatsToUnit(12345, DisplayUnit.Sats) // 12345
 * convertSatsToUnit(12345, DisplayUnit.Bits) // 123.45
 */
export function convertSatsToUnit(sats: number, displayUnit: DisplayUnit): number {
  const config = DISPLAY_UNIT_CONFIG[displayUnit];
  return sats / config.satsPerUnit;
}

/**
 * Convert display unit value to satoshis
 *
 * For BTC-like assets only (BTC, L-BTC, Lightning).
 * For other assets, use asset.precision directly.
 *
 * @param amount - Amount in display unit
 * @returns Rounded to the nearest integer
 *
 * @example
 * convertUnitToSats(0.00012345, DisplayUnit.BTC)  // 12345
 * convertUnitToSats(12345, DisplayUnit.Sats)      // 12345
 * convertUnitToSats(123.45, DisplayUnit.Bits)     // 12345
 */
export function convertUnitToSats(amount: number, displayUnit: DisplayUnit): number {
  const config = DISPLAY_UNIT_CONFIG[displayUnit];
  return Math.round(amount * config.satsPerUnit);
}

/**
 * @returns Number of decimal places
 *
 * @example
 * getDisplayPrecision(DisplayUnit.BTC)  // 8
 * getDisplayPrecision(DisplayUnit.Sats) // 0
 * getDisplayPrecision(DisplayUnit.Bits) // 2
 */
export function getDisplayUnitPrecision(displayUnit: DisplayUnit): number {
  return DISPLAY_UNIT_CONFIG[displayUnit].displayPrecision;
}

/**
 * @example
 * getSatsPerUnit(DisplayUnit.BTC)  // 100_000_000
 * getSatsPerUnit(DisplayUnit.Sats) // 1
 * getSatsPerUnit(DisplayUnit.Bits) // 100
 */
export function getSatsPerUnit(displayUnit: DisplayUnit): number {
  return DISPLAY_UNIT_CONFIG[displayUnit].satsPerUnit;
}

/**
 * Convert smallest unit to display value using asset precision
 *
 * For non-BTC assets (USDT, etc.) that use precision instead of display units.
 *
 * @param precision - Decimal places
 *
 * @example
 * smallestUnitToValue(100000000, 8) // 1.0 (1 USDT on Liquid)
 * smallestUnitToValue(100, 2)       // 1.0
 */
export function smallestUnitToValue(smallestUnit: number, precision: number): number {
  return smallestUnit / Math.pow(10, precision);
}

/**
 * Convert display value to smallest unit using asset precision
 *
 * For non-BTC assets (USDT, etc.) that use precision instead of display units.
 *
 * @param precision - Decimal places
 * @returns Rounded to the nearest integer
 *
 * @example
 * valueToSmallestUnit(1.0, 8) // 100000000
 * valueToSmallestUnit(1.0, 2) // 100
 */
export function valueToSmallestUnit(value: number, precision: number): number {
  return Math.round(value * Math.pow(10, precision));
}

/**
 * Convert human-readable value to smallest unit for any asset
 *
 * For BTC-like assets: uses displayUnit (BTC/Sats/Bits) conversion
 * For non-BTC assets: uses asset.precision
 *
 * @param value - What the user enters, not the smallest unit
 * @param displayUnit - Display unit for BTC-like assets
 * @returns Sats for BTC-like assets, precision-based smallest unit for others
 *
 * @example
 * // BTC with displayUnit = BTC: 0.001 BTC → 100000 sats
 * convertToSmallestUnit(0.001, btcAsset, DisplayUnit.BTC) // 100000
 *
 * // USDT with precision 8: 1.5 USDT → 150000000
 * convertToSmallestUnit(1.5, usdtAsset, DisplayUnit.BTC) // 150000000
 */
export function convertToSmallestUnit(
  value: number,
  asset: Asset,
  displayUnit: DisplayUnit,
): number {
  if (asset.isBtcLike()) {
    return convertUnitToSats(value, displayUnit);
  }
  return valueToSmallestUnit(value, asset.precision);
}

/**
 * Convert smallest unit to human-readable value for any asset
 *
 * For BTC-like assets: uses displayUnit (BTC/Sats/Bits) conversion
 * For non-BTC assets: uses asset.precision
 *
 * @param smallestUnit - Sats for BTC-like assets, precision-based smallest unit otherwise
 * @param displayUnit - Display unit for BTC-like assets
 *
 * @example
 * // BTC with displayUnit = BTC: 100000 sats → 0.001 BTC
 * convertFromSmallestUnit(100000, btcAsset, DisplayUnit.BTC) // 0.001
 *
 * // USDT with precision 8: 150000000 → 1.5 USDT
 * convertFromSmallestUnit(150000000, usdtAsset, DisplayUnit.BTC) // 1.5
 */
export function convertFromSmallestUnit(
  smallestUnit: number,
  asset: Asset,
  displayUnit: DisplayUnit,
): number {
  if (asset.isBtcLike()) {
    return convertSatsToUnit(smallestUnit, displayUnit);
  }
  return smallestUnitToValue(smallestUnit, asset.precision);
}
