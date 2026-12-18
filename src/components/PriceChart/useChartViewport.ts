import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { Animated } from 'react-native';
import {
  PriceTimeframe,
  useBitcoinPrice,
  usePrewarmBitcoinPrice,
  nextCoarserTimeframe,
  nextFinerTimeframe,
  type PriceChartData,
} from '../../services';
import { useLatestRef } from '../../hooks';
import {
  FULL_VIEWPORT,
  absoluteWindowToViewport,
  reanchorViewport,
  viewportBlankFractions,
  viewportToAbsoluteWindow,
  windowFitsFinerFeed,
  type Viewport,
} from './chartMath';

// ≈1px on a ~500px chart; smaller rAF-coalesced moves are resting-finger tremor.
// The gesture-end flush publishes exact values. Shared with the Y-zoom/Y-pan commit.
export const GESTURE_COMMIT_EPSILON = 0.002;

const CHART_FADE_MS = 300;
const CHART_FADE_DIM = 0.3;
// Above the feed's API_TIMEOUT_MS (4s) so a slow-but-succeeding fetch is
// revealed by the re-anchor at its final position, never by this timer early.
const REVEAL_SAFETY_TIMEOUT_MS = 5000;

// Require 8% overscroll to prevent accidental or chained timeframe swaps.
export const BLANK_SWAP_THRESHOLD = 0.08;

export type FeedSwapDirection = 'coarser' | 'finer';

export interface UseChartViewportParams {
  /** Suspends the feed fetch + prewarm while the modal is closed. */
  visible: boolean;
  /** The user's explicit choice; `activeTimeframe` drifts from it on swaps. */
  selectedTimeframe: PriceTimeframe;
  onFeedSwap: (direction: FeedSwapDirection) => void;
}

export interface ChartViewportApi {
  activeTimeframe: PriceTimeframe;
  activeTimeframeRef: MutableRefObject<PriceTimeframe>;
  priceChartData: PriceChartData | null;
  isPriceStale: boolean;
  hasRefreshFailed: boolean;
  isLoading: boolean;
  refresh: () => Promise<void>;
  /** May extend past [0,1] into blank. */
  viewport: Viewport;
  /** Live viewport for gesture callbacks + the rAF commit. */
  viewportRef: MutableRefObject<Viewport>;
  /** Pinch baseline; re-anchored across a feed swap. */
  savedViewportRef: MutableRefObject<Viewport>;
  setViewport: (v: Viewport) => void;
  /** Publish `viewportRef` → state with the epsilon filter (per-frame commit). */
  commitViewportFromRef: () => void;
  /** Publish `viewportRef` → state exactly (gesture end / interrupt). */
  flushViewportFromRef: () => void;
  chartFadeOpacity: Animated.Value;
  resetViewport: () => void;
}

export function useChartViewport({
  visible,
  selectedTimeframe,
  onFeedSwap,
}: UseChartViewportParams): ChartViewportApi {
  // State/ref twins: gesture callbacks and the swap effects read the refs synchronously.
  const [activeTimeframe, setActiveTimeframeState] = useState<PriceTimeframe>(selectedTimeframe);
  const activeTimeframeRef = useRef<PriceTimeframe>(selectedTimeframe);
  const setActiveTimeframe = useCallback((v: PriceTimeframe) => {
    activeTimeframeRef.current = v;
    setActiveTimeframeState(v);
  }, []);

  // The component stays mounted in WalletTab; without the gate it would poll forever.
  const {
    priceHistory: priceChartData,
    isPriceStale,
    hasRefreshFailed,
    isLoading,
    error,
    refresh,
  } = useBitcoinPrice(activeTimeframe, {
    enabled: visible,
  });
  const priceChartDataRef = useLatestRef(priceChartData);

  // Warming the finer feed is what lets the fine-swap trigger read its cached extent.
  usePrewarmBitcoinPrice(visible ? nextCoarserTimeframe(activeTimeframe) : null);
  const { readCached: readCachedFiner } = usePrewarmBitcoinPrice(
    visible ? nextFinerTimeframe(activeTimeframe) : null,
  );

  const [viewport, setViewportState] = useState<Viewport>(FULL_VIEWPORT);
  const viewportRef = useRef<Viewport>(FULL_VIEWPORT);
  const setViewport = useCallback((v: Viewport) => {
    viewportRef.current = v;
    setViewportState(v);
  }, []);
  const savedViewportRef = useRef<Viewport>(FULL_VIEWPORT);

  // Calendar window to preserve across a swap. Non-null also means "swap in
  // flight": gates both swap effects and holds the fade reveal.
  const pendingWindowRef = useRef<{
    startTs: number;
    endTs: number;
    exact: boolean;
  } | null>(null);

  const chartFadeOpacity = useRef(new Animated.Value(1)).current;
  const prevActiveTimeframeRef = useRef<PriceTimeframe>(selectedTimeframe);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onFeedSwapRef = useRef(onFeedSwap);
  useEffect(() => {
    onFeedSwapRef.current = onFeedSwap;
  }, [onFeedSwap]);

  const startChartReveal = useCallback(() => {
    if (revealTimerRef.current) {
      clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    Animated.timing(chartFadeOpacity, {
      toValue: 1,
      duration: CHART_FADE_MS,
      useNativeDriver: true,
    }).start();
  }, [chartFadeOpacity]);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    };
  }, []);

  const commitViewportFromRef = useCallback(() => {
    setViewportState(prev => {
      const next = viewportRef.current;
      if (prev === next) return prev;
      const span = Math.max(1e-9, prev.end - prev.start);
      if (
        Math.abs(next.start - prev.start) < span * GESTURE_COMMIT_EPSILON &&
        Math.abs(next.end - prev.end) < span * GESTURE_COMMIT_EPSILON
      ) {
        return prev;
      }
      return next;
    });
  }, [setViewportState, viewportRef]);

  const flushViewportFromRef = useCallback(() => {
    setViewportState(viewportRef.current);
  }, [setViewportState, viewportRef]);

  const resetViewport = useCallback(() => {
    setViewport(FULL_VIEWPORT);
    setActiveTimeframe(selectedTimeframe);
    pendingWindowRef.current = null;
    if (revealTimerRef.current) {
      clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    chartFadeOpacity.setValue(1);
  }, [setViewport, setActiveTimeframe, selectedTimeframe, chartFadeOpacity]);

  // Layout effect so the corrected viewport commits before paint and the fade
  // brightens the chart at its final position, not the pre-re-anchor one.
  useLayoutEffect(() => {
    const pending = pendingWindowRef.current;
    if (!pending || !priceChartData) return;
    const dataStart = priceChartData.startTimestamp;
    const dataEnd = priceChartData.endTimestamp;
    if (dataEnd - dataStart <= 0) return;

    const next = pending.exact
      ? absoluteWindowToViewport(pending, dataStart, dataEnd)
      : reanchorViewport(pending, dataStart, dataEnd, priceChartData.priceChartData.length);
    setViewport(next);
    savedViewportRef.current = next;
    pendingWindowRef.current = null;
    startChartReveal();
  }, [
    // Not activeTimeframe: it flips one render before the new data lands, which
    // would re-anchor against the old feed's timestamps.
    priceChartData?.startTimestamp,
    priceChartData?.endTimestamp,
    priceChartData?.priceChartData,
    setViewport,
    startChartReveal,
  ]);

  // Decided on the live refs, not `viewport` state: in either run order with the
  // re-anchor, the refs already reflect the swap, so one drag can't chain two coarsens.
  useEffect(() => {
    if (pendingWindowRef.current) return;
    const vp = viewportRef.current;
    const zoomedOut = vp.end - vp.start > 1 + BLANK_SWAP_THRESHOLD;
    if (!zoomedOut && viewportBlankFractions(vp).left <= BLANK_SWAP_THRESHOLD) return;
    const coarser = nextCoarserTimeframe(activeTimeframeRef.current);
    if (!coarser) return;
    const data = priceChartDataRef.current;
    if (!data) return;
    if (data.endTimestamp - data.startTimestamp <= 0) return;
    pendingWindowRef.current = {
      ...viewportToAbsoluteWindow(vp, data.startTimestamp, data.endTimestamp),
      exact: zoomedOut,
    };
    setActiveTimeframe(coarser);
    onFeedSwapRef.current('coarser');
  }, [viewport, setActiveTimeframe]);

  // Pinch clamps to the data, so there is no blank to measure; trigger on the
  // finer feed's cached extent instead. Same refs-only decision as the coarsen effect.
  useEffect(() => {
    if (pendingWindowRef.current) return;
    const vp = viewportRef.current;
    // Any blank means the user is panning out, not zooming in.
    if (vp.start < 0 || vp.end > 1) return;
    const finer = nextFinerTimeframe(activeTimeframeRef.current);
    if (!finer) return;
    const data = priceChartDataRef.current;
    if (!data) return;
    if (data.endTimestamp - data.startTimestamp <= 0) return;
    const finerData = readCachedFiner();
    if (!finerData) return;
    const window = viewportToAbsoluteWindow(vp, data.startTimestamp, data.endTimestamp);
    if (!windowFitsFinerFeed(window, finerData.startTimestamp, finerData.endTimestamp)) return;
    pendingWindowRef.current = { ...window, exact: false };
    setActiveTimeframe(finer);
    onFeedSwapRef.current('finer');
  }, [viewport, readCachedFiner, setActiveTimeframe]);

  // Dim runs at least one render before the re-anchor's reveal because
  // `setActiveTimeframe` and the new feed's data land in separate renders.
  useEffect(() => {
    if (activeTimeframe === prevActiveTimeframeRef.current) return;
    prevActiveTimeframeRef.current = activeTimeframe;
    chartFadeOpacity.setValue(CHART_FADE_DIM);
    if (pendingWindowRef.current) {
      // Hold dimmed until the re-anchor positions the new feed.
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
      revealTimerRef.current = setTimeout(startChartReveal, REVEAL_SAFETY_TIMEOUT_MS);
    } else {
      startChartReveal();
    }
  }, [activeTimeframe, chartFadeOpacity, startChartReveal]);

  // A failed swap feed never lands, so the re-anchor never reveals. `pendingWindowRef`
  // stays set: a later successful poll still re-anchors, and the one-swap gate holds.
  useEffect(() => {
    if (!error || !pendingWindowRef.current) return;
    startChartReveal();
  }, [error, startChartReveal]);

  return {
    activeTimeframe,
    activeTimeframeRef,
    priceChartData,
    isPriceStale,
    hasRefreshFailed,
    isLoading,
    refresh,
    viewport,
    viewportRef,
    savedViewportRef,
    setViewport,
    commitViewportFromRef,
    flushViewportFromRef,
    chartFadeOpacity,
    resetViewport,
  };
}
