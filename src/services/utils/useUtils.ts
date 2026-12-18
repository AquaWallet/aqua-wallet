/**
 * Reactive counterpart to utilsService: wires the active currency (useExchangeRate) and
 * displayUnit (useWalletSettings) in as overridable-per-call defaults for most format/parse/units
 * functions below.
 *
 * - Exceptions: `format.amount` takes a fully-specified `AmountFormatTarget` instead, and
 *   `parse.rawFiat` has no currency param.
 * - The returned namespaces are memoized so they stay referentially stable — some callers
 *   (e.g. useAmountInput) depend on `format`/`units` in their own dependency arrays.
 */

import { useCallback, useMemo } from 'react';
import { useExchangeRate } from '../price/hooks/useExchangeRate';
import { useApp } from '../useApp';
import { useWalletSettings } from '../settings/hooks/useWalletSettings';
import { utilsService } from './UtilsService';
import {
  InputMode,
  type FeeRateFormatOptions,
  type FiatFormatOptions,
  type CryptoFormatOptions,
  type AmountFormatTarget,
  type FormatInputResult,
} from './format';
import type { CurrencyCode } from './types';
import { DisplayUnit } from './units';
import type { Asset } from '../wallet/types';
import type { ClipboardAmountResult } from './validate/validateClipboard';

export function useUtils() {
  const { currency } = useExchangeRate();
  const { currentWallet } = useApp();
  // Use Utils is a hook that could be used in Onboarding (Might not have a wallet yet)
  const walletId = currentWallet?.id ?? '';

  const { displayUnit } = useWalletSettings(walletId);

  const formatFiat = useCallback(
    (amount: number, overrideCurrency?: CurrencyCode, options?: FiatFormatOptions): string =>
      utilsService.format.fiat(amount, overrideCurrency ?? currency, options),
    [currency],
  );

  const formatCrypto = useCallback(
    (
      amount: number,
      asset: Asset,
      overrideUnit?: DisplayUnit,
      options?: CryptoFormatOptions,
      overrideCurrency?: CurrencyCode,
    ): string =>
      utilsService.format.crypto(
        amount,
        asset,
        overrideUnit ?? displayUnit,
        overrideCurrency ?? currency,
        options,
      ),
    [displayUnit, currency],
  );

  const formatAmount = useCallback(
    (value: number, target: AmountFormatTarget): string =>
      utilsService.format.amount(value, target),
    [],
  );

  const formatInput = useCallback(
    (
      rawInput: string,
      cursorPosition: number,
      inputMode: InputMode,
      asset: Asset,
      overrideUnit?: DisplayUnit,
      overrideCurrency?: CurrencyCode,
    ): FormatInputResult =>
      utilsService.format.input(
        rawInput,
        cursorPosition,
        inputMode,
        overrideUnit ?? displayUnit,
        overrideCurrency ?? currency,
        asset,
      ),
    [displayUnit, currency],
  );

  const convertSatsToUnit = useCallback(
    (sats: number, overrideUnit?: DisplayUnit): number =>
      utilsService.units.convertSatsToUnit(sats, overrideUnit ?? displayUnit),
    [displayUnit],
  );

  const convertUnitToSats = useCallback(
    (amount: number, overrideUnit?: DisplayUnit): number =>
      utilsService.units.convertUnitToSats(amount, overrideUnit ?? displayUnit),
    [displayUnit],
  );

  const getAssetUnitLabel = useCallback(
    (asset: Asset, overrideUnit?: DisplayUnit): string =>
      utilsService.units.getAssetUnitLabel(asset, overrideUnit ?? displayUnit),
    [displayUnit],
  );

  /**
   * Convert human-readable value to smallest unit for any asset
   * For BTC-like: uses displayUnit (BTC/Sats/Bits) or overrideUnit
   * For others: uses asset.precision (unit ignored)
   */
  const convertToSmallestUnit = useCallback(
    (value: number, asset: Asset, overrideUnit?: DisplayUnit): number => {
      return utilsService.units.convertToSmallestUnit(value, asset, overrideUnit ?? displayUnit);
    },
    [displayUnit],
  );

  /**
   * Convert smallest unit to human-readable value for any asset
   * For BTC-like: uses displayUnit (BTC/Sats/Bits) or overrideUnit
   * For others: uses asset.precision (unit ignored)
   */
  const convertFromSmallestUnit = useCallback(
    (smallestUnit: number, asset: Asset, overrideUnit?: DisplayUnit): number => {
      return utilsService.units.convertFromSmallestUnit(
        smallestUnit,
        asset,
        overrideUnit ?? displayUnit,
      );
    },
    [displayUnit],
  );

  const cleanAmountString = useCallback(
    (amount: string, overrideCurrency?: CurrencyCode): string => {
      return utilsService.parse.cleanAmountString(amount, overrideCurrency ?? currency);
    },
    [currency],
  );

  const parseToSmallestUnit = useCallback(
    (
      amount: string,
      asset: Asset,
      overrideUnit?: DisplayUnit,
      overrideCurrency?: CurrencyCode,
    ): number => {
      return utilsService.parse.toSmallestUnit(
        amount,
        asset,
        overrideUnit ?? displayUnit,
        overrideCurrency ?? currency,
      );
    },
    [displayUnit, currency],
  );

  const parseRawToSmallest = useCallback(
    (rawAmount: string, asset: Asset, overrideUnit?: DisplayUnit): number => {
      return utilsService.parse.rawToSmallestUnit(rawAmount, asset, overrideUnit ?? displayUnit);
    },
    [displayUnit],
  );

  const getInputPrecision = useCallback(
    (asset: Asset, overrideUnit?: DisplayUnit): number => {
      return utilsService.parse.getInputPrecision(asset, overrideUnit ?? displayUnit);
    },
    [displayUnit],
  );

  const parseRawFiat = useCallback((rawAmount: string): number => {
    return utilsService.parse.rawFiat(rawAmount);
  }, []);

  const parseFiat = useCallback(
    (amount: string, overrideCurrency?: CurrencyCode): number => {
      return utilsService.parse.fiat(amount, overrideCurrency ?? currency);
    },
    [currency],
  );

  const formatNumber = useCallback(
    (value: number): string => utilsService.format.number(value, currency),
    [currency],
  );

  const formatPercent = useCallback(
    (percent: number): string => utilsService.format.percent(percent, currency),
    [currency],
  );

  const formatFeeRate = useCallback(
    (rate: number, options?: FeeRateFormatOptions): string =>
      utilsService.format.feeRate(rate, currency, options),
    [currency],
  );

  const format = useMemo(
    () => ({
      fiat: formatFiat,
      crypto: formatCrypto,
      amount: formatAmount,
      input: formatInput,
      number: formatNumber,
      percent: formatPercent,
      feeRate: formatFeeRate,
    }),
    [
      formatFiat,
      formatCrypto,
      formatAmount,
      formatInput,
      formatNumber,
      formatPercent,
      formatFeeRate,
    ],
  );

  const units = useMemo(
    () => ({
      convertSatsToUnit,
      convertUnitToSats,
      getAssetUnitLabel,
      getUnitPrecision: (asset: Asset, unit?: DisplayUnit) =>
        asset.isBtcLike()
          ? utilsService.units.getDisplayUnitPrecision(unit ?? displayUnit)
          : asset.precision,
      convertToSmallestUnit,
      convertFromSmallestUnit,
    }),
    [
      convertSatsToUnit,
      convertUnitToSats,
      getAssetUnitLabel,
      displayUnit,
      convertToSmallestUnit,
      convertFromSmallestUnit,
    ],
  );

  const parse = useMemo(
    () => ({
      cleanAmountString,
      /** Parse locale-specific input to smallest unit (for paste, text input) */
      toSmallestUnit: parseToSmallestUnit,
      /** Parse raw input (with ".") to smallest unit (for numpad, internal use) */
      rawToSmallestUnit: parseRawToSmallest,
      getInputPrecision,
      rawFiat: parseRawFiat,
      fiat: parseFiat,
    }),
    [
      cleanAmountString,
      parseToSmallestUnit,
      parseRawToSmallest,
      getInputPrecision,
      parseRawFiat,
      parseFiat,
    ],
  );

  const date = useMemo(
    () => ({
      expirationDate: utilsService.date.expirationDate,
      transaction: utilsService.date.transaction,
      timeOrDate: utilsService.date.timeOrDate,
      timeAgo: utilsService.date.timeAgo,
      countdown: utilsService.date.countdown,
      duration: utilsService.date.duration,
      autoLockDuration: utilsService.date.autoLockDuration,
    }),
    [],
  );

  const validateClipboardAmount = useCallback(
    (
      text: string,
      asset: Asset,
      overrideUnit?: DisplayUnit,
      overrideCurrency?: CurrencyCode,
    ): ClipboardAmountResult | null =>
      utilsService.validate.clipboardAmount(
        text,
        asset,
        overrideUnit ?? displayUnit,
        overrideCurrency ?? currency,
      ),
    [displayUnit, currency],
  );

  const validate = useMemo(
    () => ({
      /** Parse clipboard text to smallest unit + display string, or null if invalid/zero */
      clipboardAmount: validateClipboardAmount,
    }),
    [validateClipboardAmount],
  );

  return {
    format,
    units,
    parse,
    date,
    validate,
    displayUnit,
    currency,
  };
}
