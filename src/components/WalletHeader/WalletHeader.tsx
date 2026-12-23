import React, { useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  Platform,
  TouchableOpacity,
  type HostInstance,
  type LayoutChangeEvent,
} from 'react-native';
import LinearGradient, { type LinearGradientProps } from 'react-native-linear-gradient';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaSkeleton } from '../AquaSkeleton/AquaSkeleton';
import { AquaBtcPriceChart, type ChartFillGradient } from '../PriceChart/PriceChart';
import { PriceWithSymbol } from '../PriceChart/PriceWithSymbol';
import type { ChartOriginRect } from '../PriceChart';
import { AquaQuickActionsGroup, QuickActionItem } from '../QuickActions/QuickActionsGroup';
import {
  formatTrendLabel,
  type PriceChartData,
  useTranslation,
  useTrendColors,
} from '../../services';

// Match Figma's taller auto-leading without changing shared typography.
const CAPTION_LINE_HEIGHT = 15; // caption1SemiBold @ 12px
const PRICE_LINE_HEIGHT = 24; // h5SemiBold @ 20px

const PRICE_STACK_GAP = spacing.xxs;

const PRICE_BAR_WIDTH = 131;
const PRICE_BAR_HEIGHT = 22;
const DELTA_BAR_WIDTH = 120;
const SKELETON_BAR_GAP = spacing.xs;

const PRICE_TRAILING_INSET = spacing.xl1;
const EXPAND_TAP_AREA = 44;

// iOS uses the axis from Figma's gradientTransform
type GradientAxis = Pick<LinearGradientProps, 'start' | 'end' | 'locations' | 'useAngle' | 'angle'>;

const PRICE_GRADIENT_AXIS: GradientAxis = Platform.select({
  ios: { start: { x: 0.5, y: 0.4956 }, end: { x: 0.5, y: 1.3599 } },
  default: { useAngle: true, angle: 179.73, locations: [0.5, 1.0] },
});

const CHART_RIGHT_MARGIN = 32;

// The chart is bottom-aligned in a taller container that leaves overflow room for the pulse ring.
const CHART_HEIGHT = 67;
const CHART_CONTAINER_HEIGHT = 83;

const CHART_FILL_GRADIENT: ChartFillGradient = {
  from: 0.6348,
  to: 1.2832,
  fromOpacity: 0.3,
  toOpacity: 0.1,
};

export interface AquaWalletHeaderProps {
  currencySymbol?: string;
  priceAmount?: string;
  isSymbolLeading?: boolean;
  priceChartData?: PriceChartData;
  /** Required (not optional): an omitted flag would silently render stale data as fresh. */
  isPriceStale: boolean;
  priceLastRefreshAt?: number;
  showChart?: boolean;
  onSend: () => void;
  onReceive: () => void;
  onScan: () => void;
  /** The origin rect lets the fullscreen modal morph out of the chart; undefined falls back to a fade. */
  onExpand?: (originRect?: ChartOriginRect) => void;
}

export const AquaWalletHeader: React.FC<AquaWalletHeaderProps> = ({
  currencySymbol,
  priceAmount,
  isSymbolLeading = true,
  priceChartData,
  isPriceStale,
  priceLastRefreshAt,
  showChart = false,
  onSend,
  onReceive,
  onScan,
  onExpand,
}) => {
  const { theme } = useAquaTheme();
  const trendColors = useTrendColors();
  const { t } = useTranslation();

  const [chartWidth, setChartWidth] = useState(0);
  const chartContainerRef = useRef<HostInstance>(null);
  const onChartLayout = (e: LayoutChangeEvent) => setChartWidth(e.nativeEvent.layout.width);

  const isSkeletonChart = !priceChartData || isPriceStale;

  const isNegative = priceChartData?.isNegative ?? false;

  const handleExpand = () => {
    const node = chartContainerRef.current;
    if (!node) {
      onExpand?.();
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      onExpand?.(width > 0 && height > 0 ? { x, y, width, height } : undefined);
    });
  };

  const iconColor = theme.colors.textPrimary;
  const quickActions: QuickActionItem[] = [
    {
      label: t('receive'),
      icon: <AquaIcon.arrowDownLeft color={iconColor} size={18} />,
      onTap: onReceive,
    },
    {
      label: t('send'),
      icon: <AquaIcon.arrowUpRight color={iconColor} size={18} />,
      onTap: onSend,
    },
    {
      label: t('scan'),
      icon: <AquaIcon.scan color={iconColor} size={18} />,
      onTap: onScan,
    },
  ];

  const trendText = formatTrendLabel(priceChartData?.trendAmount, priceChartData?.trendPercent);

  const renderPriceDisplay = () => {
    const priceOpacity = priceChartData && isPriceStale ? 0.5 : 1;

    return (
      <View style={styles.priceContent}>
        <AquaText.caption1SemiBold
          text={t('bitcoinPrice')}
          height={CAPTION_LINE_HEIGHT}
          style={{ color: theme.colors.textSecondary }}
        />

        {priceAmount ? (
          /* Prevent Fabric reparenting when opacity changes on iOS. */
          <View collapsable={false} style={{ opacity: priceOpacity, gap: PRICE_STACK_GAP }}>
            <PriceWithSymbol
              Text={AquaText.h5SemiBold}
              text={priceAmount}
              symbol={currencySymbol}
              isSymbolLeading={isSymbolLeading}
              height={PRICE_LINE_HEIGHT}
            />

            {trendText && (
              <AquaText.caption1SemiBold
                text={trendText}
                height={CAPTION_LINE_HEIGHT}
                style={{
                  color: isNegative ? trendColors.down : trendColors.up,
                }}
              />
            )}
          </View>
        ) : (
          <AquaSkeleton.Group>
            <View style={styles.skeletonBars}>
              <AquaSkeleton.Box
                width={PRICE_BAR_WIDTH}
                height={PRICE_BAR_HEIGHT}
                borderRadius={spacing.s}
              />
              <AquaSkeleton.Box
                width={DELTA_BAR_WIDTH}
                height={CAPTION_LINE_HEIGHT}
                borderRadius={spacing.s}
              />
            </View>
          </AquaSkeleton.Group>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={[theme.colors.surfacePrimary, theme.colors.surfaceSecondary]}
        {...PRICE_GRADIENT_AXIS}
        style={styles.card}
      >
        <View style={styles.priceContainer}>{renderPriceDisplay()}</View>

        {showChart && (
          <View
            ref={chartContainerRef}
            style={styles.chartContainer}
            onLayout={onChartLayout}
            collapsable={false}
          >
            {chartWidth > 0 && (
              <AquaBtcPriceChart
                data={priceChartData?.priceChartData}
                isSkeleton={isSkeletonChart}
                outerDotColor={theme.colors.accentBrandTransparent}
                lastRefreshAt={priceLastRefreshAt}
                height={CHART_HEIGHT}
                width={chartWidth}
                rightMargin={CHART_RIGHT_MARGIN}
                fillGradient={
                  isSkeletonChart || priceChartData?.priceChartData?.length
                    ? CHART_FILL_GRADIENT
                    : undefined
                }
              />
            )}
          </View>
        )}

        {onExpand && (
          <TouchableOpacity
            style={[styles.expandButton, isSkeletonChart && styles.expandButtonLoading]}
            onPress={handleExpand}
            disabled={isSkeletonChart}
            activeOpacity={0.7}
          >
            <AquaIcon.cornerBracket color={theme.colors.accentBrand} size={18} />
          </TouchableOpacity>
        )}
      </LinearGradient>

      <View style={[styles.card, { backgroundColor: theme.colors.surfacePrimary }]}>
        <AquaQuickActionsGroup items={quickActions} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: spacing.m1,
  },
  card: {
    borderRadius: spacing.s,
    overflow: 'hidden',
  },
  priceContainer: {
    paddingTop: spacing.m1,
    paddingLeft: spacing.m1,
    paddingRight: PRICE_TRAILING_INSET,
  },
  priceContent: {
    gap: PRICE_STACK_GAP,
  },
  skeletonBars: {
    gap: SKELETON_BAR_GAP,
  },
  chartContainer: {
    height: CHART_CONTAINER_HEIGHT,
    justifyContent: 'flex-end',
    overflow: 'visible',
  },
  expandButton: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: EXPAND_TAP_AREA,
    height: EXPAND_TAP_AREA,
    padding: spacing.xs + spacing.xxs,
    alignItems: 'flex-end',
  },
  expandButtonLoading: {
    opacity: 0.5,
  },
});
