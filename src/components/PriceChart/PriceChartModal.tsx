import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  View,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated from 'react-native-reanimated';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useAquaTheme } from '../../theme/theme';
import { AquaPrimitiveColors } from '../../theme/colors';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaBtcPriceChart } from './PriceChart';
import { ChartReadoutChip } from './ChartReadoutChip';
import { ChartXAxisLabels, ChartYAxisLabels } from './ChartAxisLabels';
import { PriceWithSymbol } from './PriceWithSymbol';
import { TimeframeSelector } from './TimeframeSelector';
import { AquaToggle } from '../Controls/Toggle';
import { AquaStatusToast } from '../StatusToast/AquaStatusToast';
import type { BitcoinPriceData, ChartDataItem } from '../../services';
import { PriceTimeframe, useTranslation, useUtils, useLastRefreshAtFor } from '../../services';
import { CHART_RIGHT_MARGIN_PX, MODAL_H_PADDING, X_AXIS_BAR_HEIGHT } from './chartLayout';
import {
  useChartViewport,
  GESTURE_COMMIT_EPSILON,
  type FeedSwapDirection,
} from './useChartViewport';
import { useChartGestures, MAX_FOLLOW_SPAN, type ChartYControls } from './useChartGestures';
import { useChartMorph, type ChartOriginRect } from './useChartMorph';
import { useChartXAxis } from './useChartXAxis';
import { useChartYAxis, Y_LABEL_FRACTIONS, type YExtent } from './useChartYAxis';
import { useChartReadouts } from './useChartReadouts';
import { useCrosshairFraction } from './useCrosshairFraction';
import { useHeaderPlacementLog } from './useHeaderPlacementLog';
import { clamp01, sliceViewport, viewportBlankFractions } from './chartMath';

const EMPTY_CHART_DATA: ChartDataItem[] = [];

// Following pauses once the viewport's right edge sits further than this from the latest data.
const FOLLOW_EDGE_EPSILON = 0.01;

export type { ChartOriginRect } from './useChartMorph';

export interface PriceChartModalProps {
  visible: boolean;
  onClose: () => void;
  currentPrice: BitcoinPriceData | null;
  selectedTimeframe: PriceTimeframe;
  onTimeframeChange: (timeframe: PriceTimeframe) => void;
  /** Home chart window rect to morph out of; omit/null for a plain fade. */
  originRect?: ChartOriginRect | null;
}

export const PriceChartModal: React.FC<PriceChartModalProps> = ({
  visible,
  onClose,
  currentPrice,
  selectedTimeframe,
  onTimeframeChange,
  originRect,
}) => {
  const { theme } = useAquaTheme();
  const { format, date } = useUtils();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { headerRef, onHeaderBlockLayout } = useHeaderPlacementLog(insets);

  // Each of these has a ref twin so gesture and rAF callbacks can read the live value
  // synchronously; the state half is what the render reads.
  const [yZoom, setYZoomState] = useState(1);
  const yZoomRef = useRef(1);
  const setYZoom = useCallback((v: number) => {
    yZoomRef.current = v;
    setYZoomState(v);
  }, []);
  const [yPanOffset, setYPanOffsetState] = useState(0);
  const yPanOffsetRef = useRef(0);
  const setYPanOffset = useCallback((v: number) => {
    yPanOffsetRef.current = v;
    setYPanOffsetState(v);
  }, []);
  const [autoFollow, setAutoFollowState] = useState(false);
  const autoFollowRef = useRef(false);
  const setAutoFollow = (v: boolean) => {
    autoFollowRef.current = v;
    setAutoFollowState(v);
  };
  const prevAutoFollowRef = useRef(autoFollow);
  const [chartSize, setChartSizeState] = useState({ w: 0, h: 0 });
  const chartSizeRef = useRef(chartSize);
  const setChartSize = (v: { w: number; h: number }) => {
    chartSizeRef.current = v;
    setChartSizeState(v);
  };

  const [settingsOpen, setSettingsOpen] = useState(false);

  const [swapYExtent, setSwapYExtent] = useState<YExtent | null>(null);
  const onFeedSwap = (direction: FeedSwapDirection) => {
    const axis = yAxisRef.current;
    const carry = direction === 'coarser' && !autoFollowRef.current ? axis : null;
    setSwapYExtent(carry ? { minY: carry.minY, maxY: carry.maxY } : null);
    setYZoom(1);
    setYPanOffset(0);
  };

  // `selectedTimeframe` is the user's pick and the reset anchor; `activeTimeframe`
  // is the feed on screen, which diverges after a pan/zoom feed swap.
  const viewportApi = useChartViewport({ visible, selectedTimeframe, onFeedSwap });
  const {
    activeTimeframe,
    priceChartData,
    isPriceStale,
    hasRefreshFailed,
    isLoading,
    refresh,
    viewport,
    viewportRef,
    setViewport,
    chartFadeOpacity,
    resetViewport,
  } = viewportApi;

  // Null while closed so the always-mounted modal doesn't re-render on refresh events.
  const lastRefreshAt = useLastRefreshAtFor(visible ? activeTimeframe : null);

  // Offered on open and on each turn to failed-and-stale; a dismissed toast waits for the next
  // turn, except after Retry, which offers it again if that refresh fails too.
  const canOfferStaleRates =
    visible && isPriceStale && hasRefreshFailed && lastRefreshAt !== undefined;
  const [isStaleRatesToastVisible, setIsStaleRatesToastVisible] = useState(canOfferStaleRates);
  useEffect(() => {
    setIsStaleRatesToastVisible(canOfferStaleRates);
  }, [canOfferStaleRates]);

  // `refresh` raises `isLoading` in the same batch, so the effect waits for that fetch to end.
  const [isRetryingStaleRates, setIsRetryingStaleRates] = useState(false);
  const retryStaleRates = () => {
    setIsStaleRatesToastVisible(false);
    setIsRetryingStaleRates(true);
    refresh();
  };
  useEffect(() => {
    if (!isRetryingStaleRates || isLoading) return;
    setIsRetryingStaleRates(false);
    if (canOfferStaleRates) setIsStaleRatesToastVisible(true);
  }, [isRetryingStaleRates, isLoading, canOfferStaleRates]);

  const {
    morphBackgroundStyle,
    chartSurfaceStyle,
    chartContentStyle,
    morphUiStyle,
    handleAnimatedClose,
  } = useChartMorph({ visible, originRect, onClose });

  const fullData = priceChartData?.priceChartData ?? EMPTY_CHART_DATA;
  const dataLength = fullData.length;
  const innerChartHeight = Math.max(0, chartSize.h - X_AXIS_BAR_HEIGHT);
  const effectiveChartWidth = Math.max(0, chartSize.w - CHART_RIGHT_MARGIN_PX);

  const { visibleData, leftBlankFraction, rightBlankFraction } = useMemo(() => {
    const slice = sliceViewport(viewport, dataLength);
    if (!slice) {
      const blank = viewportBlankFractions(viewport);
      return {
        visibleData: dataLength < 2 ? fullData : EMPTY_CHART_DATA,
        leftBlankFraction: blank.left,
        rightBlankFraction: blank.right,
      };
    }
    return {
      visibleData: fullData.slice(slice.i0, slice.i1 + 1),
      leftBlankFraction: slice.left,
      rightBlankFraction: slice.right,
    };
  }, [fullData, viewport, dataLength]);

  const {
    yAxis,
    yAxisRef,
    yLabels,
    yLabelDecimals,
    yPixelPositions,
    globalLastPriceY,
    globalLastPrice,
  } = useChartYAxis({
    fullData,
    visibleData,
    autoFollow,
    swapExtent: swapYExtent,
    yZoom,
    yPanOffset,
    innerChartHeight,
    isLoading,
    format,
  });

  const crosshairApi = useCrosshairFraction({
    getChartWidth: () => chartSizeRef.current.w,
    rightMargin: CHART_RIGHT_MARGIN_PX,
    extendPastEnd: true,
  });
  const { crosshair } = crosshairApi;

  const yControls: ChartYControls = {
    autoFollowRef,
    axisRef: yAxisRef,
    zoomRef: yZoomRef,
    panRef: yPanOffsetRef,
    commit: () => {
      setYZoomState(prev => {
        const next = yZoomRef.current;
        return Math.abs(next - prev) < Math.abs(prev) * GESTURE_COMMIT_EPSILON ? prev : next;
      });
      setYPanOffsetState(prev => {
        const next = yPanOffsetRef.current;
        const scale = yAxisRef.current?.yRange ?? Math.abs(prev) + 1;
        return Math.abs(next - prev) < scale * GESTURE_COMMIT_EPSILON ? prev : next;
      });
    },
    flush: () => {
      setYZoomState(yZoomRef.current);
      setYPanOffsetState(yPanOffsetRef.current);
    },
  };

  const { gesture, rangeMeasure, clearInteraction } = useChartGestures({
    dataLength,
    activeTimeframe,
    chartSizeRef,
    viewport: viewportApi,
    y: yControls,
    crosshair: crosshairApi,
  });

  const resetChartState = useCallback(() => {
    resetViewport();
    setSwapYExtent(null);
    setYZoom(1);
    setYPanOffset(0);
    clearInteraction();
  }, [resetViewport, setYZoom, setYPanOffset, clearInteraction]);

  // Reset on every visibility flip too, or reopening lands on the last drifted feed.
  useEffect(() => {
    resetChartState();
    setSettingsOpen(false);
  }, [visible, selectedTimeframe, resetChartState]);

  // After a feed swap the highlighted pill is `activeTimeframe`, not the anchor:
  // promote it so the reset lands on the feed the user is looking at.
  const onActivePillTap = useCallback(() => {
    if (activeTimeframe !== selectedTimeframe) {
      onTimeframeChange(activeTimeframe);
    } else {
      resetChartState();
    }
  }, [activeTimeframe, selectedTimeframe, onTimeframeChange, resetChartState]);

  // After a swap the `selectedTimeframe` pill is un-highlighted; re-selecting it is a
  // same-value set React bails out of, so the reset effect wouldn't fire.
  const onPillChange = useCallback(
    (tf: PriceTimeframe) => {
      if (tf === selectedTimeframe) {
        resetChartState();
      } else {
        onTimeframeChange(tf);
      }
    },
    [selectedTimeframe, onTimeframeChange, resetChartState],
  );

  // Soft follow: snap to the latest price on enable, then re-pin on data ticks only
  // while the user is still parked at the right edge.
  useEffect(() => {
    const justEnabled = autoFollow && !prevAutoFollowRef.current;
    prevAutoFollowRef.current = autoFollow;
    if (!autoFollow) return;
    if (crosshair || rangeMeasure) return;
    const current = viewportRef.current;
    if (!justEnabled && current.end < 1 - FOLLOW_EDGE_EPSILON) return;
    const span = clamp01(current.end - current.start);
    const safeSpan = Math.min(MAX_FOLLOW_SPAN, span > 0 ? span : MAX_FOLLOW_SPAN);
    setViewport({ start: 1 - safeSpan, end: 1 });
  }, [priceChartData?.endTimestamp, dataLength, autoFollow, crosshair, rangeMeasure]);

  const xAxis = useChartXAxis({
    viewport,
    startTimestamp: priceChartData?.startTimestamp ?? 0,
    endTimestamp: priceChartData?.endTimestamp ?? 0,
  });

  const isSkeletonChart = isLoading || !priceChartData || isPriceStale;

  const { dataAreaCrosshair, dataAreaRangeMeasure, futureCrosshair, trend, readoutChip } =
    useChartReadouts({
      crosshair,
      rangeMeasure,
      viewport,
      fullData,
      visibleData,
      periodTrend: priceChartData,
      leftBlankFraction,
      rightBlankFraction,
      yAxis,
      innerChartHeight,
      chartWidth: chartSize.w,
      isSkeleton: isSkeletonChart,
      visibleStartTs: xAxis.visibleStartTs,
      visibleSpanMs: xAxis.visibleSpanMs,
    });

  const onChartLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== chartSizeRef.current.w || height !== chartSizeRef.current.h) {
      setChartSize({ w: width, h: height });
    }
  };

  // The SVG clips the last-price line off-chart, but the label is an absolute pill that
  // wouldn't be clipped, hence the Y bounds.
  const lastPriceLabel =
    !crosshair &&
    !rangeMeasure &&
    globalLastPrice > 0 &&
    globalLastPriceY >= 0 &&
    globalLastPriceY <= innerChartHeight
      ? {
          centerY: globalLastPriceY,
          color: trend.color,
          text: format.fiat(globalLastPrice, undefined, {
            abbreviated: true,
            decimalPlaces: yLabelDecimals,
          }),
        }
      : null;

  return (
    // Raw RN Modal (not ModalContext / AquaModalSheet): this is a fullscreen
    // gesture-driven takeover, which neither of those supports.
    <Modal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={handleAnimatedClose}
      statusBarTranslucent
    >
      <StatusBar barStyle={theme.type === 'light' ? 'dark-content' : 'light-content'} />
      {/* RN Modal mounts its own native root; App's GestureHandlerRootView doesn't reach here. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Reanimated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.colors.surfacePrimary },
            morphBackgroundStyle,
          ]}
        />
        <Reanimated.View
          style={[
            styles.chartSurface,
            { backgroundColor: theme.colors.surfacePrimary },
            chartSurfaceStyle,
          ]}
          pointerEvents="none"
        />
        <View style={[styles.safeArea, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          {/* Re-lays out on a top inset change; the header itself doesn't. */}
          <Reanimated.View style={morphUiStyle} onLayout={onHeaderBlockLayout}>
            <View ref={headerRef} style={styles.header}>
              <AquaText.body1SemiBold
                text={t('bitcoinPrice')}
                style={{ color: theme.colors.textPrimary }}
              />
              <TouchableOpacity
                onPress={handleAnimatedClose}
                style={[styles.closeButton, { backgroundColor: theme.colors.surfaceSelected }]}
                activeOpacity={0.7}
                accessibilityLabel={t('close')}
                accessibilityRole="button"
              >
                <AquaIcon.close color={theme.colors.textPrimary} size={18} />
              </TouchableOpacity>
            </View>

            <View style={styles.priceSection}>
              <View style={styles.priceHeaderRow}>
                <View style={styles.priceLiveColumn}>
                  {/* Symbol and number come from the same payload: the live currency setting
                      changes before the refetch lands, and would otherwise brand the old amount. */}
                  {currentPrice ? (
                    <PriceWithSymbol
                      Text={AquaText.h4SemiBold}
                      gap={2}
                      text={currentPrice.priceFormatted}
                      color={theme.colors.textPrimary}
                      symbol={currentPrice.symbol}
                      isSymbolLeading={currentPrice.isSymbolLeading}
                    />
                  ) : (
                    <AquaText.h4SemiBold text="--" style={{ color: theme.colors.textPrimary }} />
                  )}

                  {trend.text && (
                    <AquaText.caption1SemiBold text={trend.text} style={{ color: trend.color }} />
                  )}
                </View>

                {readoutChip && <ChartReadoutChip {...readoutChip} />}
              </View>
            </View>

            <View style={styles.timeframeRow}>
              <TimeframeSelector
                selected={activeTimeframe}
                onChange={onPillChange}
                onResetActive={onActivePillTap}
                style={styles.timeframePills}
              />
              <TouchableOpacity
                style={styles.settingsButton}
                onPress={() => setSettingsOpen(prev => !prev)}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={t('priceChartAutoFollow')}
                accessibilityState={{ expanded: settingsOpen }}
              >
                <AquaIcon.manage size={18} color={theme.colors.textTertiary} />
              </TouchableOpacity>
            </View>
          </Reanimated.View>

          {/* Legacy Animated and Reanimated styles must not share a node, hence two wrappers. */}
          <GestureDetector gesture={gesture}>
            <Reanimated.View style={[styles.chartArea, chartContentStyle]}>
              <Animated.View
                style={[styles.chartAreaFill, { opacity: chartFadeOpacity }]}
                onLayout={onChartLayout}
              >
                {chartSize.w > 0 && chartSize.h > 0 && (
                  <>
                    <AquaBtcPriceChart
                      data={visibleData.length > 0 ? visibleData : undefined}
                      isSkeleton={isSkeletonChart}
                      height={innerChartHeight}
                      width={chartSize.w}
                      rightMargin={CHART_RIGHT_MARGIN_PX}
                      leftBlankFraction={leftBlankFraction}
                      rightBlankFraction={rightBlankFraction}
                      showGridLines={!isSkeletonChart}
                      horizontalGridFractions={Y_LABEL_FRACTIONS}
                      verticalGridFractions={xAxis.gridFractions}
                      backgroundBands={isSkeletonChart ? undefined : xAxis.bands}
                      backgroundBandColor={theme.colors.textTertiary}
                      separatorFractions={isSkeletonChart ? undefined : xAxis.separatorFractions}
                      separatorColor={theme.colors.textTertiary}
                      gridLineColor={
                        theme.type === 'light'
                          ? AquaPrimitiveColors.gray200
                          : theme.colors.surfaceBorderSecondary
                      }
                      showLastPriceLine={!isSkeletonChart && !crosshair && !rangeMeasure}
                      lastPriceLineColor={trend.color}
                      lastPriceY={globalLastPriceY}
                      // Panned into history the slice ends on an old point, which must not pulse as "live".
                      outerDotColor={
                        viewport.end >= 1 ? theme.colors.accentBrandTransparent : undefined
                      }
                      lastRefreshAt={lastRefreshAt}
                      crosshair={dataAreaCrosshair}
                      crosshairColor={theme.colors.accentBrand}
                      futureCrosshair={futureCrosshair}
                      rangeMeasure={dataAreaRangeMeasure}
                      rangeMeasureColor={theme.colors.accentBrand}
                      yMin={yAxis?.minY}
                      yMax={yAxis?.maxY}
                    />

                    {!isSkeletonChart && (
                      <ChartXAxisLabels
                        ticks={xAxis.ticks}
                        fractions={xAxis.tickFractions}
                        width={effectiveChartWidth}
                      />
                    )}

                    {!isSkeletonChart && yLabels.length > 0 && (
                      <ChartYAxisLabels
                        labels={yLabels}
                        centerYs={yPixelPositions}
                        lastPrice={lastPriceLabel}
                      />
                    )}

                    {settingsOpen && (
                      <>
                        <TouchableOpacity
                          style={StyleSheet.absoluteFill}
                          activeOpacity={1}
                          onPress={() => setSettingsOpen(false)}
                        />
                        <View
                          style={[
                            styles.settingsPopover,
                            {
                              backgroundColor: theme.colors.surfaceSecondary,
                              borderColor: theme.colors.surfaceBorderSecondary,
                            },
                          ]}
                        >
                          <View style={styles.settingsRow}>
                            <AquaText.body2Medium
                              text={t('priceChartAutoFollow')}
                              style={{ color: theme.colors.textPrimary, flex: 1 }}
                            />
                            <AquaToggle value={autoFollow} onValueChange={setAutoFollow} />
                          </View>
                        </View>
                      </>
                    )}
                  </>
                )}
              </Animated.View>
            </Reanimated.View>
          </GestureDetector>
        </View>
        <AquaStatusToast
          visible={isStaleRatesToastVisible}
          type="warning"
          message={t('priceChartRatesNotUpdated', {
            time: lastRefreshAt === undefined ? '' : date.timeOrDate(lastRefreshAt),
          })}
          action={{ label: t('retry'), onPress: retryStaleRates }}
          onDismiss={() => setIsStaleRatesToastVisible(false)}
        />
      </GestureHandlerRootView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: MODAL_H_PADDING,
    paddingVertical: 16,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceSection: {
    paddingHorizontal: MODAL_H_PADDING,
    gap: 4,
    paddingTop: 12,
    paddingBottom: 16,
  },
  timeframeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: MODAL_H_PADDING,
    paddingBottom: 12,
  },
  timeframePills: {
    flex: 1,
  },
  chartArea: {
    flex: 1,
    overflow: 'hidden',
  },
  chartSurface: {
    position: 'absolute',
  },
  chartAreaFill: {
    flex: 1,
  },
  priceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  priceLiveColumn: {
    flex: 1,
    gap: 4,
  },
  settingsButton: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsPopover: {
    position: 'absolute',
    top: 4,
    right: MODAL_H_PADDING,
    minWidth: 220,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
