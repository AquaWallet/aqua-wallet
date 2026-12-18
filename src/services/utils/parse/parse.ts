import type { Asset } from '../../wallet/types';
import { DisplayUnit } from '../units';
import { getDisplayUnitPrecision, getSatsPerUnit } from '../units/convert';
import { getCurrencyFormat } from '../helpers';
import type { CurrencyCode } from '../types';
import { THIN_SPACE, NON_BREAKING_SPACE, ZERO_WIDTH_SPACE } from '../format/constants';

/**
 * Clean amount string - handles locale-specific decimal separators
 *
 * Normalizes user input by:
 * 1. Removing all types of spaces (regular, thin, non-breaking, zero-width)
 * 2. Removing thousands separators based on currency format
 * 3. Converting decimal separator to period for parsing
 *
 * Trusts currencyCode for separator interpretation.
 *
 * @returns Normalized string with period as decimal separator
 *
 * @example
 * cleanAmountString("1,234.56", "USD") // "1234.56"
 * cleanAmountString("1.234,56", "EUR") // "1234.56"
 * cleanAmountString("0.00 000 001", "USD") // "0.00000001"
 * cleanAmountString("100,000", "USD") // "100000" (comma = thousands)
 * cleanAmountString("100.000", "EUR") // "100000" (period = thousands)
 */
export function cleanAmountString(amount: string, currencyCode: CurrencyCode): string {
  const format = getCurrencyFormat(currencyCode);

  let cleaned = amount
    .replace(/ /g, '')
    .replace(new RegExp(THIN_SPACE, 'g'), '')
    .replace(new RegExp(NON_BREAKING_SPACE, 'g'), '')
    .replace(new RegExp(ZERO_WIDTH_SPACE, 'g'), '');

  if (!cleaned) return '0';

  const { decimalSeparator, thousandsSeparator } = format;

  if (thousandsSeparator) {
    cleaned = cleaned.split(thousandsSeparator).join('');
  }

  if (decimalSeparator !== '.') {
    cleaned = cleaned.replace(decimalSeparator, '.');
  }

  return cleaned || '0';
}

export function parseAmountToSmallestUnit(
  amount: string,
  asset: Asset,
  displayUnit: DisplayUnit,
  currencyCode: CurrencyCode,
): number {
  const cleaned = cleanAmountString(amount, currencyCode);
  const parsed = parseFloat(cleaned);
  if (isNaN(parsed) || parsed < 0) return 0;

  if (asset.isBtcLike()) {
    const satsPerUnit = getSatsPerUnit(displayUnit);
    return Math.round(parsed * satsPerUnit);
  }
  return Math.round(parsed * Math.pow(10, asset.precision));
}

/**
 * Parse raw amount string (with "." as decimal) to smallest unit
 *
 * Use this when input comes from numpad or internal sources where
 * decimal separator is always "." regardless of locale.
 *
 * @param rawAmount - Amount string with "." as decimal separator
 * @param displayUnit - Display unit for BTC-like assets
 * @returns Amount in smallest unit (satoshis or precision-based)
 */
export function parseRawToSmallestUnit(
  rawAmount: string,
  asset: Asset,
  displayUnit: DisplayUnit,
): number {
  const parsed = parseFloat(rawAmount);
  if (isNaN(parsed) || parsed < 0) return 0;

  if (asset.isBtcLike()) {
    const satsPerUnit = getSatsPerUnit(displayUnit);
    return Math.round(parsed * satsPerUnit);
  }
  return Math.round(parsed * Math.pow(10, asset.precision));
}

export function getInputPrecision(asset: Asset, displayUnit: DisplayUnit): number {
  if (asset.isBtcLike()) {
    return getDisplayUnitPrecision(displayUnit);
  }
  return asset.precision;
}

/**
 * Parse raw fiat string (with "." as decimal) to number
 *
 * Use this when input comes from numpad where decimal separator is always "."
 * Fiat has 2 decimal precision but this function doesn't validate that.
 *
 * @param rawAmount - Fiat amount string with "." as decimal separator
 * @returns Fiat value as number, or 0 if invalid
 *
 * @example
 * parseRawFiat("123.45") // 123.45
 * parseRawFiat("1000")   // 1000
 * parseRawFiat("")       // 0
 */
export function parseRawFiat(rawAmount: string): number {
  if (!rawAmount) return 0;
  const parsed = parseFloat(rawAmount);
  if (isNaN(parsed) || parsed < 0) return 0;
  return parsed;
}

/**
 * Parse locale-formatted fiat string to number
 *
 * Use this when input may contain locale-specific separators
 * (e.g., "1,234.56" for USD or "1.234,56" for EUR).
 *
 * @param amount - Fiat amount string with locale-specific separators
 * @returns Fiat value as number, or 0 if invalid
 *
 * @example
 * parseFiat("1,234.56", "USD") // 1234.56
 * parseFiat("1.234,56", "EUR") // 1234.56
 */
export function parseFiat(amount: string, currencyCode: CurrencyCode): number {
  const cleaned = cleanAmountString(amount, currencyCode);
  const parsed = parseFloat(cleaned);
  if (isNaN(parsed) || parsed < 0) return 0;
  return parsed;
}
