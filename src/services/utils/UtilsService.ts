/**
 * For non-React code only — React components should use useUtils() instead,
 * which adds reactivity this singleton does not have.
 */

import {
  formatFiat,
  formatCrypto,
  formatAmount,
  formatPercent,
  formatFeeRate,
  formatSatsAsBtcString,
  formatIntegerPart,
  type FeeRateFormatOptions,
  type FiatFormatOptions,
  type CryptoFormatOptions,
  type AmountFormatTarget,
} from './format/format';
import { formatAmountInput, InputMode, type FormatInputResult } from './format/formatInput';
import {
  formatExpirationDate,
  formatTransactionDate,
  formatTimeOrDate,
  formatCountdown,
  formatDuration,
  formatTimeAgo,
  formatAutoLockDuration,
} from './date';

import { CurrencyCode } from './types';
import { getCurrencyFormat } from './helpers';
import { DisplayUnit } from './units';
import { forceLTRText } from '../../theme/rtl';

import {
  convertSatsToUnit,
  convertUnitToSats,
  getDisplayUnitPrecision,
  convertToSmallestUnit,
  convertFromSmallestUnit,
  smallestUnitToValue,
} from './units/convert';
import { getAssetUnitLabel } from './units/labels';
import {
  cleanAmountString,
  parseAmountToSmallestUnit,
  parseRawToSmallestUnit,
  getInputPrecision,
  parseRawFiat,
  parseFiat,
} from './parse/parse';
import type { Asset } from '../wallet/types';
import { validateClipboardAmount, type ClipboardAmountResult } from './validate/validateClipboard';

class UtilsService {
  // format.fiat/crypto/amount/number/percent/feeRate wrap their result in forceLTRText — every caller gets
  // Android-safe bidi isolation for free, without needing to remember it. The underlying
  // formatFiat/formatCrypto/formatAmount stay unwrapped so their unit tests assert plain output.
  // satsAsBtcString (machine consumption) and input (live cursor math) are deliberately excluded.
  format = {
    fiat: (amount: number, currency: CurrencyCode, options?: FiatFormatOptions): string =>
      forceLTRText(formatFiat(amount, currency, options)),

    crypto: (
      amount: number,
      asset: Asset,
      displayUnit: DisplayUnit,
      currency: CurrencyCode,
      options?: CryptoFormatOptions,
    ): string => forceLTRText(formatCrypto(amount, asset, displayUnit, currency, options)),

    amount: (value: number, target: AmountFormatTarget): string =>
      forceLTRText(formatAmount(value, target)),

    /** Format amount input with live formatting (for numpad input) */
    input: (
      rawInput: string,
      cursorPosition: number,
      inputMode: InputMode,
      inputUnit: DisplayUnit,
      currency: CurrencyCode,
      asset: Asset,
    ): FormatInputResult =>
      formatAmountInput(rawInput, cursorPosition, inputMode, inputUnit, currency, asset),

    /** Format satoshis as plain BTC string (for BIP21, APIs) */
    satsAsBtcString: formatSatsAsBtcString,

    /** Format integer with locale-aware thousands separator (e.g., 54321 → "54,321") */
    number: (value: number, currency: CurrencyCode): string => {
      const rules = getCurrencyFormat(currency);
      return forceLTRText(
        formatIntegerPart(Math.round(value).toString(), rules.thousandsSeparator),
      );
    },

    /** Format a percent at the app's fixed precision, without the "%" (e.g., 0.25 → "0.25") */
    percent: (percent: number, currency: CurrencyCode): string =>
      forceLTRText(formatPercent(percent, currency)),

    /** Format a fee rate with its unit (e.g., 2 → "2 Sats/vB", 1 → "1 Sat/vB") */
    feeRate: (rate: number, currency: CurrencyCode, options?: FeeRateFormatOptions): string =>
      forceLTRText(formatFeeRate(rate, currency, options)),
  };

  units = {
    convertSatsToUnit,
    convertUnitToSats,
    getDisplayUnitPrecision,
    getAssetUnitLabel,
    convertToSmallestUnit,
    convertFromSmallestUnit,
    smallestUnitToValue,
  };

  parse = {
    cleanAmountString,
    toSmallestUnit: parseAmountToSmallestUnit,
    rawToSmallestUnit: parseRawToSmallestUnit,
    getInputPrecision,
    rawFiat: parseRawFiat,
    fiat: parseFiat,
  };

  date = {
    /** Format expiration date timestamp (e.g., "Jan 9, 2025") */
    expirationDate: formatExpirationDate,
    /** Format transaction date (e.g., "Jan 15, 2024, 3:45 PM"; "15. Jan. 2024, 15:45" in German) */
    transaction: formatTransactionDate,
    /** "2:46 PM" today, otherwise the transaction format with its date */
    timeOrDate: formatTimeOrDate,
    /** Format relative time (e.g., "3m ago", "Yesterday") */
    timeAgo: formatTimeAgo,
    /** Format duration as countdown (e.g., "2:05", "0:30") */
    countdown: formatCountdown,
    duration: formatDuration,
    /** Format an auto-lock duration (e.g., "Immediately", "5 minutes") */
    autoLockDuration: formatAutoLockDuration,
  };

  validate = {
    /** Parse clipboard text to smallest unit + formatted display string, or null if invalid/zero */
    clipboardAmount: (
      text: string,
      asset: Asset,
      unit: DisplayUnit,
      currency: CurrencyCode,
    ): ClipboardAmountResult | null => validateClipboardAmount(text, asset, unit, currency),
  };
}

export const utilsService = new UtilsService();
