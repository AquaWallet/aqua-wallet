import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { PriceTimeframe, nextCoarserTimeframe } from '../../services';
import { X_AXIS_BAR_HEIGHT, CHART_RIGHT_MARGIN_PX } from './chartLayout';
import type { ChartRangeMeasure } from './PriceChart';
import { BLANK_SWAP_THRESHOLD, type ChartViewportApi } from './useChartViewport';
import type { ChartYAxis } from './useChartYAxis';
import type { useCrosshairFraction } from './useCrosshairFraction';
import {
  clamp01,
  clampViewport,
  clampViewportExtended,
  touchXToChartFraction,
  type Viewport,
} from './chartMath';

// Two-finger hold becomes range measure only after this delay, so pinch wins if the
// fingers move more than RANGE_PINCH_CANCEL_PX first.
const RANGE_ACTIVATION_DELAY_MS = 200;
const RANGE_PINCH_CANCEL_PX = 20;
const RANGE_FRACTION_THRESHOLD = 0.01;

const CROSSHAIR_LONG_PRESS_MS = 200;

const Y_SCALE_EDGE_WIDTH = 48;
const X_SCALE_EDGE_HEIGHT = 36;
// Drag distance for a 2x scale change; larger = less sensitive.
const SCALE_DRAG_PIXELS_PER_DOUBLING = 400;
const Y_ZOOM_MIN = 0.1;
const Y_ZOOM_MAX = 10;
const PINCH_AXIS_MIN_SPREAD_PX = 40;

// Auto-follow caps the span below 1 so the user keeps room to scroll.
export const MAX_FOLLOW_SPAN = 0.85;
const MAX_PINCH_OUT_SPAN = 1 + 2 * BLANK_SWAP_THRESHOLD;

type PanMode = 'yScale' | 'xScale' | 'viewport';
type TouchPoint = { x: number; y: number };

/** Finger separation per axis; `0` on an axis the pinch does not scale. */
const pinchSpread = ([t0, t1]: TouchPoint[]): { dx: number; dy: number } =>
  t0 && t1 ? { dx: Math.abs(t1.x - t0.x), dy: Math.abs(t1.y - t0.y) } : { dx: 0, dy: 0 };

/** The Y-axis half of the gesture surface. Refs and setters only — see the memo's invariant. */
export interface ChartYControls {
  autoFollowRef: MutableRefObject<boolean>;
  axisRef: MutableRefObject<ChartYAxis | null>;
  /** 1 = auto-fit, >1 flattens. */
  zoomRef: MutableRefObject<number>;
  /** Shift of the auto-fit midpoint, in price units. */
  panRef: MutableRefObject<number>;
  /** Publish zoom + pan refs to state with the gesture epsilon (once per frame). */
  commit: () => void;
  /** Publish them exactly (gesture end / interrupt). */
  flush: () => void;
}

export interface UseChartGesturesParams {
  dataLength: number;
  activeTimeframe: PriceTimeframe;
  chartSizeRef: MutableRefObject<{ w: number; h: number }>;
  viewport: ChartViewportApi;
  y: ChartYControls;
  crosshair: Pick<ReturnType<typeof useCrosshairFraction>, 'writeFromX' | 'clear' | 'flushPending'>;
}

/**
 * The composed pinch / pan / crosshair / range-measure gesture, plus the one rAF commit
 * per frame that publishes it: gesture events arrive faster than the display refresh and
 * each sync setState re-renders the whole modal.
 */
export function useChartGestures({
  dataLength,
  activeTimeframe,
  chartSizeRef,
  viewport,
  y,
  crosshair,
}: UseChartGesturesParams) {
  const [rangeMeasure, setRangeMeasure] = useState<ChartRangeMeasure | null>(null);

  const gestureFrameRef = useRef<number | null>(null);
  const pendingRangeMeasureRef = useRef<ChartRangeMeasure | undefined>(undefined);
  const lastRangeFractionsRef = useRef({ a: -1, b: -1 });
  const rangeActiveRef = useRef(false);
  const rangeActivationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rangeInitialDistanceRef = useRef(0);
  const panModeRef = useRef<PanMode>('viewport');
  const savedFocalXRef = useRef(0);
  const pinchTouchesRef = useRef<TouchPoint[]>([]);
  const pinchStartSpreadRef = useRef({ dx: 0, dy: 0 });
  const savedYZoomRef = useRef(1);
  const pinchBaselineRef = useRef<Viewport | null>(null);
  const pinchSwappedRef = useRef(false);
  const pinchTimeframeRef = useRef<PriceTimeframe | null>(null);

  const clearRangeActivationTimer = () => {
    if (rangeActivationTimerRef.current) {
      clearTimeout(rangeActivationTimerRef.current);
      rangeActivationTimerRef.current = null;
    }
  };

  // Drop the queued write first so a pending frame can't resurrect the overlay.
  const clearRangeMeasure = () => {
    rangeActiveRef.current = false;
    pendingRangeMeasureRef.current = undefined;
    setRangeMeasure(null);
    lastRangeFractionsRef.current = { a: -1, b: -1 };
  };

  const flushPendingOverlays = () => {
    crosshair.flushPending();
    if (pendingRangeMeasureRef.current !== undefined) {
      const next = pendingRangeMeasureRef.current;
      pendingRangeMeasureRef.current = undefined;
      setRangeMeasure(next);
    }
  };

  const scheduleGestureCommit = () => {
    if (gestureFrameRef.current !== null) return;
    gestureFrameRef.current = requestAnimationFrame(() => {
      gestureFrameRef.current = null;
      viewport.commitViewportFromRef();
      y.commit();
      flushPendingOverlays();
    });
  };

  // No epsilon here: the rendered chart and the refs must agree after a gesture ends.
  const flushGestureState = () => {
    if (gestureFrameRef.current !== null) {
      cancelAnimationFrame(gestureFrameRef.current);
      gestureFrameRef.current = null;
    }
    viewport.flushViewportFromRef();
    y.flush();
    flushPendingOverlays();
  };

  const setViewportFromGesture = (v: Viewport) => {
    viewport.viewportRef.current = v;
    scheduleGestureCommit();
  };

  useEffect(() => {
    return () => {
      if (gestureFrameRef.current !== null) cancelAnimationFrame(gestureFrameRef.current);
      clearRangeActivationTimer();
    };
  }, []);

  /**
   * Drops both overlays and any pending activation; pair with a viewport reset.
   * Stable by design — every callee touches only refs and stable setters — because the
   * modal's reset effect depends on its identity.
   */
  const clearInteraction = useCallback(() => {
    crosshair.clear();
    clearRangeMeasure();
    clearRangeActivationTimer();
  }, []);

  // INVARIANT: the deps list is deliberately incomplete. Every helper captured here
  // must read mutable state only through refs or stable setters, never from a state
  // variable; a direct state read would be a stale closure no lint rule can see.
  const gesture = useMemo(() => {
    // Min span shows at least N points; the fractional floor stops dense feeds (DAY,
    // WEEK) from zooming past readability, and would block coarse feeds, so they skip it.
    const skipFractionFloor =
      activeTimeframe === PriceTimeframe.MONTH ||
      activeTimeframe === PriceTimeframe.YEAR ||
      activeTimeframe === PriceTimeframe.YTD ||
      activeTimeframe === PriceTimeframe.ALL;
    const minPoints = activeTimeframe === PriceTimeframe.WEEK ? 3 : 5;
    const fractionFloor = skipFractionFloor ? 0 : 0.05;
    const minSpan = dataLength > 1 ? Math.max(minPoints / dataLength, fractionFloor) : 1;

    const clampExtended = (start: number, span: number): Viewport =>
      clampViewportExtended(start, span, minSpan);

    const innerHeight = () => Math.max(0, chartSizeRef.current.h - X_AXIS_BAR_HEIGHT);

    // runOnJS(true) everywhere: the viewport machinery is JS-side (refs, timers, rAF),
    // so workletized callbacks would call remote functions from the UI runtime and throw.
    // The Pinch event only carries a uniform `scale`, so per-axis scaling (time from the
    // horizontal spread, price from the vertical) is derived from the raw touches instead.
    const rememberPinchTouches = (touches: TouchPoint[]) => {
      if (touches.length >= 2) pinchTouchesRef.current = touches.slice(0, 2);
    };

    const pinch = Gesture.Pinch()
      .runOnJS(true)
      .onTouchesDown(e => rememberPinchTouches(e.allTouches))
      .onTouchesMove(e => rememberPinchTouches(e.allTouches))
      .onStart(e => {
        viewport.savedViewportRef.current = viewport.viewportRef.current;
        pinchBaselineRef.current = viewport.savedViewportRef.current;
        pinchSwappedRef.current = false;
        pinchTimeframeRef.current = viewport.activeTimeframeRef.current;
        savedFocalXRef.current = e.focalX;
        savedYZoomRef.current = y.zoomRef.current;
        const { dx, dy } = pinchSpread(pinchTouchesRef.current);
        const scalesPrice = dy > dx && !y.autoFollowRef.current;
        pinchStartSpreadRef.current = {
          dx: !scalesPrice && dx >= PINCH_AXIS_MIN_SPREAD_PX ? dx : 0,
          dy: scalesPrice && dy >= PINCH_AXIS_MIN_SPREAD_PX ? dy : 0,
        };
      })
      .onUpdate(() => {
        const { w: chartW } = chartSizeRef.current;
        if (chartW === 0 || dataLength < 2) return;
        const now = pinchSpread(pinchTouchesRef.current);
        // Rebase the pinch after a timeframe swap to avoid a scale jump
        if (viewport.savedViewportRef.current !== pinchBaselineRef.current) {
          pinchBaselineRef.current = viewport.savedViewportRef.current;
          pinchSwappedRef.current = true;
          if (pinchStartSpreadRef.current.dx > 0 && now.dx > 0) {
            pinchStartSpreadRef.current = { ...pinchStartSpreadRef.current, dx: now.dx };
          }
        }
        const start = pinchStartSpreadRef.current;

        // Prevent Y zoom from clipping the new feed after a swap.
        const yFrozen = viewport.activeTimeframeRef.current !== pinchTimeframeRef.current;
        if (start.dy > 0 && !yFrozen) {
          // Spread fingers -> smaller zoom -> taller curve, same direction as the edge drag.
          const next = savedYZoomRef.current / (now.dy / start.dy);
          y.zoomRef.current = Math.max(Y_ZOOM_MIN, Math.min(Y_ZOOM_MAX, next));
          scheduleGestureCommit();
        }

        if (start.dx > 0) {
          const saved = viewport.savedViewportRef.current;
          const savedSpan = saved.end - saved.start;
          // Start-of-gesture focal, not live `e.focalX`, or the chart slides under a drifting hand.
          const focalClamped = clamp01(savedFocalXRef.current / chartW);
          const focalFraction = saved.start + focalClamped * savedSpan;

          const canPinchOut =
            !pinchSwappedRef.current && nextCoarserTimeframe(activeTimeframe) !== null;
          const maxSpan = y.autoFollowRef.current
            ? MAX_FOLLOW_SPAN
            : canPinchOut
            ? MAX_PINCH_OUT_SPAN
            : 1;
          const newSpan = Math.max(minSpan, Math.min(maxSpan, savedSpan / (now.dx / start.dx)));
          if (newSpan > 1) {
            setViewportFromGesture(clampExtended(-focalClamped * (newSpan - 1), newSpan));
          } else {
            const clamp = pinchSwappedRef.current ? clampExtended : clampViewport;
            setViewportFromGesture(clamp(focalFraction - focalClamped * newSpan, newSpan));
          }
        }
      })
      .onFinalize(() => {
        pinchTouchesRef.current = [];
        flushGestureState();
      });

    const updateRangeFromTouches = (touches: { x: number }[]) => {
      const { w: chartW } = chartSizeRef.current;
      if (touches.length < 2 || chartW === 0) return;
      const t0 = touchXToChartFraction(touches[0].x, chartW, CHART_RIGHT_MARGIN_PX);
      const t1 = touchXToChartFraction(touches[1].x, chartW, CHART_RIGHT_MARGIN_PX);
      const [a, b] = t0 <= t1 ? [t0, t1] : [t1, t0];
      // Jitter threshold, then rAF-coalesce so a drag re-renders at most once per frame.
      if (
        Math.abs(a - lastRangeFractionsRef.current.a) > RANGE_FRACTION_THRESHOLD ||
        Math.abs(b - lastRangeFractionsRef.current.b) > RANGE_FRACTION_THRESHOLD
      ) {
        lastRangeFractionsRef.current = { a, b };
        pendingRangeMeasureRef.current = { a: { xFraction: a }, b: { xFraction: b } };
        scheduleGestureCommit();
      }
    };

    const fingerDistance = (touches: TouchPoint[]): number => {
      if (touches.length < 2) return 0;
      const [t1, t2] = touches;
      return Math.hypot(t1.x - t2.x, t1.y - t2.y);
    };

    const rangeMeasureGesture = Gesture.Manual()
      .runOnJS(true)
      .onTouchesDown((e, state) => {
        if (chartSizeRef.current.w === 0) return;
        if (e.allTouches.length >= 2 && !rangeActiveRef.current) {
          rangeInitialDistanceRef.current = fingerDistance(e.allTouches);
          clearRangeActivationTimer();
          rangeActivationTimerRef.current = setTimeout(() => {
            rangeActivationTimerRef.current = null;
            // If the Race already resolved to pinch, activate() is a no-op on the failed gesture.
            if (!rangeActiveRef.current) {
              rangeActiveRef.current = true;
              state.activate();
            }
          }, RANGE_ACTIVATION_DELAY_MS);
        }
        if (rangeActiveRef.current) {
          updateRangeFromTouches(e.allTouches);
        }
      })
      .onTouchesMove(e => {
        if (rangeActiveRef.current) {
          updateRangeFromTouches(e.allTouches);
          return;
        }
        if (rangeActivationTimerRef.current && e.allTouches.length >= 2) {
          const delta = Math.abs(fingerDistance(e.allTouches) - rangeInitialDistanceRef.current);
          if (delta > RANGE_PINCH_CANCEL_PX) {
            clearRangeActivationTimer();
          }
        }
      })
      .onTouchesUp((e, state) => {
        // `allTouches` still carries the pointer being lifted; only `numberOfTouches` is decremented.
        if (rangeActiveRef.current) {
          if (e.numberOfTouches < 2) {
            clearRangeMeasure();
            state.end();
          } else {
            updateRangeFromTouches(e.allTouches);
          }
          return;
        }
        if (e.numberOfTouches < 2) {
          clearRangeActivationTimer();
        }
      })
      .onTouchesCancelled((_e, state) => {
        clearRangeActivationTimer();
        if (rangeActiveRef.current) {
          clearRangeMeasure();
          state.end();
        }
      });

    // Incremental via .onChange so Race activation latency doesn't jump at finger-down.
    const multiModePan = Gesture.Pan()
      .minPointers(1)
      .maxPointers(1)
      .runOnJS(true)
      .onStart(e => {
        const innerH = innerHeight();
        if (!y.autoFollowRef.current && e.x < Y_SCALE_EDGE_WIDTH) {
          panModeRef.current = 'yScale';
        } else if (innerH > 0 && e.y > innerH - X_SCALE_EDGE_HEIGHT && e.y < innerH) {
          panModeRef.current = 'xScale';
        } else {
          panModeRef.current = 'viewport';
        }
      })
      .onChange(e => {
        const { w: chartW } = chartSizeRef.current;
        if (chartW === 0 || dataLength < 2) return;
        switch (panModeRef.current) {
          case 'yScale': {
            const factor = Math.pow(2, -e.changeY / SCALE_DRAG_PIXELS_PER_DOUBLING);
            const next = y.zoomRef.current * factor;
            y.zoomRef.current = Math.max(Y_ZOOM_MIN, Math.min(Y_ZOOM_MAX, next));
            scheduleGestureCommit();
            return;
          }
          case 'xScale': {
            const current = viewport.viewportRef.current;
            const span = current.end - current.start;
            const factor = Math.pow(2, -e.changeX / SCALE_DRAG_PIXELS_PER_DOUBLING);
            let newSpan = span * factor;
            const mid = (current.start + current.end) / 2;
            if (y.autoFollowRef.current) {
              newSpan = Math.max(minSpan, Math.min(MAX_FOLLOW_SPAN, newSpan));
            }
            setViewportFromGesture(clampExtended(mid - newSpan / 2, newSpan));
            return;
          }
          case 'viewport': {
            const innerH = innerHeight();
            // Hard floor at minY = 0: drag past it is discarded, no elastic band.
            if (!y.autoFollowRef.current && y.axisRef.current && innerH > 0) {
              const axis = y.axisRef.current;
              const priceDelta = -(e.changeY / innerH) * axis.yRange;
              y.panRef.current = Math.max(axis.yPanFloor, y.panRef.current - priceDelta);
              scheduleGestureCommit();
            }

            const dx = e.changeX;
            if (dx === 0) return;

            // Overscroll into blank space is what triggers the coarsen feed swap.
            const current = viewport.viewportRef.current;
            const span = current.end - current.start;
            const deltaFraction = -(dx / chartW) * span;
            setViewportFromGesture(clampExtended(current.start + deltaFraction, span));
            return;
          }
        }
      })
      .onFinalize(() => flushGestureState());

    const crosshairPan = Gesture.Pan()
      .minPointers(1)
      .maxPointers(1)
      .activateAfterLongPress(CROSSHAIR_LONG_PRESS_MS)
      .runOnJS(true)
      .onStart(e => crosshair.writeFromX(e.x, e.y))
      .onUpdate(e => crosshair.writeFromX(e.x, e.y))
      .onFinalize(() => crosshair.clear());

    // Simultaneous so a 1-finger pan hands off to a 2-finger gesture when the second
    // finger lands (maxPointers(1) fails the 1-finger side). No tap-to-reset gesture:
    // it would also fire on taps that land on the pointerEvents="none" axis pills.
    return Gesture.Simultaneous(
      Gesture.Race(pinch, rangeMeasureGesture),
      Gesture.Race(crosshairPan, multiModePan),
    );
  }, [dataLength, activeTimeframe]);

  return { gesture, rangeMeasure, clearInteraction };
}
