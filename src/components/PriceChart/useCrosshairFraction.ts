import { useEffect, useRef, useState } from 'react';
import {
  touchXToChartFraction,
  touchXToChartFractionExtended,
  CROSSHAIR_FRACTION_THRESHOLD,
  CROSSHAIR_TOUCH_Y_THRESHOLD_PX,
} from './chartMath';

export interface CrosshairPosition {
  /** Fraction of the chart's data-area width; > 1 = inside the future zone. */
  xFraction: number;
  /** Touch Y in the gesture surface's coordinate space, px from its top. */
  touchY: number;
}

export interface UseCrosshairFractionOptions {
  /** Read from a ref so layout ticks don't rebuild gesture memos. */
  getChartWidth: () => number;
  /** Must match the chart's `rightMargin` prop. */
  rightMargin: number;
  /** Map right-gutter touches to fractions > 1 instead of clamping to 1. */
  extendPastEnd?: boolean;
}

export function useCrosshairFraction({
  getChartWidth,
  rightMargin,
  extendPastEnd = false,
}: UseCrosshairFractionOptions) {
  const [crosshair, setCrosshair] = useState<CrosshairPosition | null>(null);
  // Sentinels guarantee the first write passes the jitter threshold.
  const lastFractionRef = useRef(-1);
  const lastTouchYRef = useRef(-Infinity);
  const pendingRef = useRef<CrosshairPosition | undefined>(undefined);
  const frameRef = useRef<number | null>(null);

  // Exposed so a consumer's gesture-end flush doesn't drop a queued frame.
  const flushPending = () => {
    if (pendingRef.current !== undefined) {
      const next = pendingRef.current;
      pendingRef.current = undefined;
      setCrosshair(next);
    }
  };

  const commitFrame = () => {
    frameRef.current = null;
    flushPending();
  };

  const writeFromX = (x: number, y: number) => {
    const w = getChartWidth();
    if (w === 0) return;
    const f = extendPastEnd
      ? touchXToChartFractionExtended(x, w, rightMargin)
      : touchXToChartFraction(x, w, rightMargin);
    // Jitter threshold, then rAF-coalesce so a drag publishes at most one update per frame.
    if (
      Math.abs(f - lastFractionRef.current) > CROSSHAIR_FRACTION_THRESHOLD ||
      Math.abs(y - lastTouchYRef.current) > CROSSHAIR_TOUCH_Y_THRESHOLD_PX
    ) {
      lastFractionRef.current = f;
      lastTouchYRef.current = y;
      pendingRef.current = { xFraction: f, touchY: y };
      if (frameRef.current === null) {
        frameRef.current = requestAnimationFrame(commitFrame);
      }
    }
  };

  const clear = () => {
    // Drop the queued write first so a pending frame can't resurrect the crosshair.
    pendingRef.current = undefined;
    setCrosshair(null);
    lastFractionRef.current = -1;
    lastTouchYRef.current = -Infinity;
  };

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  return { crosshair, writeFromX, clear, flushPending };
}
