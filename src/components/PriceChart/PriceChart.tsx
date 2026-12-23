import React, { useMemo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Path, Defs, LinearGradient, Stop, Circle, Line, Rect } from 'react-native-svg';
import { useIsScreenVisible } from '../../hooks';
import { AquaPrimitiveColors } from '../../theme/colors';
import { FORCE_LTR_VIEW_STYLE } from '../../theme/rtl';
import { useAquaTheme } from '../../theme/theme';
import { PRICE_REFRESH_INTERVAL_MS } from '../../services';
import type { ChartDataItem } from '../../services/price/types';
import {
  computeYRange,
  pathPointIndices,
  priceToY,
  roundPathCoord,
  snapIndex,
  yScaleFor,
} from './chartMath';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface ChartCrosshair {
  xFraction: number;
}

export interface ChartRangeMeasure {
  a: { xFraction: number };
  b: { xFraction: number };
}

export interface ChartFillGradient {
  from: number;
  to: number;
  fromOpacity: number;
  toOpacity: number;
}

export interface AquaBtcPriceChartProps {
  data?: readonly ChartDataItem[];
  isSkeleton?: boolean;
  outerDotColor?: string;
  height?: number;
  width?: number;
  showGridLines?: boolean;
  /** 0 = bottom, 1 = top. */
  horizontalGridFractions?: number[];
  /** Fractions of `chartWidth - rightMargin`, the X-axis labels' coordinate space. */
  verticalGridFractions?: number[];
  gridLineColor?: string;
  showLastPriceLine?: boolean;
  lastPriceLineColor?: string;
  /** Pins the last-price line to the live price when the visible slice does not include it. */
  lastPriceY?: number;
  crosshair?: ChartCrosshair | null;
  crosshairColor?: string;
  /** SVG pixel coordinates, not fractions: there is no data point to snap to past "now". */
  futureCrosshair?: { x: number; y: number } | null;
  rangeMeasure?: ChartRangeMeasure | null;
  rangeMeasureColor?: string;
  /** Both must be set to replace the auto-fit Y range. */
  yMin?: number;
  yMax?: number;
  /** Actual fetch timestamp used to synchronize the pulse with the next refresh. */
  lastRefreshAt?: number;
  /** Cadence the pulse burst leads into; defaults to the price service's refresh interval. */
  refreshIntervalMs?: number;
  /**
   * Gutter for the trailing dot; the SVG stays `chartWidth` wide. A caller that
   * maps touches to fractions must pass the same value to `touchXToChartFraction`.
   */
  rightMargin?: number;
  /** Negative when the slice starts before the window: the curve overflows the left edge to stay time-aligned. */
  leftBlankFraction?: number;
  /** Negative when the slice ends after the window; the trailing dot is hidden then. */
  rightBlankFraction?: number;
  /** `x0`/`x1` share `verticalGridFractions`' coordinate space. */
  backgroundBands?: readonly { x0: number; x1: number }[];
  backgroundBandColor?: string;
  /** Solid period boundaries (day/week), in `verticalGridFractions`' coordinate space. */
  separatorFractions?: readonly number[];
  separatorColor?: string;
  /** Defaults to a fade over the filled area's own bounds, peak to bottom. */
  fillGradient?: ChartFillGradient;
}

const DEFAULT_CHART_HEIGHT = 67;
const SKELETON_PRICE = 100000.0;
const SKELETON_ITEMS_COUNT = 31;

const NORMAL_PULSE_MS = 1500;
const FAST_PULSE_MS = 600;
const FAST_PULSE_COUNT = 5;
const FAST_BURST_TOTAL_MS = FAST_PULSE_COUNT * FAST_PULSE_MS;

const PULSE_MIN_RADIUS = 4;
const PULSE_MAX_RADIUS = 8;
const DEFAULT_RIGHT_MARGIN = PULSE_MAX_RADIUS; // so the pulse never clips the right edge

// Below the range-measure Rect's 0.1 so bands read as shading, not selection.
const BAND_FILL_OPACITY = 0.06;
// Solid but faint: a boundary marker, not a grid line competing with the curve.
const SEPARATOR_OPACITY = 0.35;

// Looser than the overlays' "3 3" so the grid recedes behind them.
const GRID_DASH = '4 4';
const GRID_OPACITY = 0.5;

const SKELETON_DATA: readonly ChartDataItem[] = Array.from(
  { length: SKELETON_ITEMS_COUNT },
  (_, index) => ({ x: index, y: SKELETON_PRICE, ts: 0 }),
);

const MARKER_DOT_RADIUS = 5;

// react-native-svg (Android) redraws a whole <Svg> into a fresh bitmap whenever any child
// changes, so the parts that move at gesture or animation rate get their own layers and
// leave the curve's bitmap alone. The dot layer is just big enough for the full pulse.
const DOT_LAYER_HALF = PULSE_MAX_RADIUS + 1;
const DOT_LAYER_SIZE = DOT_LAYER_HALF * 2;

interface DashedLineProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  dash?: string;
  opacity?: number;
}

const DashedLine: React.FC<DashedLineProps> = ({
  x1,
  y1,
  x2,
  y2,
  color,
  dash = '3 3',
  opacity = 0.7,
}) => (
  <Line
    x1={x1}
    y1={y1}
    x2={x2}
    y2={y2}
    stroke={color}
    strokeWidth={1}
    strokeDasharray={dash}
    strokeOpacity={opacity}
  />
);

const MarkerDot: React.FC<{ x: number; y: number; color: string }> = ({ x, y, color }) => (
  <Circle
    cx={x}
    cy={y}
    r={MARKER_DOT_RADIUS}
    fill={color}
    stroke={AquaPrimitiveColors.white}
    strokeWidth={2}
  />
);

// `horizontalTo` is the chart's right edge for a snapped crosshair, but the finger's
// own x in the future zone: past the data the line has nothing to reach towards.
const CrosshairMarks: React.FC<{
  x: number;
  y: number;
  height: number;
  horizontalTo: number;
  color: string;
}> = ({ x, y, height, horizontalTo, color }) => (
  <>
    <DashedLine x1={x} y1={0} x2={x} y2={height} color={color} />
    <DashedLine x1={0} y1={y} x2={horizontalTo} y2={y} color={color} />
    <MarkerDot x={x} y={y} color={color} />
  </>
);

const generatePath = (
  points: readonly ChartDataItem[],
  startX: number,
  width: number,
  height: number,
  minY: number,
  maxY: number,
): string => {
  if (points.length === 0) return '';

  const scaleX = width / (points.length - 1 || 1);
  const scaleY = yScaleFor(height, minY, maxY);

  const indices = pathPointIndices(points, startX, scaleX);

  let path = '';
  let prevX = 0;
  let prevY = 0;
  for (let k = 0; k < indices.length; k++) {
    const index = indices[k];
    const x = roundPathCoord(startX + index * scaleX);
    const y = roundPathCoord(priceToY(points[index].y, height, minY, scaleY));

    if (k === 0) {
      path += `M ${x} ${y}`;
    } else {
      const cpX = roundPathCoord((prevX + x) / 2);
      path += ` Q ${cpX} ${prevY}, ${x} ${y}`;
    }
    prevX = x;
    prevY = y;
  }

  return path;
};

const generateAreaPath = (
  linePath: string,
  startX: number,
  endX: number,
  height: number,
): string => {
  if (!linePath) return '';
  return `${linePath} L ${endX} ${height} L ${startX} ${height} Z`;
};

export const AquaBtcPriceChart: React.FC<AquaBtcPriceChartProps> = ({
  data,
  isSkeleton = false,
  outerDotColor,
  height = DEFAULT_CHART_HEIGHT,
  width: propWidth,
  showGridLines = false,
  horizontalGridFractions,
  verticalGridFractions,
  gridLineColor,
  showLastPriceLine = false,
  lastPriceLineColor,
  lastPriceY,
  crosshair = null,
  crosshairColor,
  futureCrosshair = null,
  rangeMeasure = null,
  rangeMeasureColor,
  yMin: yMinOverride,
  yMax: yMaxOverride,
  lastRefreshAt,
  refreshIntervalMs = PRICE_REFRESH_INTERVAL_MS,
  rightMargin = DEFAULT_RIGHT_MARGIN,
  leftBlankFraction = 0,
  rightBlankFraction = 0,
  backgroundBands,
  backgroundBandColor,
  separatorFractions,
  separatorColor,
  fillGradient,
}) => {
  const { theme } = useAquaTheme();
  const { width: screenWidth } = useWindowDimensions();
  const chartWidth = propWidth ?? screenWidth - 64;
  const effectiveWidth = Math.max(0, chartWidth - rightMargin);
  const lbf = Math.min(1, leftBlankFraction);
  const rbf = Math.min(1, rightBlankFraction);
  const dataStartX = lbf * effectiveWidth;
  const dataAreaWidth = Math.max(0, (1 - lbf - rbf) * effectiveWidth);
  const lastPointOnScreen = rbf >= 0;

  const chartData = !data || data.length === 0 ? SKELETON_DATA : data;

  const { minY, maxY } = useMemo(() => {
    if (yMinOverride !== undefined && yMaxOverride !== undefined) {
      return { minY: yMinOverride, maxY: yMaxOverride };
    }

    if (!data || data.length === 0) {
      return { minY: 0, maxY: SKELETON_PRICE * 2 };
    }

    return computeYRange(chartData);
  }, [chartData, data, yMinOverride, yMaxOverride]);

  // Kept separate from the overlay memos: overlay moves arrive at gesture rate
  // and must not rebuild the O(n) path strings.
  const { linePath, areaPath, lastPoint, scaleX, scaleY, horizontalGridLines, verticalGridLines } =
    useMemo(() => {
      const line = generatePath(chartData, dataStartX, dataAreaWidth, height, minY, maxY);
      const area = generateAreaPath(line, dataStartX, dataStartX + dataAreaWidth, height);

      const last = chartData[chartData.length - 1];
      const sx = dataAreaWidth / (chartData.length - 1 || 1);
      const sy = yScaleFor(height, minY, maxY);
      const x = dataStartX + (chartData.length - 1) * sx;
      const y = priceToY(last.y, height, minY, sy);

      const hasData = !isSkeleton && !!data && data.length > 0;

      const hLines: number[] = [];
      if (showGridLines && hasData && horizontalGridFractions) {
        for (const f of horizontalGridFractions) hLines.push(height - f * height);
      }
      const vLines: number[] = [];
      if (showGridLines && hasData && verticalGridFractions) {
        // Fractions of effectiveWidth, not the data area, so they stay aligned with the X-axis labels.
        for (const f of verticalGridFractions) vLines.push(f * effectiveWidth);
      }

      return {
        linePath: line,
        areaPath: area,
        lastPoint: { x, y },
        scaleX: sx,
        scaleY: sy,
        horizontalGridLines: hLines,
        verticalGridLines: vLines,
      };
    }, [
      chartData,
      dataStartX,
      dataAreaWidth,
      effectiveWidth,
      height,
      minY,
      maxY,
      showGridLines,
      isSkeleton,
      data,
      horizontalGridFractions,
      verticalGridFractions,
    ]);

  const pointAtFraction = (f: number): { x: number; y: number } => {
    const idx = snapIndex(f, chartData.length);
    return {
      x: dataStartX + idx * scaleX,
      y: priceToY(chartData[idx].y, height, minY, scaleY),
    };
  };

  const crosshairGeom = useMemo(() => {
    if (!crosshair || isSkeleton || !data || data.length <= 1) return null;
    return pointAtFraction(crosshair.xFraction);
  }, [crosshair, isSkeleton, chartData, dataStartX, scaleX, scaleY, height, minY]);

  const rangeGeom = useMemo(() => {
    if (!rangeMeasure || isSkeleton || !data || data.length <= 1) return null;
    const aPt = pointAtFraction(rangeMeasure.a.xFraction);
    const bPt = pointAtFraction(rangeMeasure.b.xFraction);
    const [left, right] = aPt.x <= bPt.x ? [aPt, bPt] : [bPt, aPt];
    return { aX: left.x, aY: left.y, bX: right.x, bY: right.y };
  }, [rangeMeasure, isSkeleton, chartData, dataStartX, scaleX, scaleY, height, minY]);

  const lineColor = isSkeleton ? theme.colors.surfaceTertiary : AquaPrimitiveColors.aquaBlue300;
  const fillFrom = isSkeleton
    ? { color: theme.colors.surfaceSecondary, opacity: 1 }
    : { color: AquaPrimitiveColors.aquaBlue300, opacity: fillGradient?.fromOpacity ?? 0.427 };
  const fillTo = isSkeleton
    ? { color: theme.colors.surfacePrimary, opacity: 1 }
    : { color: AquaPrimitiveColors.aquaBlue300, opacity: fillGradient?.toOpacity ?? 0.06 };
  const fillGeometry = fillGradient
    ? {
        gradientUnits: 'userSpaceOnUse' as const,
        y1: fillGradient.from * height,
        y2: fillGradient.to * height,
      }
    : { y1: '0%', y2: '100%' };
  const resolvedGridColor = gridLineColor ?? AquaPrimitiveColors.gray200;
  const resolvedCrosshairColor = crosshairColor ?? AquaPrimitiveColors.aquaBlue300;
  const resolvedLastPriceColor = lastPriceLineColor ?? AquaPrimitiveColors.aquaBlue300;
  const resolvedRangeColor = rangeMeasureColor ?? AquaPrimitiveColors.aquaBlue300;

  const hasRenderableData = !!data && data.length > 0;
  const showPulse =
    !isSkeleton &&
    hasRenderableData &&
    !!outerDotColor &&
    !crosshairGeom &&
    !futureCrosshair &&
    !rangeGeom;

  const pulseRadius = useRef(new Animated.Value(PULSE_MIN_RADIUS)).current;
  const pulseOpacity = useRef(new Animated.Value(1)).current;
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const speedUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(false);
  const phaseRef = useRef<'normal' | 'fast'>('normal');
  const fastCountRef = useRef(0);

  const isScreenVisible = useIsScreenVisible();

  // Keyed on lastRefreshAt, not data, so poll ticks don't reset the burst.
  // Restart the animation when the pulse becomes visible again.
  useEffect(() => {
    if (!showPulse || !isScreenVisible) {
      pulseRadius.setValue(PULSE_MIN_RADIUS);
      pulseOpacity.setValue(0);
      return;
    }

    activeRef.current = true;
    phaseRef.current = 'normal';
    fastCountRef.current = 0;

    const runOneCycle = (): void => {
      if (!activeRef.current) return;

      const isFastCycle = phaseRef.current === 'fast';
      const duration = isFastCycle ? FAST_PULSE_MS : NORMAL_PULSE_MS;

      pulseRadius.setValue(PULSE_MIN_RADIUS);
      pulseOpacity.setValue(1);

      // react-native-svg attribute animations can't use the native driver.
      const anim = Animated.parallel([
        Animated.timing(pulseRadius, {
          toValue: PULSE_MAX_RADIUS,
          duration,
          easing: Easing.out(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(pulseOpacity, {
          toValue: 0,
          duration,
          easing: Easing.in(Easing.ease),
          useNativeDriver: false,
        }),
      ]);

      animationRef.current = anim;
      anim.start(({ finished }) => {
        if (!finished || !activeRef.current) return;

        if (isFastCycle) {
          fastCountRef.current -= 1;
          if (fastCountRef.current <= 0) {
            phaseRef.current = 'normal';
          }
        }

        runOneCycle();
      });
    };

    if (speedUpTimerRef.current) {
      clearTimeout(speedUpTimerRef.current);
      speedUpTimerRef.current = null;
    }

    // Measured from lastRefreshAt: the effect also re-runs when the ring comes back.
    const msToRefresh =
      lastRefreshAt === undefined ? 0 : lastRefreshAt + refreshIntervalMs - Date.now();
    const speedUpDelayMs = msToRefresh - FAST_BURST_TOTAL_MS;
    if (speedUpDelayMs > 0) {
      speedUpTimerRef.current = setTimeout(() => {
        phaseRef.current = 'fast';
        fastCountRef.current = FAST_PULSE_COUNT;
      }, speedUpDelayMs);
    } else if (msToRefresh > 0) {
      phaseRef.current = 'fast';
      fastCountRef.current = Math.ceil(msToRefresh / FAST_PULSE_MS);
    }

    runOneCycle();

    return () => {
      activeRef.current = false;
      animationRef.current?.stop();
      animationRef.current = null;
      if (speedUpTimerRef.current) {
        clearTimeout(speedUpTimerRef.current);
        speedUpTimerRef.current = null;
      }
    };
  }, [showPulse, isScreenVisible, lastRefreshAt, refreshIntervalMs, pulseRadius, pulseOpacity]);

  const showLastPrice = showLastPriceLine && !isSkeleton;
  const showFutureCrosshair =
    !!futureCrosshair && !crosshairGeom && !rangeGeom && !isSkeleton && hasRenderableData;
  const hasOverlay = !!rangeGeom || !!crosshairGeom || showFutureCrosshair;
  // `hasRenderableData` matters when the caller pans fully past its data (data=undefined,
  // isSkeleton false): the fallback skeleton series collapses to a 0px-wide area, but its
  // dot would still show at the chart edge.
  const showDot =
    !isSkeleton && hasRenderableData && lastPointOnScreen && !crosshairGeom && !rangeGeom;

  // The dot layer is placed with `left` at the curve's x. Under an RTL root React Native swaps
  // `left` to the right edge while the Svg curve never mirrors, so the dot would leave the curve.
  return (
    <View style={[FORCE_LTR_VIEW_STYLE, { height, overflow: 'visible' }]}>
      <Svg width={chartWidth} height={height} style={{ overflow: 'visible' }}>
        <Defs>
          <LinearGradient id="gradient" x1={0} x2={0} {...fillGeometry}>
            <Stop offset="0" stopColor={fillFrom.color} stopOpacity={fillFrom.opacity} />
            <Stop offset="1" stopColor={fillTo.color} stopOpacity={fillTo.opacity} />
          </LinearGradient>
        </Defs>

        {/* First, so the calendar bands sit behind the grid, fill and curve. */}
        {backgroundBands &&
          backgroundBandColor &&
          backgroundBands.map((b, i) => (
            <Rect
              key={`band-${i}`}
              x={b.x0 * effectiveWidth}
              y={0}
              width={(b.x1 - b.x0) * effectiveWidth}
              height={height}
              fill={backgroundBandColor}
              fillOpacity={BAND_FILL_OPACITY}
            />
          ))}

        {separatorFractions &&
          separatorColor &&
          separatorFractions.map((f, i) => (
            <Line
              key={`sep-${i}`}
              x1={f * effectiveWidth}
              y1={0}
              x2={f * effectiveWidth}
              y2={height}
              stroke={separatorColor}
              strokeWidth={1}
              strokeOpacity={SEPARATOR_OPACITY}
            />
          ))}

        {/* Horizontal grid lines — stop at `effectiveWidth` so the trailing
            gutter (e.g. modal's 16px present-time margin) stays empty. */}
        {horizontalGridLines.map((y, i) => (
          <DashedLine
            key={`h-${i}`}
            x1={0}
            y1={y}
            x2={effectiveWidth}
            y2={y}
            color={resolvedGridColor}
            dash={GRID_DASH}
            opacity={GRID_OPACITY}
          />
        ))}

        {verticalGridLines.map((x, i) => (
          <DashedLine
            key={`v-${i}`}
            x1={x}
            y1={0}
            x2={x}
            y2={height}
            color={resolvedGridColor}
            dash={GRID_DASH}
            opacity={GRID_OPACITY}
          />
        ))}

        <Path d={areaPath} fill="url(#gradient)" />

        <Path d={linePath} stroke={lineColor} strokeWidth={2} fill="none" strokeLinecap="round" />

        {/* In the base layer, not the overlay: it moves only with the Y range or the data,
            which redraw this layer anyway. `lastPriceY` tracks the absolute global last
            price; without it the line follows the visible slice's last point while panning. */}
        {showLastPrice && (
          <DashedLine
            x1={0}
            y1={lastPriceY ?? lastPoint.y}
            x2={effectiveWidth}
            y2={lastPriceY ?? lastPoint.y}
            color={resolvedLastPriceColor}
            dash="3 4"
            opacity={0.8}
          />
        )}
      </Svg>

      {hasOverlay && (
        <Svg width={chartWidth} height={height} style={styles.layer} pointerEvents="none">
          {rangeGeom && (
            <>
              <Rect
                x={Math.min(rangeGeom.aX, rangeGeom.bX)}
                y={0}
                width={Math.abs(rangeGeom.bX - rangeGeom.aX)}
                height={height}
                fill={resolvedRangeColor}
                fillOpacity={0.1}
              />
              <DashedLine
                x1={rangeGeom.aX}
                y1={0}
                x2={rangeGeom.aX}
                y2={height}
                color={resolvedRangeColor}
                opacity={0.8}
              />
              <DashedLine
                x1={rangeGeom.bX}
                y1={0}
                x2={rangeGeom.bX}
                y2={height}
                color={resolvedRangeColor}
                opacity={0.8}
              />
              <MarkerDot x={rangeGeom.aX} y={rangeGeom.aY} color={resolvedRangeColor} />
              <MarkerDot x={rangeGeom.bX} y={rangeGeom.bY} color={resolvedRangeColor} />
            </>
          )}

          {crosshairGeom && (
            <CrosshairMarks
              x={crosshairGeom.x}
              y={crosshairGeom.y}
              height={height}
              horizontalTo={effectiveWidth}
              color={resolvedCrosshairColor}
            />
          )}

          {/* The future-zone horizontal line's height IS the price the caller reads out. */}
          {showFutureCrosshair && futureCrosshair && (
            <CrosshairMarks
              x={futureCrosshair.x}
              y={futureCrosshair.y}
              height={height}
              horizontalTo={futureCrosshair.x}
              color={resolvedCrosshairColor}
            />
          )}
        </Svg>
      )}

      {(showPulse || showDot) && (
        <Svg
          width={DOT_LAYER_SIZE}
          height={DOT_LAYER_SIZE}
          style={[
            styles.layer,
            { left: lastPoint.x - DOT_LAYER_HALF, top: lastPoint.y - DOT_LAYER_HALF },
          ]}
          pointerEvents="none"
        >
          {showPulse && (
            <AnimatedCircle
              cx={DOT_LAYER_HALF}
              cy={DOT_LAYER_HALF}
              r={pulseRadius}
              fill={outerDotColor}
              opacity={pulseOpacity}
            />
          )}
          {showDot && (
            <Circle
              cx={DOT_LAYER_HALF}
              cy={DOT_LAYER_HALF}
              r={3}
              fill={AquaPrimitiveColors.aquaBlue300}
            />
          )}
        </Svg>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'visible',
  },
});
