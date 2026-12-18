/**
 * Central amount-formatting module.
 *
 * - Fiat amounts are major units; crypto amounts are smallest units (BTC-like via
 *   `displayUnit`, others via `asset.precision`) — `formatAmount` dispatches on `target.kind`,
 *   so its `value` unit basis depends on the target passed in.
 * - Sign display (`SignMode`) always reflects the input's true sign, never fabricates one.
 */
import {
  THIN_SPACE,
  THOUSANDS_SEPARATOR_REGEX,
  REGEX_ESCAPE_PATTERN,
  TRAILING_ZEROS_REGEX,
  APPROX_GLYPH,
} from './constants';
import { CurrencyCode, FormatRules } from '../types';
import { getCurrencyFormat } from '../helpers';
import { DisplayUnit } from '../units';
import { convertSatsToUnit, getDisplayUnitPrecision, smallestUnitToValue } from '../units/convert';
import { getAssetUnitLabel } from '../units/labels';
import type { Asset } from '../../wallet/types';
import { FEE_RATE_UNIT, FEE_RATE_UNIT_PLURAL } from '../../fee/feeRateUnit';

/**
 * Sign display mode. `sign` always reflects the true mathematical sign of the numeric
 * value passed in — it never fabricates a sign. To display a naturally positive value as
 * an outflow (e.g. a send amount), negate the number before formatting.
 */
export type SignMode = 'auto' | 'always' | 'never';

export interface SignedFormatOptions {
  /**
   * 'auto' (default): '-' if the value is negative, nothing otherwise.
   * 'always': show the true sign always, including '+' for zero/positive.
   * 'never': strip any sign character regardless of value.
   */
  sign?: SignMode;
  /** Prefix the result with the approx glyph + one space */
  approx?: boolean;
}

export interface FiatFormatOptions extends SignedFormatOptions {
  /** Number of decimal places (defaults to currency's standard) */
  decimalPlaces?: number;
  withSymbol?: boolean;
  /** Compact K/M mantissa ("94.3K"); `decimalPlaces` is the mantissa precision (default 0) */
  abbreviated?: boolean;
  /**
   * 'nearest' (default), or a direction so a displayed bound stays on the safe side of the
   * real one: a minimum rounded 'up' and a maximum rounded 'down' can be typed back and pass.
   * Ignored when `abbreviated`.
   */
  rounding?: FiatRounding;
}

export type FiatRounding = 'nearest' | 'up' | 'down';

export interface CryptoFormatOptions extends SignedFormatOptions {
  /** Number of decimal places (non-BTC assets only; BTC-like uses display unit precision) */
  decimalPlaces?: number;
  removeTrailingZeros?: boolean;
  /** Append unit label after amount */
  withTicker?: boolean;
  /** Use 2dp for stablecoins in summary views (ignored for BTC-like assets) */
  compactStablecoin?: boolean;
  /** With `compactStablecoin`, show a non-zero amount below 0.01 in full instead of as 0.00 */
  revealSubCent?: boolean;
  /**
   * With `compactStablecoin`, show an amount with digits past the second decimal at full
   * precision, trailing zeros kept (1.00050000), instead of rounding it to 2dp
   */
  revealFullPrecision?: boolean;
}

const SUB_CENT_THRESHOLD = 0.01;
const COMPACT_STABLECOIN_DECIMALS = 2;

// Read off the fixed string: float math on `value` (0.29 * 100 = 28.999…) would invent a digit.
function hasDigitsPastCents(value: number, precision: number): boolean {
  const fraction = value.toFixed(precision).split('.')[1] ?? '';
  return /[1-9]/.test(fraction.slice(COMPACT_STABLECOIN_DECIMALS));
}

function resolveSignPrefix(sign: SignMode, isNegative: boolean): '' | '-' | '+' {
  switch (sign) {
    case 'never':
      return '';
    case 'always':
      return isNegative ? '-' : '+';
    case 'auto':
    default:
      return isNegative ? '-' : '';
  }
}

export function formatFiat(
  amount: number,
  currency: CurrencyCode,
  options: FiatFormatOptions = {},
): string {
  const {
    decimalPlaces,
    withSymbol = true,
    sign = 'auto',
    approx = false,
    abbreviated = false,
    rounding = 'nearest',
  } = options;

  const rules = getCurrencyFormat(currency);
  const places = decimalPlaces ?? rules.decimalPlaces;
  const value = abbreviated ? amount : roundFiat(amount, places, rounding);

  const isNegative = value < 0;
  const absValue = Math.abs(value);

  const formattedNumber = abbreviated
    ? formatAbbreviated(absValue, decimalPlaces ?? 0, rules)
    : formatDecimal(absValue, places, rules);
  const signPrefix = resolveSignPrefix(sign, isNegative);

  const result = withSymbol
    ? applySymbol(formattedNumber, rules, signPrefix)
    : `${signPrefix}${formattedNumber}`;

  return approx ? `${APPROX_GLYPH} ${result}` : result;
}

// Absorbs float noise: 2.1 * 100 is 210.00000000000003, which would otherwise ceil to 2.11.
const FIAT_ROUNDING_TOLERANCE = 1e-6;

function roundFiat(value: number, decimalPlaces: number, rounding: FiatRounding): number {
  if (rounding === 'nearest') return value;
  // Fiat currency decimals, not an asset's precision — the unit-conversion ban does not apply.
  const scale = 10 ** decimalPlaces;
  const scaled = value * scale;
  const rounded =
    rounding === 'up'
      ? Math.ceil(scaled - FIAT_ROUNDING_TOLERANCE)
      : Math.floor(scaled + FIAT_ROUNDING_TOLERANCE);
  return rounded / scale;
}

function formatDecimal(value: number, decimalPlaces: number, rules: FormatRules): string {
  const fixed = value.toFixed(decimalPlaces);
  const [integerPart, fractionalPart] = fixed.split('.');

  const formattedInteger = formatIntegerPart(integerPart, rules.thousandsSeparator);

  if (fractionalPart === undefined) {
    return formattedInteger;
  }

  return `${formattedInteger}${rules.decimalSeparator}${fractionalPart}`;
}

// One precision for every displayed percent and fee rate, so a 0.25 never rounds to "0.3".
const RATE_DECIMAL_PLACES = 2;

/**
 * `percent` is already in percent units (0.25 → "0.25"). The "%" sign is left to the caller's
 * translation, since its placement and spacing vary by locale.
 */
export function formatPercent(percent: number, currency: CurrencyCode): string {
  return formatDecimal(percent, RATE_DECIMAL_PLACES, getCurrencyFormat(currency));
}

export interface FeeRateFormatOptions {
  approx?: boolean;
}

export function formatFeeRate(
  rate: number,
  currency: CurrencyCode,
  { approx = false }: FeeRateFormatOptions = {},
): string {
  const shown = Number(rate.toFixed(RATE_DECIMAL_PLACES));
  const decimalPlaces = shown.toString().split('.')[1]?.length ?? 0;
  const unit = shown === 1 ? FEE_RATE_UNIT : FEE_RATE_UNIT_PLURAL;
  const result = `${formatDecimal(shown, decimalPlaces, getCurrencyFormat(currency))} ${unit}`;
  return approx ? `${APPROX_GLYPH} ${result}` : result;
}

// No grouping: a mantissa can round up to "1000.0K" and a separator there reads as noise.
function formatAbbreviated(value: number, precision: number, rules: FormatRules): string {
  const mantissa = (n: number): string => {
    const fixed = n.toFixed(precision);
    return rules.decimalSeparator === '.' ? fixed : fixed.replace('.', rules.decimalSeparator);
  };
  if (value >= 1_000_000) return `${mantissa(value / 1_000_000)}M`;
  if (value >= 1_000) return `${mantissa(value / 1_000)}K`;
  return mantissa(value);
}

export function formatIntegerPart(integerPart: string, separator: string): string {
  return integerPart.replace(THOUSANDS_SEPARATOR_REGEX, `$1${separator}`);
}

/**
 * Add thin space grouping to fractional part (for BTC formatting)
 *
 * Pattern: first 2 digits, then groups of 3 separated by thin space
 * This matches the standard BTC display format: 0.12 345 678
 *
 * @param fractionalPart - String of digits (fractional part only, no decimal separator)
 *
 * @example
 * formatFractionalWithThinSpace("12345678") // "12 345 678"
 * formatFractionalWithThinSpace("12345")    // "12 345"
 * formatFractionalWithThinSpace("123")      // "12 3"
 * formatFractionalWithThinSpace("12")       // "12"
 * formatFractionalWithThinSpace("1")        // "1"
 */
export function formatFractionalWithThinSpace(fractionalPart: string): string {
  if (fractionalPart.length <= 2) {
    return fractionalPart;
  }

  const first2 = fractionalPart.substring(0, 2);
  const rest = fractionalPart.substring(2);

  const grouped = rest.replace(/(.{1,3})/g, `${THIN_SPACE}$1`);

  return first2 + grouped;
}

/**
 * Apply currency symbol to formatted number
 * - Leading symbol: "-$1,234.56"
 * - Trailing symbol: "-1 234,56 ₽"
 */
function applySymbol(formattedNumber: string, rules: FormatRules, signPrefix: string): string {
  if (rules.isSymbolLeading) {
    return `${signPrefix}${rules.symbol}${formattedNumber}`;
  }

  return `${signPrefix}${formattedNumber} ${rules.symbol}`;
}

/**
 * Format crypto amount in display unit
 *
 * For BTC-like assets (BTC, L-BTC, Lightning): uses displayUnit (BTC/Sats/Bits)
 * For non-BTC assets (USDT, etc.): uses asset.precision with fiat-style formatting
 *
 * @param amount - Amount in the asset's smallest unit (sats for BTC-like, per `asset.precision` otherwise)
 * @param displayUnit - Display unit (BTC/Sats/Bits) - used only for BTC-like assets
 * @param currency - Currency code for separator rules
 */
export function formatCrypto(
  amount: number,
  asset: Asset,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  options: CryptoFormatOptions = {},
): string {
  const {
    decimalPlaces,
    removeTrailingZeros = false,
    withTicker = false,
    compactStablecoin = false,
    revealSubCent = false,
    revealFullPrecision = false,
    sign = 'auto',
    approx = false,
  } = options;
  const rules = getCurrencyFormat(currency);

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  let formatted: string;
  let ticker: string;
  let isCompactStablecoin = compactStablecoin && asset.isStablecoin();
  let shouldTrimZeros = removeTrailingZeros;

  if (!asset.isBtcLike()) {
    const value = smallestUnitToValue(absAmount, asset.precision);
    if (isCompactStablecoin && revealFullPrecision && hasDigitsPastCents(value, asset.precision)) {
      isCompactStablecoin = false;
    } else if (isCompactStablecoin && revealSubCent && value > 0 && value < SUB_CENT_THRESHOLD) {
      isCompactStablecoin = false;
      shouldTrimZeros = true;
    }
    const precision =
      decimalPlaces ?? (isCompactStablecoin ? COMPACT_STABLECOIN_DECIMALS : asset.precision);
    formatted = formatDecimal(value, precision, rules);
    ticker = asset.ticker;
  } else {
    const value = convertSatsToUnit(absAmount, displayUnit);
    const precision = getDisplayUnitPrecision(displayUnit);

    switch (displayUnit) {
      case DisplayUnit.Sats:
        formatted = formatIntegerPart(Math.round(value).toString(), rules.thousandsSeparator);
        break;
      case DisplayUnit.BTC:
        formatted = formatBtcDecimal(value, precision, rules);
        break;
      case DisplayUnit.Bits:
        formatted = formatDecimal(value, precision, rules);
        break;
    }
    ticker = getAssetUnitLabel(asset, displayUnit);
  }

  // A stablecoin's compact 2dp precision is a fixed display width (like fiat), not a
  // variable-precision default — stripping its trailing zeros would undo that intent.
  if (shouldTrimZeros && !isCompactStablecoin) {
    formatted = removeTrailingDecimalZeros(formatted, rules.decimalSeparator);
  }

  const signPrefix = resolveSignPrefix(sign, isNegative);
  const signed = `${signPrefix}${formatted}`;
  const result = withTicker ? `${signed} ${ticker}` : signed;

  return approx ? `${APPROX_GLYPH} ${result}` : result;
}

/** A crypto asset (with display unit) or a fiat currency; `options` overrides the defaults. */
export type AmountFormatTarget =
  | {
      kind: 'crypto';
      asset: Asset;
      displayUnit: DisplayUnit;
      currency: CurrencyCode;
      options?: CryptoFormatOptions;
    }
  | { kind: 'fiat'; currency: CurrencyCode; options?: FiatFormatOptions };

/**
 * Format an amount by its denomination `target` (crypto → ticker, fiat → symbol). Crypto
 * defaults to a compact bound style (ticker, 2dp stablecoins, trimmed zeros), overridable
 * via `target.options`. `value` is smallest units for crypto, major units for fiat.
 * The grouped BTC unit keeps all 8 decimals: trimming would cut its last digit group short.
 */
export function formatAmount(value: number, target: AmountFormatTarget): string {
  if (target.kind === 'fiat') {
    return formatFiat(value, target.currency, target.options);
  }
  const isGroupedBtc = target.asset.isBtcLike() && target.displayUnit === DisplayUnit.BTC;
  return formatCrypto(value, target.asset, target.displayUnit, target.currency, {
    withTicker: true,
    compactStablecoin: true,
    revealSubCent: true,
    removeTrailingZeros: !isGroupedBtc,
    ...target.options,
  });
}

function formatBtcDecimal(value: number, decimalPlaces: number, rules: FormatRules): string {
  const fixed = value.toFixed(decimalPlaces);
  const [intPart, fracPart] = fixed.split('.');
  const formattedInt = formatIntegerPart(intPart, rules.thousandsSeparator);

  if (!fracPart || decimalPlaces === 0) {
    return formattedInt;
  }

  const formattedFrac = formatFractionalWithThinSpace(fracPart.padEnd(decimalPlaces, '0'));

  return `${formattedInt}${rules.decimalSeparator}${formattedFrac}`;
}

/**
 * Format satoshis as plain BTC decimal string (no locale formatting)
 * Used for BIP21 URIs, APIs, and other cases requiring raw decimal
 *
 * @example
 * formatSatsAsBtcString(100000)    // "0.001"
 * formatSatsAsBtcString(1)         // "0.00000001" (not "1e-8")
 * formatSatsAsBtcString(150000000) // "1.5"
 */
export function formatSatsAsBtcString(sats: number): string {
  const btcValue = convertSatsToUnit(sats, DisplayUnit.BTC);
  const fixedString = btcValue.toFixed(8);
  const trimmed = fixedString.replace(TRAILING_ZEROS_REGEX, '');
  return trimmed || '0';
}

/**
 * Remove trailing zeros from decimal string
 * Also removes trailing thin spaces (used in BTC formatting)
 *
 * Examples:
 * "123.00" -> "123"
 * "123.450" -> "123.45"
 * "0.12 345 000" -> "0.12 345" (with thin spaces)
 */
function removeTrailingDecimalZeros(value: string, decimalSeparator: string): string {
  // Integer amounts (e.g. "26,000" sats) have no decimal part — nothing to strip
  if (!value.includes(decimalSeparator)) {
    return value;
  }
  const sep = decimalSeparator.replace(REGEX_ESCAPE_PATTERN, '\\$&');
  return value
    .replace(new RegExp(`[${THIN_SPACE}0]+$`), '') // Remove trailing zeros and thin spaces
    .replace(new RegExp(`${sep}$`), ''); // Remove decimal separator if nothing after
}
