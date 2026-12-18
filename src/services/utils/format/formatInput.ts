import { logger } from '../../../utils/logger';
import { getCurrencyFormat } from '../helpers';
import { CurrencyCode } from '../types';
import { DisplayUnit } from '../units';
import { getDisplayUnitPrecision } from '../units/convert';
import type { Asset } from '../../wallet/types';
import { formatIntegerPart, formatFractionalWithThinSpace } from './format';
import { THIN_SPACE } from './constants';

const LOG_TAG = 'formatInput';

export enum InputMode {
  Crypto = 'crypto',
  Fiat = 'fiat',
}

export interface FormatInputResult {
  formatted: string;
  rawValue: string;
  cursorPosition: number;
}

export function formatAmountInput(
  rawInput: string,
  cursorPosition: number,
  inputMode: InputMode,
  inputUnit: DisplayUnit,
  currency: CurrencyCode,
  asset: Asset,
): FormatInputResult {
  logger.debug(LOG_TAG, 'Input', {
    rawInput,
    cursorPosition,
    inputMode,
    inputUnit,
    currency: currency.toString(),
  });

  let result: FormatInputResult;

  if (inputMode === InputMode.Crypto) {
    result = formatCryptoInput(rawInput, cursorPosition, inputUnit, currency, asset);
  } else {
    result = formatFiatInput(rawInput, cursorPosition, currency);
  }

  logger.debug(LOG_TAG, 'Result', {
    formatted: result.formatted,
    rawValue: result.rawValue,
    cursorPosition: result.cursorPosition,
  });

  return result;
}

function formatCryptoInput(
  rawInput: string,
  cursorPosition: number,
  inputUnit: DisplayUnit,
  currency: CurrencyCode,
  asset: Asset,
): FormatInputResult {
  const rules = getCurrencyFormat(currency);

  let precision: number;
  if (asset.isBtcLike()) {
    precision = getDisplayUnitPrecision(inputUnit);
  } else {
    precision = asset.precision;
  }

  let rawValue = normalizeRawInput(rawInput, precision);

  // Adjust cursor if normalizeRawInput prepended "0" to a leading "."
  if (rawInput.startsWith('.') && rawValue.startsWith('0.')) {
    cursorPosition += 1;
  }

  rawValue = limitDecimalPlaces(rawValue, precision);

  const [integerPart, fractionalPart] = rawValue.split('.');

  const formattedInteger = formatIntegerPart(integerPart || '0', rules.thousandsSeparator);

  let formattedFractional = '';
  if (fractionalPart !== undefined) {
    if (asset.isBtcLike() && inputUnit === DisplayUnit.BTC) {
      formattedFractional = formatFractionalWithThinSpace(fractionalPart);
    } else {
      formattedFractional = fractionalPart;
    }
  }

  let formatted: string;
  if (fractionalPart !== undefined) {
    formatted = `${formattedInteger}${rules.decimalSeparator}${formattedFractional}`;
  } else {
    formatted = formattedInteger;
  }

  const newCursorPosition = calculateCursorPosition(
    cursorPosition,
    rawValue,
    formatted,
    rules.thousandsSeparator,
    rules.decimalSeparator,
    inputUnit === DisplayUnit.BTC && asset.isBtcLike(),
  );

  return {
    formatted,
    rawValue,
    cursorPosition: newCursorPosition,
  };
}

function formatFiatInput(
  rawInput: string,
  cursorPosition: number,
  currency: CurrencyCode,
): FormatInputResult {
  const rules = getCurrencyFormat(currency);
  const precision = 2; // Fiat always has 2 decimal places

  let rawValue = normalizeRawInput(rawInput, precision);

  // Adjust cursor if normalizeRawInput prepended "0" to a leading "."
  if (rawInput.startsWith('.') && rawValue.startsWith('0.')) {
    cursorPosition += 1;
  }

  rawValue = limitDecimalPlaces(rawValue, precision);

  const [integerPart, fractionalPart] = rawValue.split('.');

  const formattedInteger = formatIntegerPart(integerPart || '0', rules.thousandsSeparator);

  let formatted: string;
  if (fractionalPart !== undefined) {
    formatted = `${formattedInteger}${rules.decimalSeparator}${fractionalPart}`;
  } else {
    formatted = formattedInteger;
  }

  const newCursorPosition = calculateCursorPosition(
    cursorPosition,
    rawValue,
    formatted,
    rules.thousandsSeparator,
    rules.decimalSeparator,
    false, // No thin space grouping for fiat
  );

  return {
    formatted,
    rawValue,
    cursorPosition: newCursorPosition,
  };
}

/**
 * Normalize raw input string from numpad
 * - Ensure only one decimal point
 * - Remove leading zeros (but keep "0.x" format)
 * - Handle precision = 0 (no decimals allowed)
 *
 * Note: Since input comes from numpad, it only contains digits and "."
 */
function normalizeRawInput(input: string, precision: number): string {
  if (!input) return '';

  let cleaned = input;

  const decimalIndex = cleaned.indexOf('.');
  if (decimalIndex !== -1) {
    const beforeDecimal = cleaned.substring(0, decimalIndex);
    const afterDecimal = cleaned.substring(decimalIndex + 1).replace(/\./g, '');
    cleaned = beforeDecimal + '.' + afterDecimal;
  }

  if (precision === 0 && cleaned.includes('.')) {
    cleaned = cleaned.split('.')[0];
  }

  if (cleaned.includes('.')) {
    const [intPart, fracPart] = cleaned.split('.');
    const normalizedInt = intPart.replace(/^0+/, '') || '0';
    cleaned = normalizedInt + '.' + fracPart;
  } else {
    const normalizedInt = cleaned.replace(/^0+/, '');
    cleaned = normalizedInt || '0';
  }

  return cleaned;
}

function limitDecimalPlaces(value: string, precision: number): string {
  if (!value.includes('.')) return value;
  if (precision === 0) return value.split('.')[0];

  const [intPart, fracPart] = value.split('.');
  const limitedFrac = fracPart.substring(0, precision);
  return `${intPart}.${limitedFrac}`;
}

/**
 * Calculate cursor position after formatting (raw → formatted)
 *
 * Maps cursor position from raw value to formatted value by counting
 * how many separator characters were added before the cursor position.
 */
function calculateCursorPosition(
  rawCursor: number,
  rawValue: string,
  formattedValue: string,
  thousandsSeparator: string,
  decimalSeparator: string,
  _hasThinSpaceGrouping: boolean,
): number {
  let formattedPos = 0;
  let rawPos = 0;

  while (rawPos < rawCursor && formattedPos < formattedValue.length) {
    const formattedChar = formattedValue[formattedPos];

    if (formattedChar === thousandsSeparator || formattedChar === THIN_SPACE) {
      formattedPos++;
      continue;
    }

    // Handle decimal separator mapping (raw "." -> formatted decimalSeparator)
    if (formattedChar === decimalSeparator && rawValue[rawPos] === '.') {
      rawPos++;
      formattedPos++;
      continue;
    }

    rawPos++;
    formattedPos++;
  }

  // Add any remaining separators right after cursor position
  while (
    formattedPos < formattedValue.length &&
    (formattedValue[formattedPos] === thousandsSeparator ||
      formattedValue[formattedPos] === THIN_SPACE)
  ) {
    formattedPos++;
  }

  return formattedPos;
}

/** Reverse of calculateCursorPosition — maps a cursor position in the formatted string back to raw. */
export function mapFormattedToRawCursor(
  formattedCursor: number,
  formattedValue: string,
  rawValue: string,
  thousandsSeparator: string,
  decimalSeparator: string,
): number {
  let formattedPos = 0;
  let rawPos = 0;

  while (formattedPos < formattedCursor && formattedPos < formattedValue.length) {
    const formattedChar = formattedValue[formattedPos];

    // Skip separator characters - they don't exist in raw string
    if (formattedChar === thousandsSeparator || formattedChar === THIN_SPACE) {
      formattedPos++;
      continue;
    }

    // Handle decimal separator mapping (formatted decimalSeparator -> raw ".")
    if (formattedChar === decimalSeparator) {
      formattedPos++;
      rawPos++;
      continue;
    }

    formattedPos++;
    rawPos++;
  }

  return Math.min(rawPos, rawValue.length);
}
