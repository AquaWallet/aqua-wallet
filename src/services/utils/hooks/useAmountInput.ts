/**
 * Numpad-driven amount entry. Used by SendAssetAmountPage, ReceiveAmountScreen, SwapTab.
 *
 * - `amount` is always returned in satoshis regardless of `inputMode` — toggling
 *   crypto/fiat re-renders the display, it never changes the unit callers receive.
 * - `isSendAll` is a cross-cutting flag: only `handleSetMax` sets it; `handleNumpadKey`,
 *   `handleClear`, `handleUnitChange`, and external `setAmount` all clear it, since
 *   downstream send/swap flows read it as the signal for a greedy full-balance send.
 *   `handleToggleInputMode` is deliberately not in that list — switching crypto↔fiat
 *   re-derives the same "all funds" value rather than counting as a new edit, so it
 *   leaves `isSendAll` untouched.
 */

import { useState, useCallback, useMemo, useEffect } from 'react';
import type { AmountInputSelection, NumpadKey } from '../../../types/numpad';
import type { Asset } from '../../wallet/types';
import { useUtils } from '../useUtils';
import { useExchangeRate } from '../../price/hooks/useExchangeRate';
import { DisplayUnit } from '../units';
import { CurrencyCode } from '../types';
import { InputMode, mapFormattedToRawCursor } from '../format';
import { getCurrencyFormat } from '../helpers';
import type { FiatBounds } from '../../validation/useAmountValidation';

export interface AmountInputOptions {
  asset: Asset;
  /**
   * Asset the conversion line is formatted with when it differs from the funding asset
   * (a Lightning send funds from L-BTC but shows "BTC"). Defaults to `asset`.
   */
  displayAsset?: Asset;
  onChange?: (amount: number, rawAmount: string) => void;
  /**
   * Override display unit (controlled). When provided, the hook uses this
   * value instead of internal state — useful for display-only inputs that
   * should mirror another input's unit selection (e.g. receive side in swap).
   */
  displayUnit?: DisplayUnit;
  /**
   * Override currency code (controlled). When provided, mirrors the given
   * currency instead of using internal state.
   */
  currencyCode?: CurrencyCode;
}

export interface AmountInputResult {
  // Display state
  displayAmount: string;
  /** Raw amount with "." as decimal (for internal use) */
  rawAmount: string;
  selection: AmountInputSelection;

  /** Amount in smallest unit (satoshis) */
  amount: number;
  decimalAllowed: boolean;
  isSendAll: boolean;

  // Unit/currency state
  selectedUnit: DisplayUnit;
  selectedCurrency: CurrencyCode;
  decimalSeparator: string;
  inputMode: InputMode;

  /**
   * `amount` in the opposite denomination, for `AmountInput.conversionAmount`:
   * string = text, null = per-currency rate still loading, undefined = nothing to
   * show (no exchange rate, or `asset` has no fiat rate).
   */
  conversionAmount: string | null | undefined;

  /**
   * Pass to `useAmountValidation.fiatBounds` so bounds read in the denomination being typed:
   * set while typing in fiat with the rate loaded, `undefined` otherwise.
   */
  fiatBounds: FiatBounds | undefined;

  // Handlers
  handleNumpadKey: (key: NumpadKey) => void;
  handleClear: () => void;
  handleSetMax: (maxAmount: number) => void;
  handleSelectionChange: (selection: AmountInputSelection) => void;
  handleToggleInputMode: () => void;
  handleUnitChange: (unit: DisplayUnit, currency: CurrencyCode) => void;

  // External setter
  setAmount: (smallestUnit: number) => void;
}

export function useAmountInput(options: AmountInputOptions): AmountInputResult {
  const { asset, onChange } = options;

  const { format, units, parse, displayUnit: globalUnit, currency: globalCurrency } = useUtils();

  const [rawAmount, setRawAmount] = useState('');
  const [displayAmount, setDisplayAmount] = useState('');
  const [selection, setSelection] = useState<AmountInputSelection>({
    start: 0,
    end: 0,
  });
  const [requestedInputMode, setRequestedInputMode] = useState<InputMode>(InputMode.Crypto);
  const [internalUnit, setInputUnit] = useState<DisplayUnit>(options.displayUnit ?? globalUnit);
  const [internalCurrency, setSelectedCurrency] = useState<CurrencyCode>(
    options.currencyCode ?? globalCurrency,
  );
  const [isSendAll, setIsSendAll] = useState(false);

  // When overrides are provided (controlled), use them directly; otherwise use internal state.
  const selectedUnit = options.displayUnit ?? internalUnit;
  const selectedCurrency = options.currencyCode ?? internalCurrency;

  // Per-currency rate bound to the locally-selected currency. Decoupled from
  // the global polling-driven rate so chip-level overrides always display the
  // correct number for their symbol. `useExchangeRate` handles fetching, seeding,
  // and cleanup.
  const {
    rate: localRate,
    satoshiToFiat: localSatoshiToFiat,
    fiatToSatoshi: localFiatToSatoshi,
  } = useExchangeRate(selectedCurrency);

  const supportsFiat = asset.hasFiatRate();

  const inputMode = supportsFiat ? requestedInputMode : InputMode.Crypto;

  useEffect(() => {
    if (!supportsFiat) setRequestedInputMode(InputMode.Crypto);
  }, [supportsFiat]);

  const currencyRules = useMemo(() => getCurrencyFormat(selectedCurrency), [selectedCurrency]);

  const inputPrecision = useMemo(
    () => parse.getInputPrecision(asset, selectedUnit),
    [parse, asset, selectedUnit],
  );

  // Fiat always allows 2 decimals, crypto depends on unit
  const decimalAllowed = inputMode === InputMode.Fiat ? true : inputPrecision > 0;

  // Until the selected currency's rate loads, fiat digits have no value, so input is refused.
  // A currency change clears the field, so nothing typed is left behind.
  const isFiatRatePending = inputMode === InputMode.Fiat && localRate === null;

  const rawToSats = useCallback(
    (raw: string): number => {
      if (!raw || raw === '0' || raw === '0.' || isFiatRatePending) return 0;

      if (inputMode === InputMode.Fiat) {
        const fiatValue = parse.rawFiat(raw);
        if (fiatValue === 0) return 0;
        return localFiatToSatoshi(fiatValue);
      }

      return parse.rawToSmallestUnit(raw, asset, selectedUnit);
    },
    [isFiatRatePending, inputMode, parse, asset, selectedUnit, localFiatToSatoshi],
  );

  const amount = useMemo(() => rawToSats(rawAmount), [rawToSats, rawAmount]);

  // The global rate only decides whether a conversion line exists; the number comes from the
  // per-currency rate above.
  const { rate: globalRate } = useExchangeRate();
  const displayAsset = options.displayAsset ?? asset;

  const conversionAmount = ((): string | null | undefined => {
    if (!globalRate || !asset.isBtcLike()) return undefined;

    const isFiat = inputMode === InputMode.Fiat;
    if (amount <= 0) {
      return isFiat
        ? format.crypto(0, displayAsset, selectedUnit, { withTicker: true }, selectedCurrency)
        : format.fiat(0, selectedCurrency);
    }

    if (!localRate) return null;
    return isFiat
      ? format.crypto(amount, displayAsset, selectedUnit, { withTicker: true }, selectedCurrency)
      : format.fiat(localSatoshiToFiat(amount), selectedCurrency);
  })();

  const fiatBounds = useMemo<FiatBounds | undefined>(
    () =>
      inputMode === InputMode.Fiat && localRate !== null
        ? { currency: selectedCurrency, satoshiToFiat: localSatoshiToFiat }
        : undefined,
    [inputMode, localRate, selectedCurrency, localSatoshiToFiat],
  );

  const handleNumpadKey = useCallback(
    (key: NumpadKey) => {
      if (isFiatRatePending) return;

      const rawStart = mapFormattedToRawCursor(
        selection.start,
        displayAmount,
        rawAmount,
        currencyRules.thousandsSeparator,
        currencyRules.decimalSeparator,
      );
      const rawEnd = mapFormattedToRawCursor(
        selection.end,
        displayAmount,
        rawAmount,
        currencyRules.thousandsSeparator,
        currencyRules.decimalSeparator,
      );

      const before = rawAmount.slice(0, rawStart);
      const after = rawAmount.slice(rawEnd);
      let newRawAmount = rawAmount;
      let newCursorPos = rawStart;

      if (key.type === 'backspace') {
        if (rawStart !== rawEnd) {
          newRawAmount = before + after;
          newCursorPos = rawStart;
        } else if (rawStart > 0) {
          newRawAmount = rawAmount.slice(0, rawStart - 1) + after;
          newCursorPos = rawStart - 1;
        }
      } else if (key.type === 'decimal') {
        if (!rawAmount.includes('.') && decimalAllowed) {
          newRawAmount = before + '.' + after;
          newCursorPos = rawStart + 1;
        }
      } else {
        newRawAmount = before + key.value + after;
        newCursorPos = rawStart + 1;
      }

      const result = format.input(
        newRawAmount,
        newCursorPos,
        inputMode,
        asset,
        selectedUnit,
        selectedCurrency,
      );
      setRawAmount(result.rawValue);
      setDisplayAmount(result.formatted);
      setSelection({
        start: result.cursorPosition,
        end: result.cursorPosition,
      });
      setIsSendAll(false);

      onChange?.(rawToSats(result.rawValue), result.rawValue);
    },
    [
      isFiatRatePending,
      rawAmount,
      displayAmount,
      selection,
      currencyRules,
      decimalAllowed,
      format,
      inputMode,
      asset,
      selectedUnit,
      selectedCurrency,
      rawToSats,
      onChange,
    ],
  );

  const handleClear = useCallback(() => {
    setRawAmount('');
    setDisplayAmount('');
    setSelection({ start: 0, end: 0 });
    setIsSendAll(false);
    onChange?.(0, '');
  }, [onChange]);

  const handleSetMax = useCallback(
    (maxAmount: number) => {
      if (isFiatRatePending) return;

      const maxRaw =
        inputMode === InputMode.Fiat
          ? String(localSatoshiToFiat(maxAmount))
          : String(units.convertFromSmallestUnit(maxAmount, asset, selectedUnit));

      const result = format.input(
        maxRaw,
        maxRaw.length,
        inputMode,
        asset,
        selectedUnit,
        selectedCurrency,
      );

      setRawAmount(result.rawValue);
      setDisplayAmount(result.formatted);
      setSelection({
        start: result.formatted.length,
        end: result.formatted.length,
      });
      setIsSendAll(true);

      onChange?.(maxAmount, result.rawValue);
    },
    [
      isFiatRatePending,
      units,
      asset,
      selectedUnit,
      format,
      inputMode,
      selectedCurrency,
      localSatoshiToFiat,
      onChange,
    ],
  );

  const handleSelectionChange = useCallback((newSelection: AmountInputSelection) => {
    setSelection(newSelection);
  }, []);

  const handleToggleInputMode = useCallback(() => {
    if (!supportsFiat) return;

    // The way back to crypto when the rate never loads; the field is empty then.
    if (isFiatRatePending) {
      setRequestedInputMode(InputMode.Crypto);
      return;
    }
    if (localRate === null) return;

    const newMode = inputMode === InputMode.Crypto ? InputMode.Fiat : InputMode.Crypto;

    if (rawAmount && rawAmount !== '0' && rawAmount !== '0.') {
      let newRaw: string;

      if (newMode === InputMode.Fiat) {
        const sats = parse.rawToSmallestUnit(rawAmount, asset, selectedUnit);
        const fiatValue = localSatoshiToFiat(sats);
        newRaw = String(fiatValue);
      } else {
        const fiatValue = parse.rawFiat(rawAmount);
        if (fiatValue === 0) {
          setRequestedInputMode(newMode);
          return;
        }
        const amount = localFiatToSatoshi(fiatValue);
        const cryptoValue = units.convertFromSmallestUnit(amount, asset, selectedUnit);
        newRaw = String(cryptoValue);
      }

      const result = format.input(
        newRaw,
        newRaw.length,
        newMode,
        asset,
        selectedUnit,
        selectedCurrency,
      );

      setRawAmount(result.rawValue);
      setDisplayAmount(result.formatted);
      setSelection({
        start: result.cursorPosition,
        end: result.cursorPosition,
      });
    }

    setRequestedInputMode(newMode);
  }, [
    isFiatRatePending,
    inputMode,
    rawAmount,
    supportsFiat,
    localRate,
    asset,
    selectedUnit,
    selectedCurrency,
    units,
    parse,
    format,
    localSatoshiToFiat,
    localFiatToSatoshi,
  ]);

  // Unit/currency change handler (clears amount)
  const handleUnitChange = useCallback(
    (unit: DisplayUnit, currencyCode: CurrencyCode) => {
      setInputUnit(unit);
      setSelectedCurrency(currencyCode);
      setRawAmount('');
      setDisplayAmount('');
      setSelection({ start: 0, end: 0 });
      setIsSendAll(false);
      onChange?.(0, '');
    },
    [onChange],
  );

  // External setter: set amount from smallest unit (for calculated/external values).
  // An exact external amount is not a sweep — always clear the send-all flag so a
  // pasted value never broadcasts as a greedy full-balance send.
  const setAmount = useCallback(
    (sats: number) => {
      setIsSendAll(false);
      if (sats === 0) {
        setRawAmount('');
        setDisplayAmount('');
        setSelection({ start: 0, end: 0 });
        return;
      }
      const numericValue = units.convertFromSmallestUnit(sats, asset, selectedUnit);
      const precision = units.getUnitPrecision(asset, selectedUnit);
      // toFixed prevents scientific notation (e.g. 9.9e-7).
      // Only strip trailing decimal zeros when there are decimal places; integer
      // strings (Sats mode, precision=0) must never be truncated ("9990" ≠ "999").
      // Two-step regex: strip fractional trailing zeros, then remove a dangling dot.
      const fixed = numericValue.toFixed(precision);
      const raw = precision > 0 ? fixed.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : fixed;

      const result = format.input(
        raw,
        raw.length,
        inputMode,
        asset,
        selectedUnit,
        selectedCurrency,
      );
      setRawAmount(result.rawValue);
      setDisplayAmount(result.formatted);
      setSelection({
        start: result.formatted.length,
        end: result.formatted.length,
      });
    },
    [units, asset, selectedUnit, format, inputMode, selectedCurrency],
  );

  return {
    // Display state
    displayAmount,
    rawAmount,
    selection,

    // Derived values
    amount,
    conversionAmount,
    fiatBounds,
    decimalAllowed,
    isSendAll,

    // Unit/currency state
    selectedUnit,
    selectedCurrency,
    decimalSeparator: currencyRules.decimalSeparator,
    inputMode,

    // Handlers
    handleNumpadKey,
    handleClear,
    handleSetMax,
    handleSelectionChange,
    handleToggleInputMode,
    handleUnitChange,

    // External setter
    setAmount,
  };
}
