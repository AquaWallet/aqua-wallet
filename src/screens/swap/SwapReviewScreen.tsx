import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { Routes } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useAppNavigation } from '../../navigation';
import {
  DisplayUnit,
  useUtils,
  useSwap,
  SwapType,
  SwapFlowState,
  SwapOrder,
  useSideSwapPrice,
  useSideSwapMarketExecutableQuote,
  isMarketQuoteProviderData,
  CurrencyCode,
  getSwapTypeLabel,
  isPegOrder,
  hasInsufficientPegLiquidity,
  buildSwapFeeBreakdown,
  useTranslation,
  useErrorMessage,
} from '../../services';
import type { Asset } from '../../services';
import { useLaunchUrl } from '../../hooks';
import { AQUA_PEG_TIMING_URL } from '../../config/urls';

import {
  AquaTopAppBar,
  AquaText,
  AquaIcon,
  AquaCard,
  AquaListItem,
  AquaSwapTransactionSummary,
  AquaLink,
  AquaInfoSheet,
  SwapFeeBreakdownCard,
  useAquaToast,
  AquaStatusToast,
} from '../../components';
import {
  ConfirmationSlider,
  type ConfirmationSliderState,
} from '../../components/send/ConfirmationSlider';
import { useAppSheets } from '../../contexts';
import { logger } from '../../utils/logger';
import { MIN_ANIMATION_DURATION_MS } from '../shared';
import { getSwapProcessingAnimation, swapAnimationDurationMs } from './processingAnimation';
import { SwapProcessingAnimation } from './SwapProcessingAnimation';

const LOG_TAG = 'SwapReviewScreen';

/** Longer than ConfirmationSlider's completion animation, after which it calls onConfirm. */
const MARKET_QUOTE_RELEASE_DELAY_MS = 1_000;

type ScreenState = 'review' | 'processing';

/**
 * Values `performSwap` needs, captured once at confirm time. Deliberately NOT
 * read reactively from `order`/`quote` inside the execution effect — executing
 * updates `pendingOrder`'s status as it goes (EXECUTING/FAILED/SUCCESS), and if
 * the effect depended on that live object it would re-fire on every status change
 * and re-run the swap against an already-attempted order in a loop.
 */
interface ExecutionSnapshot {
  orderId: string;
  fromAsset: Asset;
  toAsset: Asset;
  swapType: SwapType;
  sendAmount: number;
}

export const SwapReviewScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SWAP_REVIEW>>();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { show } = useAppSheets();
  const { pendingOrder } = useSwap();
  const { selectedUnit, selectedCurrency } = route.params;

  // Snapshot once: only the initial mount matters here. Cancelling mid-processing
  // also clears the order and navigates away on its own — that's not this error.
  const [hadOrderOnMount] = useState(() => pendingOrder !== null);

  useEffect(() => {
    if (!hadOrderOnMount) {
      logger.error(LOG_TAG, 'Reached SwapReviewScreen without a pending order');
      show(
        { type: 'swapFailed', message: t('somethingWentWrong') },
        { after: () => navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] }) },
      );
    }
  }, [hadOrderOnMount, navigation, show, t]);

  if (!pendingOrder) {
    return null;
  }

  return (
    <SwapReviewContent
      order={pendingOrder}
      selectedUnit={selectedUnit}
      selectedCurrency={selectedCurrency}
    />
  );
};

interface SwapReviewContentProps {
  order: SwapOrder;
  selectedUnit?: DisplayUnit;
  selectedCurrency?: CurrencyCode;
}

/**
 * Owns a local review → processing state machine that executes off a frozen
 * `ExecutionSnapshot`, not the live order/quote (see above). `beforeRemove` cleanup
 * only fires once no atomic swap is still EXECUTING.
 */
const SwapReviewContent: React.FC<SwapReviewContentProps> = ({
  order,
  selectedUnit,
  selectedCurrency,
}) => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError, formatErrorDetail } = useErrorMessage();
  const { format, units } = useUtils();
  const { showToast } = useAquaToast();
  const handleLearnMore = useLaunchUrl(AQUA_PEG_TIMING_URL);
  const [showPegInInfo, setShowPegInInfo] = useState(false);
  const { show } = useAppSheets();
  const { executeSwap: executeSwapOrder, clearQuote, clearOrder, updatePendingOrder } = useSwap();

  const { serverStatus } = useSideSwapPrice();

  const [screenState, setScreenState] = useState<ScreenState>('review');
  const [liquidityDismissed, setLiquidityDismissed] = useState(false);
  const [sliderContainerHeight, setSliderContainerHeight] = useState(0);
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  const [marketSliderState, setMarketSliderState] = useState<ConfirmationSliderState>('initial');
  const [isMarketSliderTouched, setIsMarketSliderTouched] = useState(false);

  const { quote } = order;
  const { sendAsset: fromAsset, receiveAsset: toAsset, type: swapType } = quote;

  const isMarketAtomic =
    swapType === SwapType.ATOMIC_SWAP && isMarketQuoteProviderData(order.providerData);

  const {
    streamError: marketQuoteStreamError,
    canConfirm: canConfirmMarketQuote,
    freeze: freezeMarketQuote,
    hold: holdMarketQuote,
    release: releaseMarketQuote,
    retry: retryMarketQuote,
  } = useSideSwapMarketExecutableQuote({
    enabled: isMarketAtomic && screenState === 'review',
    order,
    updatePendingOrder,
  });

  const processingAnimation = getSwapProcessingAnimation(fromAsset, toAsset);
  const minProcessingDurationMs = swapAnimationDurationMs(processingAnimation.animation);

  // Advisory: warn when the gross peg amount exceeds SideSwap's live peg-wallet liquidity.
  const showLiquidityWarning =
    hasInsufficientPegLiquidity({
      swapType,
      deliverAmount: quote.sendAmount,
      serverStatus,
    }) && !liquidityDismissed;

  const fees = useMemo(() => buildSwapFeeBreakdown(quote), [quote]);

  // Format amounts for display — sourced from the frozen quote, not a route-param estimate.
  // Deliver leg is always an outflow ('-'); receive leg always an inflow ('+').
  //
  // "From" is what leaves the wallet, not what the provider receives: on a peg the deposit
  // transaction's fee is paid on top, so the two differ and only the former reconciles with the
  // fee card below (outflow − receive === total fees).
  const deliverAmount = format.crypto(-fees.outflow, fromAsset, selectedUnit, {
    compactStablecoin: true,
  });

  // The amount the user entered, shown only when a fee paid on top makes it differ from what
  // left the wallet — otherwise it would restate the row above it.
  const amountSwapped =
    fees.paidOnTop > 0
      ? format.crypto(fees.sendAmount, fromAsset, selectedUnit, {
          withTicker: true,
          compactStablecoin: true,
        })
      : null;

  const receiveAmount = format.crypto(quote.receiveAmount, toAsset, selectedUnit, {
    sign: 'always',
    compactStablecoin: true,
  });

  const executionSnapshotRef = useRef<ExecutionSnapshot | null>(null);
  const marketQuoteReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearMarketQuoteReleaseTimer = useCallback(() => {
    if (marketQuoteReleaseTimerRef.current) {
      clearTimeout(marketQuoteReleaseTimerRef.current);
      marketQuoteReleaseTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearMarketQuoteReleaseTimer, [clearMarketQuoteReleaseTimer]);

  const handleConfirm = useCallback(() => {
    if (isMarketAtomic) {
      clearMarketQuoteReleaseTimer();
      if (!canConfirmMarketQuote) {
        logger.warn(LOG_TAG, 'Confirm blocked — no fresh market quote');
        setMarketSliderState('error');
        releaseMarketQuote();
        retryMarketQuote();
        return;
      }
      freezeMarketQuote(order);
    }

    logger.log(LOG_TAG, 'Swap confirmed, switching to processing state');
    executionSnapshotRef.current = {
      orderId: order.id,
      fromAsset,
      toAsset,
      swapType,
      sendAmount: quote.sendAmount,
    };
    setScreenState('processing');
  }, [
    order,
    fromAsset,
    toAsset,
    swapType,
    quote,
    isMarketAtomic,
    canConfirmMarketQuote,
    clearMarketQuoteReleaseTimer,
    freezeMarketQuote,
    releaseMarketQuote,
    retryMarketQuote,
  ]);

  useEffect(() => {
    if (marketSliderState === 'error' && canConfirmMarketQuote) {
      setMarketSliderState('initial');
    }
  }, [marketSliderState, canConfirmMarketQuote]);

  // Execute swap when in processing state. Reads the snapshot captured by
  // handleConfirm, not the live `order`/`quote` props — see ExecutionSnapshot.
  useEffect(() => {
    if (screenState !== 'processing') return;
    const snapshot = executionSnapshotRef.current;
    if (!snapshot) return;
    const { orderId, fromAsset, toAsset, swapType, sendAmount } = snapshot;

    let cancelled = false;

    const performSwap = async () => {
      const startTime = Date.now();
      const fromTicker = units.getAssetUnitLabel(fromAsset, selectedUnit);
      const toTicker = units.getAssetUnitLabel(toAsset, selectedUnit);
      const formattedAmount = format.crypto(sendAmount, fromAsset, selectedUnit);

      logger.log(LOG_TAG, `Executing ${swapType}: ${formattedAmount} ${fromTicker} -> ${toTicker}`);

      try {
        const result = await executeSwapOrder(orderId);
        if (cancelled) return;

        if (result.status === SwapFlowState.SUCCESS || result.status === SwapFlowState.EXECUTING) {
          // For peg operations, EXECUTING means the deposit tx was broadcast successfully
          // The peg will complete asynchronously as confirmations accumulate
          const statusMsg =
            result.status === SwapFlowState.SUCCESS
              ? `Swap completed: txHash=${result.txHash}`
              : `Peg operation initiated: txHash=${result.txHash}`;
          logger.log(LOG_TAG, statusMsg);

          const elapsedTime = Date.now() - startTime;
          const remainingTime = minProcessingDurationMs - elapsedTime;
          if (remainingTime > 0) {
            await new Promise(resolve => setTimeout(resolve, remainingTime));
          }
          if (cancelled) return;

          // Atomic swaps settle immediately → "Swap Complete"
          // Peg swaps are async → "Swap Initiated"
          show(
            {
              type: swapType === SwapType.ATOMIC_SWAP ? 'swapComplete' : 'swapInitiated',
              orderId: result.serviceOrderId,
            },
            { after: () => navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] }) },
          );
          return;
        } else {
          // Prefer the typed error so formatError can localize it; fall back to the raw string.
          throw result.error ?? new Error(result.errorMessage || t('errorSwapFailed'));
        }
      } catch (error) {
        logger.error(LOG_TAG, 'Swap failed', error);
        const elapsedTime = Date.now() - startTime;
        const remainingTime = MIN_ANIMATION_DURATION_MS - elapsedTime;
        if (remainingTime > 0) {
          await new Promise(resolve => setTimeout(resolve, remainingTime));
        }
        if (cancelled) return;

        show(
          {
            type: 'swapFailed',
            message: formatError(error),
            detail: formatErrorDetail(error),
            retry: { deliverAssetId: fromAsset.id, receiveAssetId: toAsset.id, amount: sendAmount },
          },
          { after: () => navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] }) },
        );
      }
    };

    performSwap();
    return () => {
      cancelled = true;
    };
  }, [
    screenState,
    minProcessingDurationMs,
    navigation,
    show,
    format,
    units,
    selectedUnit,
    executeSwapOrder,
    t,
    formatError,
    formatErrorDetail,
  ]);

  const handleCopySideSwapId = useCallback(() => {
    const sideSwapId = order.serviceOrderId;
    if (!sideSwapId) return;
    Clipboard.setString(sideSwapId);
    showToast(t('copiedToClipboard'));
    logger.log(LOG_TAG, 'SideSwap ID copied to clipboard');
  }, [order, showToast, t]);

  // Clear pending swap state when leaving the screen (app back button, hardware back, gesture) —
  // but not while an atomic swap is still genuinely executing (checked against the live `order`,
  // not a "has confirm ever fired" flag, so this correctly resumes clearing once the swap
  // actually finishes and navigates home). Pegs settle asynchronously outside this screen, so
  // they're always safe to clear here as before.
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', () => {
      const stillExecutingAtomicSwap =
        swapType === SwapType.ATOMIC_SWAP && order.status === SwapFlowState.EXECUTING;
      if (stillExecutingAtomicSwap) return;
      logger.log(LOG_TAG, 'Leaving swap review - clearing swap state');
      clearQuote();
      clearOrder();
    });
    return unsubscribe;
  }, [navigation, clearQuote, clearOrder, swapType, order.status]);

  const handleBackPress = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const sliderEnabled = !isMarketAtomic || canConfirmMarketQuote || isMarketSliderTouched;

  // Pin the market quote from the moment the slide starts, so what executes is what was on
  // screen when the user committed.
  const handleSliderTouchStart = () => {
    if (isMarketAtomic && sliderEnabled) {
      clearMarketQuoteReleaseTimer();
      setIsMarketSliderTouched(true);
      holdMarketQuote();
    }
  };

  const handleSliderTouchEnd = () => {
    if (!isMarketAtomic) {
      return;
    }
    setIsMarketSliderTouched(false);
    clearMarketQuoteReleaseTimer();
    marketQuoteReleaseTimerRef.current = setTimeout(() => {
      marketQuoteReleaseTimerRef.current = null;
      releaseMarketQuote();
    }, MARKET_QUOTE_RELEASE_DELAY_MS);
  };

  const marketQuoteStatusText =
    isMarketAtomic && marketQuoteStreamError != null ? formatError(marketQuoteStreamError) : null;

  if (screenState === 'processing') {
    return <SwapProcessingAnimation {...processingAnimation} />;
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        showBackButton={true}
        title={t('swapReviewTitle')}
        onBackPressed={handleBackPress}
      />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <AquaSwapTransactionSummary
          fromAsset={fromAsset}
          fromAssetTicker={units.getAssetUnitLabel(fromAsset, selectedUnit)}
          fromAmountCrypto={deliverAmount}
          toAsset={toAsset}
          toAssetTicker={units.getAssetUnitLabel(toAsset, selectedUnit)}
          toAmountCrypto={receiveAmount}
        />

        <AquaCard.surface borderRadius={8} style={styles.cardContent}>
          <View style={styles.detailCardTextContainer}>
            <AquaText.body1SemiBold
              text={t('swapId')}
              style={{ color: theme.colors.textPrimary }}
            />
            <AquaText.body2Medium
              text={order.serviceOrderId}
              style={{ color: theme.colors.textSecondary }}
            />
          </View>
          <TouchableOpacity onPress={handleCopySideSwapId} activeOpacity={0.7}>
            <AquaIcon.copy size={18} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        </AquaCard.surface>

        {amountSwapped && (
          <AquaCard.surface borderRadius={8}>
            <AquaListItem title={t('swapReviewAmountSwapped')} subtitleTrailing={amountSwapped} />
          </AquaCard.surface>
        )}

        <SwapFeeBreakdownCard
          breakdown={fees}
          displayUnit={selectedUnit}
          currency={selectedCurrency}
        />

        {marketQuoteStatusText != null && (
          <AquaText.body2Medium style={{ color: theme.colors.accentWarning }}>
            {marketQuoteStatusText}{' '}
            <AquaLink inline text={t('tryAgain')} onPress={retryMarketQuote} />
          </AquaText.body2Medium>
        )}

        {isPegOrder(swapType) && (
          <AquaText.body2Medium style={{ color: theme.colors.textTertiary }}>
            {t('swapReviewTimingInfo', { swapType: getSwapTypeLabel(swapType) })}
            <AquaLink
              inline
              text={t('learnMore')}
              onPress={
                swapType === SwapType.PEG_IN ? () => setShowPegInInfo(true) : handleLearnMore
              }
            />
          </AquaText.body2Medium>
        )}
      </ScrollView>

      <View
        style={styles.sliderContainer}
        onLayout={e => setSliderContainerHeight(e.nativeEvent.layout.height)}
        onTouchStart={handleSliderTouchStart}
        onTouchEnd={handleSliderTouchEnd}
        onTouchCancel={handleSliderTouchEnd}
      >
        <ConfirmationSlider
          text={t('slideToSwap')}
          onConfirm={handleConfirm}
          enabled={sliderEnabled}
          sliderState={marketSliderState}
        />
      </View>

      <AquaStatusToast
        visible={showLiquidityWarning && sliderContainerHeight > 0}
        type="warning"
        message={t('swapLiquidityWarningToast')}
        action={{ label: t('learnMore'), onPress: handleLearnMore }}
        onDismiss={() => setLiquidityDismissed(true)}
        bottomOffset={safeAreaBottom + sliderContainerHeight + spacing.m1}
      />

      <AquaInfoSheet
        visible={showPegInInfo}
        onClose={() => setShowPegInInfo(false)}
        leading={{ kind: 'icon' }}
        title={t('swapPegInInfoTitle')}
        intro={t('swapPegInInfoBody')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={() => setShowPegInInfo(false)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 24,
  },
  cardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 16,
  },
  detailCardTextContainer: {
    flex: 1,
    rowGap: spacing.xs,
  },
  sliderContainer: {
    padding: 16,
  },
});
