import { useCallback, useEffect } from 'react';
import {
  Asset,
  CurrencyCode,
  DisplayUnit,
  getSwapType,
  useAmountInput,
  useSpendableBalance,
  useUtils,
  isPegOrder,
} from '../../services';
import type { NumpadKey } from '../../types/numpad';
import { useSendMax } from '../send/useSendMax';
import type { SwapPairChange } from './useSwapAssetSelection';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SwapAmounts';

interface UseSwapAmountsOptions {
  deliverAsset: Asset;
  receiveAsset: Asset;
  pegBtcFeeRate: number;
  /** Deliver amount to restore on mount, in smallest units. Falsy or <= 0 leaves the field empty. */
  initialDeliverAmount?: number;
  onDeliverAmountChange: (amount: number) => void;
  onSendMaxError: (error: unknown) => void;
}

/**
 * The two amount inputs of the swap form: an editable deliver side (numpad + Send Max, both
 * invalidating each other) and a display-only receive side that mirrors the deliver
 * unit/currency and is written externally from price updates.
 */
export function useSwapAmounts({
  deliverAsset,
  receiveAsset,
  pegBtcFeeRate,
  initialDeliverAmount,
  onDeliverAmountChange,
  onSendMaxError,
}: UseSwapAmountsOptions) {
  const swapType = getSwapType(deliverAsset, receiveAsset);
  const { format } = useUtils();

  const deliverAssetSpendable = useSpendableBalance(deliverAsset);

  const {
    displayAmount: deliverDisplayAmount,
    amount: deliverAmount,
    conversionAmount: deliverConversionAmount,
    fiatBounds: deliverFiatBounds,
    selection: deliverSelection,
    inputMode: deliverInputMode,
    selectedUnit: deliverUnit,
    selectedCurrency: deliverCurrency,
    decimalAllowed,
    decimalSeparator,
    isSendAll,
    handleNumpadKey,
    handleClear: handleClearDeliver,
    handleSetMax,
    handleSelectionChange: handleDeliverSelectionChange,
    handleToggleInputMode,
    handleUnitChange,
    setAmount: setDeliverAmount,
  } = useAmountInput({
    asset: deliverAsset,
    onChange: onDeliverAmountChange,
  });

  // setAmount does not notify, so trigger pricing explicitly.
  useEffect(() => {
    if (!initialDeliverAmount || initialDeliverAmount <= 0) return;
    setDeliverAmount(initialDeliverAmount);
    onDeliverAmountChange(initialDeliverAmount);
  }, []);

  const {
    requestSendMax,
    invalidateSendMax,
    isEstimating: isEstimatingSendMax,
  } = useSendMax({
    asset: deliverAsset,
    balance: deliverAssetSpendable,
    // We have no recipient to give it — createPegOrder re-resolves against the real peg address.
    deriveOwnAddress: isPegOrder(swapType),
    // Peg-in broadcasts at the priority tier; peg-out uses the send flow's Liquid default.
    feeRate: deliverAsset.isBTC() ? pegBtcFeeRate : undefined,
  });

  const {
    amount: receiveAmount,
    conversionAmount: receiveConversionAmount,
    setAmount: setReceiveAmount,
  } = useAmountInput({
    asset: receiveAsset,
    displayUnit: deliverUnit,
    currencyCode: deliverCurrency,
  });

  // Not the input's own text: that trims trailing zeros for editing, and a trimmed grouped BTC
  // amount (0.00 001 77) reads as a digit short.
  const receiveDisplayAmount =
    receiveAmount > 0
      ? format.amount(receiveAmount, {
          kind: 'crypto',
          asset: receiveAsset,
          displayUnit: deliverUnit,
          currency: deliverCurrency,
          options: { withTicker: false, compactStablecoin: false },
        })
      : '';

  // Pegs sweep greedily, so the amount that reaches SideSwap is balance − fee; showing the raw
  // balance here would drop by that fee on the review screen.
  const handleSendMax = useCallback(async () => {
    // Only pegs sweep — isSendAll never reaches the provider for other swap types.
    if (!isPegOrder(swapType)) {
      handleSetMax(deliverAssetSpendable);
      return;
    }
    try {
      const result = await requestSendMax();
      if (!result) return; // superseded by manual input or unmount
      logger.log(
        LOG_TAG,
        `Send Max (${swapType}): spendable=${deliverAssetSpendable} -> sweep=${result.amount} ` +
          `(deposit fee ≈ ${deliverAssetSpendable - result.amount})`,
      );
      handleSetMax(result.amount);
    } catch (error) {
      logger.warn(LOG_TAG, 'Send Max fee estimate failed', error);
      onSendMaxError(error);
    }
  }, [swapType, requestSendMax, handleSetMax, deliverAssetSpendable, onSendMaxError]);

  // Manual input supersedes an in-flight Send Max estimate: no late overwrite, no re-armed sweep.
  const handleDeliverNumpadKey = useCallback(
    (key: NumpadKey) => {
      invalidateSendMax();
      handleNumpadKey(key);
    },
    [invalidateSendMax, handleNumpadKey],
  );

  const handleDeliverClear = useCallback(() => {
    invalidateSendMax();
    handleClearDeliver();
  }, [invalidateSendMax, handleClearDeliver]);

  // Both of these change how the field is read, while a Send Max estimate in flight will write
  // its result formatted for the unit and input mode it was requested under. Superseding it
  // keeps a late answer from landing under the new interpretation.
  const handleDeliverToggleInputMode = useCallback(() => {
    invalidateSendMax();
    handleToggleInputMode();
  }, [invalidateSendMax, handleToggleInputMode]);

  const handleDeliverUnitChange = useCallback(
    (unit: DisplayUnit, currencyCode: CurrencyCode) => {
      invalidateSendMax();
      handleUnitChange(unit, currencyCode);
    },
    [invalidateSendMax, handleUnitChange],
  );

  // A receive-only change deliberately keeps the deliver input and any in-flight Send Max
  // estimate alive; a deliver change resets both.
  const resetForPairChange = useCallback(
    ({ deliverChanged }: SwapPairChange) => {
      if (deliverChanged) {
        handleDeliverClear();
      }
      setReceiveAmount(0);
    },
    [handleDeliverClear, setReceiveAmount],
  );

  return {
    deliverDisplayAmount,
    deliverAmount,
    deliverConversionAmount,
    deliverFiatBounds,
    deliverSelection,
    deliverInputMode,
    deliverUnit,
    deliverCurrency,
    decimalAllowed,
    decimalSeparator,
    isSendAll,
    handleDeliverNumpadKey,
    handleDeliverClear,
    handleDeliverSelectionChange,
    handleDeliverToggleInputMode,
    handleDeliverUnitChange,
    receiveDisplayAmount,
    receiveAmount,
    receiveConversionAmount,
    setReceiveAmount,
    handleSendMax,
    isEstimatingSendMax,
    deliverAssetSpendable,
    resetForPairChange,
  };
}
