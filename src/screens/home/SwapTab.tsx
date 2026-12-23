/**
 * Combines three swap flows behind one UI, distinguished via getSwapType:
 * - SideSwap atomic swaps via market API preview quotes
 * - BTC<->L-BTC peg operations, priced locally via computeSwapReceiveAmount
 * - BTC<->L-USDt via SideShift, estimated at its pair rate
 */

import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, Pressable, ScrollView } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Routes, type RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useAppNavigation } from '../../navigation';
import { useDebouncedTimer, useRetryableLoad } from '../../hooks';
import {
  useBalance,
  Asset,
  AssetId,
  RemoteFlagKeys,
  useFeatureFlags,
  ServiceType,
  isBtcLusdtShiftPair,
  useExchangeRate,
  useUtils,
  useSwap,
  useAmountValidation,
  DisplayUnit,
  CurrencyCode,
  useTranslation,
  useErrorMessage,
  useFeeEstimate,
  getPegBitcoinFeeRate,
  isPegOrder,
  SwapType,
  buildSwapFeeBreakdown,
  useSideSwapMarketQuote,
  USE_INSTANT_ATOMIC_SWAPS,
} from '../../services';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaText } from '../../components/Text/AquaText';
import { AquaModalSheet } from '../../components/Modal/AquaModalSheet';
import { AquaStatusToast } from '../../components/StatusToast/AquaStatusToast';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AmountInput, AquaNumpad, SendMaxButton, UnitCurrencyChip } from '../../components/send';
import { useAquaToast } from '../../components';
import { useNavBarContentInset } from '../../components/BottomNavBar/BottomNavBar';
import { useSwapAssetSelection } from './useSwapAssetSelection';
import { useSwapPriceSubscription } from './useSwapPriceSubscription';
import { useSwapConnectionToast } from './useSwapConnectionToast';
import { useSwapAmounts } from './useSwapAmounts';

import { logger } from '../../utils/logger';

const LOG_TAG = 'SwapTab';

const RECONNECTED_TOAST_MS = 3000;
const MARKET_PREVIEW_RETRY_MS = 5000;

/** Whether a market preview/quote is for the currently selected deliver/receive pair. */
function marketQuoteMatchesPair<T extends { sendAsset: Asset; receiveAsset: Asset }>(
  quote: T | null,
  deliverAsset: Asset,
  receiveAsset: Asset,
): quote is T {
  return (
    !!quote && quote.sendAsset.id === deliverAsset.id && quote.receiveAsset.id === receiveAsset.id
  );
}

function isRateBaseAsset(asset: Asset, counterAsset: Asset): boolean {
  return asset.isBtcLike() || (!counterAsset.isBtcLike() && asset.isUsdtLiquid());
}

export const SwapTab: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const navBarOverlap = useNavBarContentInset();

  const { rate } = useExchangeRate();
  const { format, units } = useUtils();
  const {
    canSwap,
    getSwapType,
    sideSwapAssetIds,
    loadSideSwapAssets,
    getQuote,
    createOrder,
    getSideShiftAvailability,
    getCrossChainProviderLimits,
  } = useSwap();
  const { remoteFlags } = useFeatureFlags();
  const isSideShiftPairEnabled = remoteFlags[RemoteFlagKeys.sideShiftBtcLusdt].active;
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { bitcoinRates } = useFeeEstimate();
  const pegBtcFeeRate = getPegBitcoinFeeRate(bitcoinRates);
  const { showToast } = useAquaToast();
  const isHomeFocused = useIsFocused();

  const {
    quote: marketQuote,
    isLoading: isMarketQuoteLoading,
    error: marketQuoteError,
    requestedSendAmount: marketQuoteRequestedAmount,
    isBelowMinimum: isMarketQuoteBelowMinimum,
    requestQuote: requestMarketQuote,
    clearQuote: clearMarketQuote,
  } = useSideSwapMarketQuote();

  const marketPreviewTimer = useDebouncedTimer();

  // Read during the first render, before useSwapAssetSelection clears the preselect params.
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.HOME>>();
  const [initialDeliverAmount] = useState(() => route.params?.swapAmount);

  const { data: sideShiftAvailability } = useRetryableLoad(getSideShiftAvailability, [], {
    empty: null,
    enabled: isSideShiftPairEnabled,
    logTag: LOG_TAG,
  });

  const {
    deliverAsset,
    receiveAsset,
    deliverAssets,
    availableReceiveAssets,
    isVisible,
    balancesLoading,
    expandedDropdown,
    handleToggleDeliverDropdown,
    handleToggleReceiveDropdown,
    closeDropdown,
    handleSwitchAssets,
    handleDeliverAssetSelect,
    handleReceiveAssetSelect,
    lockDefaultPair,
  } = useSwapAssetSelection({
    sideSwapAssetIds,
    isSideShiftPairOffered: isSideShiftPairEnabled && sideShiftAvailability !== 'blocked',
    // Closes over consts declared further down (unsubscribePrice, clearMarketQuote,
    // resetForPairChange). Safe because every path that reaches it — the selection handlers and
    // the reconcile effect below — runs after the render that initialized them has committed.
    onPairChanged: change => {
      unsubscribePrice();
      clearMarketQuote();
      resetForPairChange(change);
    },
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isSwapFailedVisible, setIsSwapFailedVisible] = useState(false);
  const [nextButtonHeight, setNextButtonHeight] = useState(0);

  const deliverAssetBalance = useBalance(deliverAsset);
  const receiveAssetBalance = useBalance(receiveAsset);

  const swapType = getSwapType(deliverAsset, receiveAsset);
  const isMarketAtomic = swapType === SwapType.ATOMIC_SWAP;
  const isSideShiftPair = isBtcLusdtShiftPair(deliverAsset, receiveAsset);

  const {
    data: loadedSideShiftTerms,
    error: sideShiftTermsError,
    retry: retrySideShiftTerms,
  } = useRetryableLoad(
    async () => ({
      deliverId: deliverAsset.id,
      receiveId: receiveAsset.id,
      ...(await getCrossChainProviderLimits(
        ServiceType.SIDESHIFT,
        deliverAsset,
        receiveAsset,
        'fixed',
      )),
    }),
    [deliverAsset.id, receiveAsset.id],
    { empty: null, enabled: isSideShiftPair, logTag: LOG_TAG },
  );
  const sideShiftTerms =
    loadedSideShiftTerms?.deliverId === deliverAsset.id &&
    loadedSideShiftTerms.receiveId === receiveAsset.id
      ? loadedSideShiftTerms
      : null;

  const {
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
  } = useSwapAmounts({
    deliverAsset,
    receiveAsset,
    pegBtcFeeRate,
    initialDeliverAmount,
    // Deferred: calculateReceiveAmount / setReceiveAmount / marketQuote settle after this
    // render; the amounts hook only invokes the callback from input handlers, post-render.
    onDeliverAmountChange: sats => {
      // A pair change clears the field with 0; only an amount the user entered fixes the pair.
      if (sats > 0) lockDefaultPair();
      if (isMarketAtomic) {
        if (sats <= 0) {
          setReceiveAmount(0);
          return;
        }
        if (
          marketQuoteMatchesPair(marketQuote, deliverAsset, receiveAsset) &&
          marketQuote.sendAmount > 0
        ) {
          setReceiveAmount(Math.floor(sats * (marketQuote.receiveAmount / marketQuote.sendAmount)));
          return;
        }
        setReceiveAmount(0);
        return;
      }
      if (isSideShiftPair) return;
      calculateReceiveAmount(sats);
    },
    onSendMaxError: error => showToast(formatError(error)),
  });

  const { wsConnected, wsError, priceLimit, swapLimits, unsubscribePrice, calculateReceiveAmount } =
    useSwapPriceSubscription({
      deliverAsset,
      receiveAsset,
      deliverAmount,
      setReceiveAmount,
      pegBtcFeeRate,
      onConnected: loadSideSwapAssets,
    });

  const connectionToast = useSwapConnectionToast(wsConnected);

  const rateReferenceAmount = units.convertToSmallestUnit(1, deliverAsset, DisplayUnit.BTC);
  const marketPreviewAmount = deliverAmount > 0 ? deliverAmount : rateReferenceAmount;

  // Debounced market preview for atomic pairs.
  useEffect(() => {
    if (swapType !== SwapType.ATOMIC_SWAP) {
      clearMarketQuote();
      return;
    }

    // SwapReview stays stacked on top of this tab, and a preview closes its quote stream.
    if (!wsConnected || !isHomeFocused) {
      return;
    }

    marketPreviewTimer.schedule(() => {
      requestMarketQuote({
        sendAsset: deliverAsset,
        receiveAsset,
        sendAmount: marketPreviewAmount,
      });
    }, 300);

    return marketPreviewTimer.cancel;
  }, [
    swapType,
    deliverAsset,
    receiveAsset,
    marketPreviewAmount,
    wsConnected,
    isHomeFocused,
    requestMarketQuote,
    clearMarketQuote,
  ]);

  // Push matching market preview receive amounts into the display-only field.
  useEffect(() => {
    if (!isMarketAtomic) {
      return;
    }

    if (
      marketQuoteMatchesPair(marketQuote, deliverAsset, receiveAsset) &&
      marketQuoteRequestedAmount === deliverAmount
    ) {
      setReceiveAmount(marketQuote.receiveAmount);
    }
  }, [
    isMarketAtomic,
    marketQuote,
    marketQuoteRequestedAmount,
    deliverAsset,
    receiveAsset,
    deliverAmount,
    setReceiveAmount,
  ]);

  // Re-request when returning to the tab with a stale or missing preview.
  useEffect(() => {
    if (!isHomeFocused || !wsConnected || isMarketQuoteLoading) {
      return;
    }

    if (swapType !== SwapType.ATOMIC_SWAP) {
      return;
    }

    const request = () =>
      requestMarketQuote({
        sendAsset: deliverAsset,
        receiveAsset,
        sendAmount: marketPreviewAmount,
      });

    if (!marketQuoteError || marketQuoteRequestedAmount !== marketPreviewAmount) {
      const previewStale =
        !marketQuoteMatchesPair(marketQuote, deliverAsset, receiveAsset) ||
        marketQuote.expiresAt <= Date.now();
      if (previewStale) {
        request();
      }
      return;
    }

    if (isMarketQuoteBelowMinimum) {
      return;
    }
    const timer = setTimeout(request, MARKET_PREVIEW_RETRY_MS);
    return () => clearTimeout(timer);
  }, [
    isHomeFocused,
    wsConnected,
    isMarketQuoteLoading,
    swapType,
    deliverAsset,
    receiveAsset,
    marketPreviewAmount,
    marketQuote,
    marketQuoteError,
    marketQuoteRequestedAmount,
    isMarketQuoteBelowMinimum,
    requestMarketQuote,
    marketPreviewTimer,
  ]);

  useEffect(() => {
    if (!isSideShiftPair) {
      return;
    }
    setReceiveAmount(
      sideShiftTerms && deliverAmount > 0
        ? units.convertToSmallestUnit(
            units.convertFromSmallestUnit(deliverAmount, deliverAsset, DisplayUnit.BTC) *
              sideShiftTerms.rate,
            receiveAsset,
            DisplayUnit.BTC,
          )
        : 0,
    );
  }, [
    isSideShiftPair,
    sideShiftTerms,
    deliverAmount,
    deliverAsset,
    receiveAsset,
    units,
    setReceiveAmount,
  ]);

  useEffect(() => {
    if (!sideShiftTermsError || !isHomeFocused) {
      return;
    }
    const timer = setTimeout(retrySideShiftTerms, MARKET_PREVIEW_RETRY_MS);
    return () => clearTimeout(timer);
  }, [sideShiftTermsError, isHomeFocused, retrySideShiftTerms]);

  useEffect(() => {
    return () => {
      clearMarketQuote();
    };
  }, [clearMarketQuote]);

  // Peg limits (BTC↔L-BTC) are compared locally via validateAmount. Atomic-swap limits arrive
  // already judged by the SideSwap price stream — `priceLimit` is the bound the server rejected
  // the current amount against, `priceError` a raw message — so those are surfaced as-is below.
  const {
    error: deliverValidationError,
    reason: deliverValidationReason,
    balanceOverride: deliverBalanceOverride,
    formatBound: formatDeliverBound,
  } = useAmountValidation({
    amount: deliverAmount,
    balance: deliverAssetSpendable,
    min: (isSideShiftPair ? sideShiftTerms?.minAmount : swapLimits?.minAmountWithFee) ?? null,
    max: (isSideShiftPair ? sideShiftTerms?.maxAmount : swapLimits?.maxAmount) ?? null,
    target: {
      kind: 'crypto',
      asset: deliverAsset,
      displayUnit: deliverUnit,
      currency: deliverCurrency,
    },
    fiatBounds: deliverFiatBounds,
  });

  // Instant stream priceLimit UI kept but off — market owns atomic errors; pegs use local validation.
  const activePriceLimit = USE_INSTANT_ATOMIC_SWAPS ? priceLimit : null;
  const isRateReferenceError =
    marketQuoteRequestedAmount === rateReferenceAmount && deliverAmount !== rateReferenceAmount;
  const activePriceError =
    marketQuoteError && !isRateReferenceError ? formatError(marketQuoteError) : null;

  const deliverError = useMemo<{ message: string; balanceOverride?: string } | null>(() => {
    if (deliverValidationError) {
      return { message: deliverValidationError, balanceOverride: deliverBalanceOverride };
    }
    if (deliverAmount <= 0) return null;
    if (activePriceLimit) {
      // The stream quotes the bound in whole coins, so it must be read as such rather than
      // through whatever unit the user happens to be displaying.
      const limitDisplay = formatDeliverBound(
        units.convertToSmallestUnit(activePriceLimit.value, deliverAsset, DisplayUnit.BTC),
        activePriceLimit.type,
      );
      return activePriceLimit.type === 'min'
        ? {
            message: t('sendBelowMinimumAmount'),
            balanceOverride: t('sendMinLabel', { amount: limitDisplay }),
          }
        : {
            message: t('sendExceedsMaxAmount'),
            balanceOverride: t('sendMaxLabel', { amount: limitDisplay }),
          };
    }
    if (activePriceError) {
      return { message: activePriceError };
    }
    return null;
  }, [
    deliverValidationError,
    deliverBalanceOverride,
    deliverAmount,
    activePriceLimit,
    deliverAsset,
    formatDeliverBound,
    units,
    activePriceError,
    t,
  ]);

  const validationError = useMemo(() => {
    if (!canSwap(deliverAsset, receiveAsset)) {
      return t('swapTabPairNotSupported');
    }
    if (isSideShiftPair && sideShiftTermsError) {
      return formatError(sideShiftTermsError);
    }
    if (deliverAmount <= 0) {
      return null; // No error, just not ready
    }
    return deliverError?.message ?? null;
  }, [
    deliverAsset,
    receiveAsset,
    isSideShiftPair,
    sideShiftTermsError,
    formatError,
    deliverAmount,
    deliverError,
    canSwap,
    t,
  ]);

  // The flat fee would skew the price on small amounts, so the rate is read before fees.
  const preFeeAmounts =
    isMarketAtomic && marketQuoteMatchesPair(marketQuote, deliverAsset, receiveAsset)
      ? buildSwapFeeBreakdown(marketQuote).preFeeAmounts
      : undefined;
  const rateCoins = preFeeAmounts
    ? {
        deliver: units.convertFromSmallestUnit(
          preFeeAmounts.sendAmount,
          deliverAsset,
          DisplayUnit.BTC,
        ),
        receive: units.convertFromSmallestUnit(
          preFeeAmounts.receiveAmount,
          receiveAsset,
          DisplayUnit.BTC,
        ),
      }
    : sideShiftTerms
    ? { deliver: 1, receive: sideShiftTerms.rate }
    : undefined;
  let rateLine: string | null = null;
  if (isPegOrder(swapType)) {
    rateLine = t('conversionRate99');
  } else if (rateCoins) {
    const deliverIsBase = isRateBaseAsset(deliverAsset, receiveAsset);
    const baseAsset = deliverIsBase ? deliverAsset : receiveAsset;
    const quoteAsset = deliverIsBase ? receiveAsset : deliverAsset;
    const pairRate = deliverIsBase
      ? rateCoins.receive / rateCoins.deliver
      : rateCoins.deliver / rateCoins.receive;
    rateLine = t('swapTabRateLine', {
      base: units.getAssetUnitLabel(baseAsset, DisplayUnit.BTC),
      rate: format.fiat(pairRate, undefined, { withSymbol: false, decimalPlaces: 2 }),
      quote: units.getAssetUnitLabel(quoteAsset, DisplayUnit.BTC),
    });
  }

  // A socket error disables Next but never becomes its label: it is a raw, untranslated transport
  // message that the next successful reconnect clears on its own.
  const wsErrorBlocksContinue = wsError !== null && !isSideShiftPair;
  const isContinueEnabled =
    validationError === null && !wsErrorBlocksContinue && deliverAmount > 0 && receiveAmount > 0;
  // Missing funds already shows on the red balance line, so the button keeps "Next" for it.
  const nextButtonError = deliverValidationReason === 'insufficientFunds' ? null : validationError;

  // Reconcile the selected assets once the registry has loaded: if the deliver asset became
  // invisible (e.g. region change / SideSwap delist) fall back to BTC; if only the receive
  // asset became invisible or is no longer a valid pair target, re-home it to the first visible
  // option. Guarded so it never acts while the registry or the balances are still loading (a
  // held-only asset is not visible yet), and core assets stay visible so it can't loop.
  useEffect(() => {
    if (sideSwapAssetIds === null || balancesLoading) return;
    if (!isVisible(deliverAsset)) {
      handleDeliverAssetSelect(Asset.fromId(AssetId.BTC));
      return;
    }
    const receiveStillOffered = availableReceiveAssets.some(a => a.id === receiveAsset.id);
    if (!isVisible(receiveAsset) || !receiveStillOffered) {
      const nextReceive = availableReceiveAssets[0];
      if (nextReceive) {
        handleReceiveAssetSelect(nextReceive);
      }
    }
  }, [
    sideSwapAssetIds,
    balancesLoading,
    isVisible,
    deliverAsset,
    receiveAsset,
    availableReceiveAssets,
    handleDeliverAssetSelect,
    handleReceiveAssetSelect,
  ]);

  const handleUnitCurrencyTap = useCallback(() => {
    navigation.navigate(Routes.UNIT_CURRENCY_SELECTION, {
      asset: deliverAsset,
      currentUnit: deliverUnit,
      currentCurrency: deliverCurrency,
      onSelect: (unit: DisplayUnit, currencyCode: CurrencyCode) => {
        handleDeliverUnitChange(unit, currencyCode);
      },
    });
  }, [navigation, deliverAsset, deliverUnit, deliverCurrency, handleDeliverUnitChange]);

  const handleContinue = useCallback(async () => {
    if (!deliverAsset || !receiveAsset) return;

    if (validationError || wsErrorBlocksContinue) return;

    setIsLoading(true);
    // Drop live market preview so Continue's getQuote owns the shared start_quotes stream.
    clearMarketQuote();

    try {
      const deliverTicker = units.getAssetUnitLabel(deliverAsset);
      const receiveTicker = units.getAssetUnitLabel(receiveAsset);

      logger.log(
        LOG_TAG,
        `Creating order: ${deliverDisplayAmount} ${deliverTicker} -> ${receiveDisplayAmount} ${receiveTicker} (${swapType})`,
      );

      const quote = await getQuote({
        sendAsset: deliverAsset,
        receiveAsset,
        sendAmount: deliverAmount,
        isSendAll: isSendAll && isPegOrder(swapType),
      });
      const order = await createOrder(quote);

      logger.log(LOG_TAG, `Order created: ${order.id} (serviceOrderId=${order.serviceOrderId})`);

      navigation.navigate(Routes.SWAP_REVIEW, {
        selectedUnit: deliverUnit,
        selectedCurrency: deliverCurrency,
      });
    } catch (err) {
      logger.error(LOG_TAG, 'Failed to initiate swap', err);
      setIsSwapFailedVisible(true);
    } finally {
      setIsLoading(false);
    }
  }, [
    deliverAsset,
    receiveAsset,
    deliverDisplayAmount,
    deliverAmount,
    isSendAll,
    receiveDisplayAmount,
    swapType,
    navigation,
    validationError,
    wsErrorBlocksContinue,
    clearMarketQuote,
    getQuote,
    createOrder,
    units,
    deliverUnit,
    deliverCurrency,
  ]);

  // Next shows the retry's progress (or why it can't run); a failed retry reopens the sheet.
  const handleRetrySwap = () => {
    setIsSwapFailedVisible(false);
    void handleContinue();
  };

  const handleSwapFailedContactSupport = () => {
    setIsSwapFailedVisible(false);
    navigation.navigate(Routes.HELP_SUPPORT);
  };

  return (
    <View style={styles.flex}>
      <AquaTopAppBar title={t('swap')} showBackButton={false} showCloseButton={false} transparent />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingBottom: navBarOverlap }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.topRow}>
          {/* Nothing spendable means Send Max would fill in 0 — which reads as an empty
              field with no error, while the balance above still shows a figure. */}
          {isSideShiftPair && deliverAsset.isBTC() ? (
            <View />
          ) : (
            <SendMaxButton
              onPress={handleSendMax}
              disabled={isEstimatingSendMax || deliverAssetSpendable <= 0}
            />
          )}

          {rate && (
            <UnitCurrencyChip
              asset={deliverAsset}
              currencyCode={deliverCurrency}
              selectedUnit={deliverUnit}
              showUnit={deliverAsset.isBtcLike()}
              onTap={handleUnitCurrencyTap}
            />
          )}
        </View>

        <View style={{ height: spacing.m1 }} />

        <AquaCard.surface
          elevation={4}
          borderRadius={spacing.s}
          style={{ overflow: 'visible', zIndex: 10 }}
        >
          {/* From / To Sections with overlapping swap button */}
          <View style={styles.swapInputsContainer}>
            <View style={{ zIndex: 2 }}>
              <AmountInput
                value={deliverDisplayAmount}
                asset={deliverAsset}
                ticker={units.getAssetUnitLabel(deliverAsset, deliverUnit)}
                balance={format.crypto(deliverAssetBalance, deliverAsset, deliverUnit, {
                  compactStablecoin: true,
                })}
                conversionAmount={deliverConversionAmount}
                error={deliverError?.message}
                balanceOverride={deliverError?.balanceOverride}
                showBalance={true}
                isSwapable={deliverAsset.isBtcLike() && !!rate}
                inputMode={deliverInputMode}
                currencyCode={deliverCurrency}
                onInputTypeSwap={handleDeliverToggleInputMode}
                selection={deliverSelection}
                onSelectionChange={handleDeliverSelectionChange}
                onClear={handleDeliverClear}
                dropdown={{
                  assets: deliverAssets,
                  isExpanded: expandedDropdown === 'deliver',
                  onToggle: handleToggleDeliverDropdown,
                  onAssetSelect: handleDeliverAssetSelect,
                  displayUnit: deliverUnit,
                  currencyCode: deliverCurrency,
                }}
                style={styles.deliverSection}
              />
            </View>

            <View
              style={[styles.divider, { backgroundColor: theme.colors.surfaceBorderPrimary }]}
            />

            <View style={{ zIndex: 1 }}>
              <AmountInput
                value={receiveDisplayAmount}
                asset={receiveAsset}
                ticker={units.getAssetUnitLabel(receiveAsset, deliverUnit)}
                balance={format.crypto(receiveAssetBalance, receiveAsset, deliverUnit, {
                  compactStablecoin: true,
                })}
                conversionAmount={receiveConversionAmount}
                displayOnly={true}
                showBalance={true}
                isSwapable={false}
                dropdown={{
                  assets: availableReceiveAssets,
                  isExpanded: expandedDropdown === 'receive',
                  onToggle: handleToggleReceiveDropdown,
                  onAssetSelect: handleReceiveAssetSelect,
                  displayUnit: deliverUnit,
                  currencyCode: deliverCurrency,
                }}
                style={styles.receiveSection}
              />
            </View>

            {expandedDropdown !== 'deliver' && (
              <TouchableOpacity
                style={[
                  styles.swapDirectionButton,
                  {
                    backgroundColor: theme.colors.surfaceSecondary,
                    borderColor: theme.colors.surfaceBorderPrimary,
                  },
                ]}
                onPress={handleSwitchAssets}
                activeOpacity={0.7}
              >
                <AquaIcon.swap size={20} color={theme.colors.accentBrand} />
              </TouchableOpacity>
            )}
          </View>
        </AquaCard.surface>

        <View style={{ height: spacing.s }} />

        <AquaText.caption1Medium text={rateLine ?? ' '} color={theme.colors.textSecondary} />

        <View style={styles.bottomSpacer} />

        <AquaNumpad
          onKeyPress={handleDeliverNumpadKey}
          decimalAllowed={decimalAllowed}
          decimalSeparator={decimalSeparator}
        />

        <View style={{ height: spacing.s }} />

        <View onLayout={e => setNextButtonHeight(e.nativeEvent.layout.height)}>
          <AquaButton.primary
            text={nextButtonError || t('next')}
            onPress={handleContinue}
            disabled={!isContinueEnabled}
            isLoading={isLoading}
          />
        </View>

        {expandedDropdown !== null && (
          <Pressable style={styles.dropdownOverlay} onPress={closeDropdown} />
        )}
      </ScrollView>

      <AquaStatusToast
        visible={connectionToast.visible}
        type={connectionToast.kind === 'reconnecting' ? 'warning' : 'success'}
        message={
          connectionToast.kind === 'reconnecting'
            ? t('swapTabReconnectingToast')
            : t('swapTabReconnectedToast')
        }
        duration={connectionToast.kind === 'reconnecting' ? null : RECONNECTED_TOAST_MS}
        bottomOffset={navBarOverlap + nextButtonHeight + spacing.m1}
        onDismiss={connectionToast.dismiss}
      />

      <AquaModalSheet
        visible={isSwapFailedVisible}
        onClose={() => setIsSwapFailedVisible(false)}
        title={t('swapFailed')}
        message={t('swapTabFailedToStartMessage')}
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={handleRetrySwap}
        secondaryButtonText={t('commonContactSupport')}
        onSecondaryButtonPress={handleSwapFailedContactSupport}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  // Covers the scroll content and closes the dropdown on outside taps.
  dropdownOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 9,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 16,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bottomSpacer: {
    flex: 1,
  },
  swapInputsContainer: {
    position: 'relative',
  },
  deliverSection: {
    borderTopLeftRadius: spacing.s,
    borderTopRightRadius: spacing.s,
  },
  receiveSection: {
    borderBottomLeftRadius: spacing.s,
    borderBottomRightRadius: spacing.s,
  },
  divider: {
    height: 1,
  },
  swapDirectionButton: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    top: '50%',
    transform: [{ translateY: -20 }],
    zIndex: 3,
  },
});
