import { useMemo } from 'react';
import type { ChartDataItem, useUtils } from '../../services';
import { useLatestRef } from '../../hooks';
import {
  Y_LABEL_MIN_DECIMALS,
  computeYRange,
  pickYLabelDecimals,
  priceToY,
  yScaleFor,
} from './chartMath';

// Edge margin keeps the outer labels clear of the chart top and the X-axis pills.
const Y_LABEL_COUNT = 6;
const Y_LABEL_EDGE_MARGIN = 0.1;
export const Y_LABEL_FRACTIONS = Array.from({ length: Y_LABEL_COUNT }, (_, i) => {
  const t = i / (Y_LABEL_COUNT - 1);
  return Y_LABEL_EDGE_MARGIN + t * (1 - 2 * Y_LABEL_EDGE_MARGIN);
});

export interface YExtent {
  minY: number;
  maxY: number;
}

export interface ChartYAxis {
  minY: number;
  maxY: number;
  yRange: number;
  scaleY: number;
  priceToPixel: (price: number) => number;
  /** Smallest yPanOffset that still keeps minY >= 0. */
  yPanFloor: number;
}

export interface UseChartYAxisParams {
  fullData: readonly ChartDataItem[];
  visibleData: readonly ChartDataItem[];
  autoFollow: boolean;
  swapExtent: YExtent | null;
  /** 1 = auto-fit; >1 expands the range (chart flattens); <1 shrinks it. */
  yZoom: number;
  /** Shift of the auto-fit midpoint, in price units. */
  yPanOffset: number;
  innerChartHeight: number;
  isLoading: boolean;
  format: ReturnType<typeof useUtils>['format'];
}

export function useChartYAxis({
  fullData,
  visibleData,
  autoFollow,
  swapExtent,
  yZoom,
  yPanOffset,
  innerChartHeight,
  isLoading,
  format,
}: UseChartYAxisParams) {
  // Keep the Y-axis stable during panning. After a feed swap,
  // expand the carried range only when visible prices exceed it.
  const carriesSwapExtent = !autoFollow && swapExtent !== null;
  const yExtentSource = autoFollow || carriesSwapExtent ? visibleData : fullData;
  const sourceExtent = useMemo(() => {
    if (yExtentSource.length < 1) return null;
    return computeYRange(yExtentSource);
  }, [yExtentSource]);
  const yExtent = useMemo((): YExtent | null => {
    if (!carriesSwapExtent) return sourceExtent;
    if (!sourceExtent) return swapExtent;
    return {
      minY: Math.min(swapExtent.minY, sourceExtent.minY),
      maxY: Math.max(swapExtent.maxY, sourceExtent.maxY),
    };
  }, [carriesSwapExtent, swapExtent, sourceExtent]);

  const yAxis = useMemo((): ChartYAxis | null => {
    if (!yExtent || innerChartHeight === 0 || isLoading) return null;

    const { minY: autoMin, maxY: autoMax } = yExtent;
    const rawMid = (autoMin + autoMax) / 2;
    const effectiveZoom = autoFollow ? 1 : yZoom;
    const halfRange = ((autoMax - autoMin) / 2) * effectiveZoom;
    const yPanFloor = halfRange - rawMid;
    // yPanOffset can be momentarily stale after a yZoom change, so re-clamp at render.
    const effectiveOffset = autoFollow ? 0 : Math.max(yPanOffset, yPanFloor);
    const mid = rawMid + effectiveOffset;
    const minY = mid - halfRange;
    const maxY = mid + halfRange;
    const yRange = maxY - minY;
    const scaleY = yScaleFor(innerChartHeight, minY, maxY);
    const priceToPixel = (price: number) => priceToY(price, innerChartHeight, minY, scaleY);

    return { minY, maxY, yRange, scaleY, priceToPixel, yPanFloor };
  }, [yExtent, autoFollow, innerChartHeight, isLoading, yZoom, yPanOffset]);

  const yAxisRef = useLatestRef(yAxis);

  const { yLabels, yLabelDecimals, yPixelPositions, globalLastPriceY, globalLastPrice } =
    useMemo(() => {
      if (!yAxis || fullData.length < 1) {
        return {
          yLabels: [] as string[],
          yLabelDecimals: Y_LABEL_MIN_DECIMALS,
          yPixelPositions: [] as number[],
          globalLastPriceY: 0,
          globalLastPrice: 0,
        };
      }
      const prices = Y_LABEL_FRACTIONS.map(f => yAxis.minY + yAxis.yRange * f);
      const label = (price: number, decimalPlaces: number) =>
        format.fiat(price, undefined, { abbreviated: true, decimalPlaces });
      const decimals = pickYLabelDecimals(prices, label);
      // Pinned to the global latest point so horizontal pan never moves the last-price line.
      const last = fullData[fullData.length - 1];
      return {
        yLabels: prices.map(price => label(price, decimals)),
        yLabelDecimals: decimals,
        yPixelPositions: prices.map(price => yAxis.priceToPixel(price)),
        globalLastPriceY: yAxis.priceToPixel(last.y),
        globalLastPrice: last.y,
      };
    }, [yAxis, fullData, format]);

  return {
    yAxis,
    yAxisRef,
    yLabels,
    yLabelDecimals,
    yPixelPositions,
    globalLastPriceY,
    globalLastPrice,
  };
}
