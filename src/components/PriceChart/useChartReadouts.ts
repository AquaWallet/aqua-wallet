import { useCallback, useMemo } from 'react';
import {
  formatTrendLabel,
  formatTrendPercent,
  useTrendColors,
  useUtils,
  type ChartDataItem,
  type PriceChartData,
} from '../../services';
import type { ChartReadoutChipProps } from './ChartReadoutChip';
import type { ChartCrosshair, ChartRangeMeasure } from './PriceChart';
import type { CrosshairPosition } from './useCrosshairFraction';
import type { ChartYAxis } from './useChartYAxis';
import { CHART_RIGHT_MARGIN_PX } from './chartLayout';
import {
  clamp01,
  futureCrosshairPoint,
  priceAtY,
  snapIndex,
  touchYToChartY,
  type Viewport,
} from './chartMath';
import { formatCrosshairLabel } from './PriceChartLabels';

export interface UseChartReadoutsParams {
  crosshair: CrosshairPosition | null;
  rangeMeasure: ChartRangeMeasure | null;
  viewport: Viewport;
  fullData: readonly ChartDataItem[];
  visibleData: readonly ChartDataItem[];
  /** Whole-period fallback for a visible slice too short to trend. */
  periodTrend: Pick<PriceChartData, 'isNegative' | 'trendAmount' | 'trendPercent'> | null;
  /** Blank pan zones at the viewport's edges, as fractions of the viewport. */
  leftBlankFraction: number;
  rightBlankFraction: number;
  yAxis: ChartYAxis | null;
  innerChartHeight: number;
  chartWidth: number;
  isSkeleton: boolean;
  visibleStartTs: number;
  visibleSpanMs: number;
}

/**
 * Everything derived from the crosshair / range-measure overlays: the inner chart's
 * data-area coordinates on one side, the header chip and trend text on the other.
 */
export function useChartReadouts({
  crosshair,
  rangeMeasure,
  viewport,
  fullData,
  visibleData,
  periodTrend,
  leftBlankFraction,
  rightBlankFraction,
  yAxis,
  innerChartHeight,
  chartWidth,
  isSkeleton,
  visibleStartTs,
  visibleSpanMs,
}: UseChartReadoutsParams) {
  const { format } = useUtils();
  const trendColors = useTrendColors();

  const dataLength = fullData.length;
  const viewportSpan = viewport.end - viewport.start;

  // Viewport fraction → data-area fraction; the inner chart treats `xFraction` as a
  // fraction of `chartData.length - 1`. Null when the viewport shows no data.
  const toDataAreaFraction = useCallback(
    (f: number): number | null => {
      const dataAreaSpan = 1 - leftBlankFraction - rightBlankFraction;
      if (dataAreaSpan <= 0) return null;
      return (f - leftBlankFraction) / dataAreaSpan;
    },
    [leftBlankFraction, rightBlankFraction],
  );

  // Blank zones suppress the snapped crosshair; the future zone gets `futureCrosshair` instead.
  const dataAreaCrosshair = useMemo((): ChartCrosshair | null => {
    if (!crosshair || rangeMeasure) return null;
    const dataFraction = toDataAreaFraction(crosshair.xFraction);
    if (dataFraction === null || dataFraction < 0 || dataFraction > 1) return null;
    return { xFraction: dataFraction };
  }, [crosshair, rangeMeasure, toDataAreaFraction]);

  const dataAreaRangeMeasure = useMemo((): ChartRangeMeasure | null => {
    if (!rangeMeasure) return null;
    const aFraction = toDataAreaFraction(rangeMeasure.a.xFraction);
    const bFraction = toDataAreaFraction(rangeMeasure.b.xFraction);
    if (aFraction === null || bFraction === null) return null;
    return { a: { xFraction: clamp01(aFraction) }, b: { xFraction: clamp01(bFraction) } };
  }, [rangeMeasure, toDataAreaFraction]);

  /** > 1 means the finger is past the newest sample, in future time. */
  const crosshairViewportPos = crosshair
    ? viewport.start + crosshair.xFraction * viewportSpan
    : null;

  // Pixel coordinates. Mutually exclusive with `dataAreaCrosshair`, which is null past the data.
  const futureCrosshair = useMemo(() => {
    if (!crosshair || crosshairViewportPos === null || crosshairViewportPos <= 1) return null;
    if (rangeMeasure || isSkeleton || !yAxis) return null;
    return futureCrosshairPoint(
      crosshair.xFraction,
      crosshair.touchY,
      chartWidth,
      CHART_RIGHT_MARGIN_PX,
      innerChartHeight,
    );
  }, [
    crosshair,
    crosshairViewportPos,
    rangeMeasure,
    isSkeleton,
    yAxis,
    chartWidth,
    innerChartHeight,
  ]);

  // Trend follows the visible slice; falls back to the full-period trend when the
  // window is too short to compute one.
  const trend = useMemo(() => {
    if (visibleData.length >= 2) {
      const startY = visibleData[0].y;
      const diff = visibleData[visibleData.length - 1].y - startY;
      const percent = startY === 0 ? 0 : (diff / startY) * 100;
      const isNegative = diff < 0;
      const amount = format.fiat(diff, undefined, {
        abbreviated: true,
        decimalPlaces: 2,
        sign: 'always',
      });
      return {
        text: formatTrendLabel(amount, formatTrendPercent(percent, format.percent, { isNegative })),
        color: isNegative ? trendColors.down : trendColors.up,
      };
    }
    return {
      text: formatTrendLabel(periodTrend?.trendAmount, periodTrend?.trendPercent),
      color: periodTrend?.isNegative ? trendColors.down : trendColors.up,
    };
  }, [visibleData, format, periodTrend, trendColors]);

  // The range measure owns the chip while two fingers are down; the crosshair gets it otherwise.
  const readoutChip = useMemo((): ChartReadoutChipProps | null => {
    if (isSkeleton || dataLength < 2) return null;

    if (rangeMeasure) {
      const toDataPos = (f: number) => clamp01(viewport.start + f * viewportSpan);
      const aPos = toDataPos(rangeMeasure.a.xFraction);
      const bPos = toDataPos(rangeMeasure.b.xFraction);
      const [lo, hi] = aPos <= bPos ? [aPos, bPos] : [bPos, aPos];
      const aPrice = fullData[snapIndex(lo, dataLength)].y;
      const diff = fullData[snapIndex(hi, dataLength)].y - aPrice;
      const isNegative = diff < 0;
      const color = isNegative ? trendColors.down : trendColors.up;
      return {
        primaryText: format.fiat(diff, undefined, { sign: 'always' }),
        primaryColor: color,
        secondaryText: formatTrendPercent(
          aPrice === 0 ? 0 : (diff / aPrice) * 100,
          format.percent,
          { isNegative },
        ),
        secondaryColor: color,
      };
    }

    if (!crosshair || !yAxis || crosshairViewportPos === null || crosshairViewportPos < 0) {
      return null;
    }
    // Past "now" there is no point to snap to: read the price at the finger's height
    // and the time under the finger instead.
    if (crosshairViewportPos > 1) {
      const price = priceAtY(
        touchYToChartY(crosshair.touchY, innerChartHeight),
        innerChartHeight,
        yAxis.minY,
        yAxis.maxY,
      );
      return {
        primaryText: format.fiat(price),
        secondaryText: formatCrosshairLabel(
          visibleStartTs + crosshair.xFraction * visibleSpanMs,
          visibleSpanMs,
        ),
      };
    }
    // The sample's own timestamp, so the label holds still until the marker moves.
    const sample = fullData[snapIndex(crosshairViewportPos, dataLength)];
    return {
      primaryText: format.fiat(sample.y),
      secondaryText: formatCrosshairLabel(sample.ts, visibleSpanMs),
    };
  }, [
    isSkeleton,
    dataLength,
    rangeMeasure,
    crosshair,
    crosshairViewportPos,
    yAxis,
    fullData,
    viewport.start,
    viewportSpan,
    innerChartHeight,
    visibleStartTs,
    visibleSpanMs,
    format,
    trendColors,
  ]);

  return { dataAreaCrosshair, dataAreaRangeMeasure, futureCrosshair, trend, readoutChip };
}
