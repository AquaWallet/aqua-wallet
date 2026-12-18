import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  StyleSheet,
  type FlatList,
  type FlatListProps,
  type LayoutChangeEvent,
  type ScrollViewProps,
  type StyleProp,
  View,
  type ViewStyle,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
  type LegacyPanGesture,
} from 'react-native-gesture-handler';
import LottieView from 'lottie-react-native';
import Animated, {
  Easing,
  Extrapolation,
  cancelAnimation,
  interpolate,
  runOnJS,
  runOnUI,
  scrollTo,
  useAnimatedProps,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedRef,
  type FlatListPropsWithLayout,
  type ScrollEvent,
  type SharedValue,
} from 'react-native-reanimated';

import { dropletRefresh } from '../../assets/animations';
import { useAquaTheme } from '../../theme/theme';

/** What `scrollTo` accepts a ref to (a ScrollView, a FlatList): reanimated does not export it. */
type ScrollTarget = Parameters<typeof scrollTo>[0] extends AnimatedRef<infer T> ? T : never;

const AnimatedLottieView = Animated.createAnimatedComponent(LottieView);

const source = dropletRefresh();

interface PhaseTiming {
  from: number;
  to: number;
  durationMs: number;
}

const readPhase = (name: string): PhaseTiming => {
  const markers = (source.markers ?? []) as { tm: number; cm: string; dr: number }[];
  const marker = markers.find(candidate => candidate.cm === name);
  if (!marker) {
    throw new Error(`droplet_refresh.json is missing the "${name}" marker`);
  }
  const totalFrames = source.op - source.ip;
  return {
    from: (marker.tm - source.ip) / totalFrames,
    to: (marker.tm + marker.dr - source.ip) / totalFrames,
    durationMs: (marker.dr / source.fr) * 1000,
  };
};

const STRETCH = readPhase('stretch');
const SNAP = readPhase('snap');
const SPIN = readPhase('spin');
const RETRACT = readPhase('retract');

const INDICATOR_HEIGHT = 61;
const INDICATOR_WIDTH = Math.round(INDICATOR_HEIGHT * (source.w / source.h));

// Prevent the stretched droplet from overlapping the list.
const PULL_THRESHOLD = 72;

// Resting centre measured from json for visual centring in the pull gap
const DROPLET_REST_CENTER_Y = 50;
const INDICATOR_OFFSET_Y = Math.round(
  PULL_THRESHOLD / 2 - (DROPLET_REST_CENTER_Y / source.h) * INDICATOR_HEIGHT,
);

// Frames where the droplet neck is still attached to the header.
const frameProgress = (frame: number) => (frame - source.ip) / (source.op - source.ip);
const NECK_ATTACHED_UNTIL = frameProgress(35);
const NECK_REATTACHED_FROM = frameProgress(134);

// Skip the near-static snap frames faster, then hand off to spin at 1x speed.
const SNAP_EASING = Easing.bezier(0.2, 0.6, 0.6, 0.6);

const OVERPULL_RESISTANCE = 0.35;
const MAX_OVERPULL = PULL_THRESHOLD * 0.75;
const SETTLE_MS = 180;
const CANCEL_MS = 220;
// The droplet has cleared the top edge by here, so the area can collapse behind it.
const RETRACT_COLLAPSE_START = 0.65;
const AT_EDGE_EPSILON = 1;

const DROPLET_KEYPATH = 'droplet';

type Phase = 'idle' | 'snapping' | 'spinning' | 'retracting';

type GapResize = 'pull' | 'collapseInView' | 'collapseOffscreen';

interface DropletRefreshProps {
  refreshing: boolean;
  onRefresh: () => void;
  scrollOffset: SharedValue<number>;
  pull: SharedValue<number>;
  bottomOverscrollGesture: LegacyPanGesture;
  onGapResize?: (resize: GapResize | null) => void;
  committedGapResize?: SharedValue<GapResize | null>;
  enabled?: boolean;
  indicatorOffset?: number;
  indicatorTop?: number;
  topStripHeight?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

const DropletRefresh: React.FC<DropletRefreshProps> = ({
  refreshing,
  onRefresh,
  scrollOffset,
  pull,
  bottomOverscrollGesture,
  onGapResize,
  committedGapResize,
  enabled = true,
  indicatorOffset = 0,
  indicatorTop = 0,
  topStripHeight = 0,
  style,
  children,
}) => {
  const { theme } = useAquaTheme();

  const progress = useSharedValue(0);
  const canPull = useSharedValue(false);
  const pullActive = useSharedValue(false);
  const topTouch = useSharedValue(false);
  const pullAnchor = useSharedValue(0);
  const pendingCollapse = useSharedValue<GapResize | null>(null);
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const phase = useRef<Phase>('idle');
  const refreshingRef = useRef(refreshing);
  const onRefreshRef = useRef(onRefresh);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  function syncCanPull() {
    canPull.value = enabled && !refreshingRef.current && phase.current === 'idle';
  }

  function startSpinCycle() {
    // One UI pass, or the ramp starts from the previous cycle's end, not SPIN.from.
    runOnUI(() => {
      progress.value = SPIN.from;
      progress.value = withTiming(
        SPIN.to,
        { duration: SPIN.durationMs, easing: Easing.linear },
        finished => {
          if (finished) {
            runOnJS(onSpinCycleEnd)();
          }
        },
      );
    })();
  }

  function reportGapResize(resize: GapResize | null) {
    onGapResize?.(resize);
  }

  function startRetract() {
    phase.current = 'retracting';
    syncCanPull();

    progress.value = withTiming(RETRACT.to, {
      duration: RETRACT.durationMs,
      easing: Easing.linear,
    });
    collapseTimer.current = setTimeout(onCollapseDue, RETRACT.durationMs * RETRACT_COLLAPSE_START);
  }

  // Disable anchoring if the gap is still visible to avoid a negative iOS offset.
  function onCollapseDue() {
    collapseTimer.current = null;
    if (phase.current !== 'retracting') return;
    const resize = scrollOffset.value < pull.value ? 'collapseInView' : 'collapseOffscreen';
    reportGapResize(resize);
    pendingCollapse.value = resize;
  }

  useAnimatedReaction(
    () =>
      pendingCollapse.value !== null &&
      (!committedGapResize || committedGapResize.value === pendingCollapse.value),
    isReady => {
      if (!isReady) return;
      pendingCollapse.value = null;
      pull.value = withTiming(
        0,
        {
          duration: RETRACT.durationMs * (1 - RETRACT_COLLAPSE_START),
          easing: Easing.out(Easing.cubic),
        },
        finished => {
          if (finished) {
            runOnJS(onRetractEnd)();
          }
        },
      );
    },
  );

  function onSnapEnd() {
    if (phase.current !== 'snapping') return;
    phase.current = 'spinning';
    syncCanPull();
    startSpinCycle();
  }

  function onSpinCycleEnd() {
    // Finish the spin cycle to avoid a rotation jump into retract.
    if (phase.current !== 'spinning') return;
    if (refreshingRef.current) {
      startSpinCycle();
    } else {
      startRetract();
    }
  }

  function onRetractEnd() {
    if (phase.current !== 'retracting') return;
    progress.value = 0;
    pull.value = 0;
    phase.current = 'idle';
    syncCanPull();
    reportGapResize(null);
  }

  function onPullReleased(crossedThreshold: boolean) {
    if (phase.current !== 'idle') return;

    if (!crossedThreshold) {
      progress.value = withTiming(0, { duration: CANCEL_MS, easing: Easing.out(Easing.cubic) });
      pull.value = withTiming(
        0,
        { duration: CANCEL_MS, easing: Easing.out(Easing.cubic) },
        finished => {
          if (finished) {
            runOnJS(reportGapResize)(null);
          }
        },
      );
      return;
    }

    phase.current = 'snapping';
    syncCanPull();

    pull.value = withTiming(
      PULL_THRESHOLD,
      { duration: SETTLE_MS, easing: Easing.out(Easing.quad) },
      finished => {
        if (finished) {
          runOnJS(reportGapResize)(null);
        }
      },
    );
    progress.value = withTiming(
      SNAP.to,
      { duration: SNAP.durationMs, easing: SNAP_EASING },
      finished => {
        if (finished) {
          runOnJS(onSnapEnd)();
        }
      },
    );

    onRefreshRef.current();
  }

  useEffect(() => {
    refreshingRef.current = refreshing;
    syncCanPull();
  }, [refreshing, enabled]);

  useEffect(
    () => () => {
      cancelAnimation(pull);
      cancelAnimation(progress);
      if (collapseTimer.current) clearTimeout(collapseTimer.current);
    },
    [pull, progress],
  );

  const pan = Gesture.Pan()
    .onBegin(() => {
      pullActive.value = false;
      if (onGapResize && canPull.value && scrollOffset.value <= AT_EDGE_EPSILON) {
        topTouch.value = true;
        runOnJS(reportGapResize)('pull');
      }
    })
    .onUpdate(event => {
      if (!canPull.value) return;
      if (!pullActive.value) {
        if (event.translationY <= 0 || scrollOffset.value > AT_EDGE_EPSILON) return;
        if (committedGapResize && committedGapResize.value !== 'pull') return;
        pullActive.value = true;
        pullAnchor.value = event.translationY;
      }

      const distance = event.translationY - pullAnchor.value;
      if (distance < 0) {
        pullActive.value = false;
        pull.value = 0;
        progress.value = 0;
        return;
      }

      const overpull = Math.min((distance - PULL_THRESHOLD) * OVERPULL_RESISTANCE, MAX_OVERPULL);
      pull.value = distance <= PULL_THRESHOLD ? distance : PULL_THRESHOLD + overpull;
      progress.value =
        STRETCH.from + Math.min(distance / PULL_THRESHOLD, 1) * (STRETCH.to - STRETCH.from);
    })
    .onFinalize(event => {
      const wasTopTouch = topTouch.value;
      topTouch.value = false;
      if (!pullActive.value) {
        if (wasTopTouch) runOnJS(reportGapResize)(null);
        return;
      }
      pullActive.value = false;
      runOnJS(onPullReleased)(event.translationY - pullAnchor.value >= PULL_THRESHOLD);
    });

  const gesture = BOTTOM_OVERSCROLL_ENABLED
    ? Gesture.Simultaneous(pan, bottomOverscrollGesture, Gesture.Native())
    : Gesture.Simultaneous(pan, Gesture.Native());

  const scrollable = <GestureDetector gesture={gesture}>{children}</GestureDetector>;

  const lottieProps = useAnimatedProps(() => ({ progress: progress.value }));

  const restOffset = INDICATOR_OFFSET_Y + indicatorOffset;

  const dropletStyle = useAnimatedStyle(() => {
    const emerge = interpolate(
      progress.value,
      [NECK_ATTACHED_UNTIL, SPIN.from],
      [0, 1],
      Extrapolation.CLAMP,
    );
    const retract = interpolate(
      progress.value,
      [RETRACT.from, NECK_REATTACHED_FROM],
      [1, 0],
      Extrapolation.CLAMP,
    );
    // Ease into the resting offset to avoid a second visible drop after the neck detaches.
    const remaining = 1 - emerge;
    const eased = 1 - remaining * remaining * remaining;
    // Follow the scrolled content; clamped so a negative overscroll offset can't drag it down.
    const scrolled = Math.max(scrollOffset.value, 0);
    return { transform: [{ translateY: restOffset * Math.min(eased, retract) - scrolled }] };
  });

  // Keep the strip out of the droplet's way while it can be visible.
  const dropletRestBottom = restOffset + INDICATOR_HEIGHT;
  const gapCollapseProgress = RETRACT.from + (RETRACT.to - RETRACT.from) * RETRACT_COLLAPSE_START;
  const topStripStyle = useAnimatedStyle(() => {
    const dropletInView =
      pull.value > 0 &&
      Math.max(scrollOffset.value, 0) < dropletRestBottom &&
      progress.value < gapCollapseProgress;
    return { opacity: dropletInView ? 0 : 1 };
  });

  return (
    // Required because the app has no global GestureHandlerRootView.
    <GestureHandlerRootView style={[styles.root, style]}>
      <Animated.View
        style={[styles.indicatorArea, { top: indicatorTop, height: INDICATOR_HEIGHT + restOffset }]}
        pointerEvents="none"
      >
        <AnimatedLottieView
          source={source}
          animatedProps={lottieProps}
          autoPlay={false}
          loop={false}
          // At a non-zero speed iOS can play the droplet on its own; frames come only from `progress`.
          speed={0}
          resizeMode="contain"
          colorFilters={[{ keypath: DROPLET_KEYPATH, color: theme.colors.accentBrand }]}
          style={[styles.indicator, dropletStyle]}
        />
      </Animated.View>
      {BOTTOM_OVERSCROLL_ENABLED ? (
        // The Android root view manager ignores `overflow`, so this view clips the stretch.
        <View style={styles.overscrollClip}>{scrollable}</View>
      ) : (
        scrollable
      )}
      {topStripHeight > 0 && (
        <Animated.View
          style={[
            styles.topStrip,
            { height: topStripHeight, backgroundColor: theme.colors.surfaceBackground },
            topStripStyle,
          ]}
          pointerEvents="none"
        />
      )}
    </GestureHandlerRootView>
  );
};

const RefreshGap: React.FC<{ pull: SharedValue<number> }> = ({ pull }) => {
  const gapStyle = useAnimatedStyle(() => ({ height: pull.value }));
  return <Animated.View style={gapStyle} />;
};

interface RefreshProps {
  refreshing: boolean;
  onRefresh: () => void;
  refreshEnabled?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  indicatorOffset?: number;
  topStripHeight?: number;
}

// iOS clamps native top bounce to preserve the droplet.
// Android uses custom bottom overscroll to avoid conflicting with the droplet.
const SCROLLABLE_PROPS = {
  bounces: true,
  alwaysBounceVertical: true,
  overScrollMode: 'never',
} as const;

// Reanimated doesn't guarantee handler order. useScrollViewOffset could overwrite
// the corrected offset after scrollTo, so we track it in our own handler.
function recordScrollOffset(scrollOffset: SharedValue<number>, offsetY: number) {
  'worklet';
  scrollOffset.value = offsetY;
}

function clampTopBounce<T extends ScrollTarget>(ref: AnimatedRef<T>, offsetY: number) {
  'worklet';
  if (offsetY >= 0) return false;
  scrollTo(ref, 0, 0, false);
  return true;
}

// Exclude the temporary refresh gap when checking if a short list fits onscreen.
function returnToTopIfOnlyGapOverflows<T extends ScrollTarget>(
  ref: AnimatedRef<T>,
  event: ScrollEvent,
  gap: number,
) {
  'worklet';
  if (gap <= 0 || event.contentOffset.y <= 0) return;
  if (event.contentSize.height - gap > event.layoutMeasurement.height) return;
  scrollTo(ref, 0, 0, true);
}

const BOTTOM_OVERSCROLL_ENABLED = Platform.OS === 'android';
const RUBBER_BAND_COEFFICIENT = 0.55;
const BOTTOM_SPRING = { stiffness: 400, damping: 40, mass: 1, overshootClamping: true } as const;

function rubberBand(distance: number, dimension: number) {
  'worklet';
  return (1 - 1 / ((distance * RUBBER_BAND_COEFFICIENT) / dimension + 1)) * dimension;
}

function rubberBandDistance(offset: number, dimension: number) {
  'worklet';
  return ((dimension / (dimension - offset) - 1) * dimension) / RUBBER_BAND_COEFFICIENT;
}

interface MeasureHandlers {
  onLayout?: ((event: LayoutChangeEvent) => void) | null;
  onContentSizeChange?: ((width: number, height: number) => void) | null;
}

function useBottomOverscroll<T extends ScrollTarget>(
  scrollRef: AnimatedRef<T>,
  scrollOffset: SharedValue<number>,
  pull: SharedValue<number>,
  { onLayout, onContentSizeChange }: MeasureHandlers,
) {
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const stretch = useSharedValue(0);
  const active = useSharedValue(false);
  const anchorY = useSharedValue(0);
  const anchorDistance = useSharedValue(0);
  const lastTranslationY = useSharedValue(0);

  function maxScrollOffset() {
    'worklet';
    return Math.max(contentHeight.value - viewportHeight.value, 0);
  }

  function stopStretch() {
    'worklet';
    active.value = false;
    stretch.value = 0;
  }

  const gesture = Gesture.Pan()
    .onBegin(() => {
      lastTranslationY.value = 0;
      cancelAnimation(stretch);
      // Catching a spring-back resumes the stretch from where it is.
      active.value = stretch.value > 0 && viewportHeight.value > 0;
      anchorY.value = 0;
      anchorDistance.value = active.value
        ? rubberBandDistance(stretch.value, viewportHeight.value)
        : 0;
    })
    .onUpdate(event => {
      const translationY = event.translationY;
      const movingUp = translationY < lastTranslationY.value;
      lastTranslationY.value = translationY;

      if (pull.value > 0) {
        if (active.value) stopStretch();
        return;
      }

      const viewport = viewportHeight.value;
      if (!active.value) {
        if (!movingUp || viewport <= 0) return;
        if (scrollOffset.value < maxScrollOffset() - AT_EDGE_EPSILON) return;
        active.value = true;
        anchorY.value = translationY;
        anchorDistance.value = 0;
      }

      const distance = anchorDistance.value + anchorY.value - translationY;
      if (distance < 0) {
        stopStretch();
        return;
      }
      stretch.value = rubberBand(distance, viewport);
    })
    .onFinalize(() => {
      active.value = false;
      if (stretch.value > 0) {
        stretch.value = withSpring(0, BOTTOM_SPRING);
      }
    });

  function holdAtEndWhileStretched(offsetY: number) {
    'worklet';
    if (!active.value) return;
    const maxOffset = maxScrollOffset();
    if (offsetY < maxOffset - AT_EDGE_EPSILON) {
      scrollTo(scrollRef, 0, maxOffset, false);
    }
  }

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -stretch.value }] }));

  function handleLayout(event: LayoutChangeEvent) {
    viewportHeight.value = event.nativeEvent.layout.height;
    onLayout?.(event);
  }

  function handleContentSizeChange(width: number, height: number) {
    contentHeight.value = height;
    onContentSizeChange?.(width, height);
  }

  return {
    gesture,
    style: BOTTOM_OVERSCROLL_ENABLED ? style : undefined,
    holdAtEndWhileStretched,
    onLayout: handleLayout,
    onContentSizeChange: handleContentSizeChange,
  };
}

export type AquaRefreshScrollViewProps = ScrollViewProps & RefreshProps;

export const AquaRefreshScrollView: React.FC<AquaRefreshScrollViewProps> = ({
  refreshing,
  onRefresh,
  refreshEnabled,
  containerStyle,
  indicatorOffset,
  topStripHeight,
  children,
  stickyHeaderIndices,
  onLayout,
  onContentSizeChange,
  ...scrollViewProps
}) => {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useSharedValue(0);
  const pull = useSharedValue(0);
  const bottomOverscroll = useBottomOverscroll(scrollRef, scrollOffset, pull, {
    onLayout,
    onContentSizeChange,
  });
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: event => {
      recordScrollOffset(scrollOffset, event.contentOffset.y);
      clampTopBounce(scrollRef, event.contentOffset.y);
      bottomOverscroll.holdAtEndWhileStretched(event.contentOffset.y);
    },
    onEndDrag: event => returnToTopIfOnlyGapOverflows(scrollRef, event, pull.value),
    onMomentumEnd: event => returnToTopIfOnlyGapOverflows(scrollRef, event, pull.value),
  });

  return (
    <DropletRefresh
      refreshing={refreshing}
      onRefresh={onRefresh}
      enabled={refreshEnabled}
      indicatorOffset={indicatorOffset}
      topStripHeight={topStripHeight}
      scrollOffset={scrollOffset}
      pull={pull}
      bottomOverscrollGesture={bottomOverscroll.gesture}
      style={containerStyle}
    >
      <Animated.ScrollView
        {...scrollViewProps}
        {...SCROLLABLE_PROPS}
        // RefreshGap is child 0, so caller indices shift by one.
        stickyHeaderIndices={stickyHeaderIndices?.map(index => index + 1)}
        onScroll={scrollHandler}
        onLayout={bottomOverscroll.onLayout}
        onContentSizeChange={bottomOverscroll.onContentSizeChange}
        style={[styles.scrollable, scrollViewProps.style, bottomOverscroll.style]}
        ref={scrollRef}
      >
        <RefreshGap pull={pull} />
        {children}
      </Animated.ScrollView>
    </DropletRefresh>
  );
};

export type AquaRefreshFlatListProps<ItemT> = Omit<
  FlatListPropsWithLayout<ItemT>,
  'ListHeaderComponent' | 'onLayout' | 'onContentSizeChange'
> &
  Pick<FlatListProps<ItemT>, 'ListHeaderComponent' | 'onLayout' | 'onContentSizeChange'> &
  RefreshProps & {
    indicatorTop?: number;
    ListHeaderAboveRefreshGap?: React.ReactNode;
    scrollOffsetOutput?: SharedValue<number>;
  };

function isAnchoringPausedFor(resize: GapResize | null) {
  return resize === 'pull' || resize === 'collapseInView';
}

// Allow for sub-pixel offset differences.
const STALE_JUMP_TOLERANCE = 1;
// Limit how long we wait for the stale-anchor adjustment.
const STALE_JUMP_MAX_EVENTS = 10;

interface StaleJump {
  delta: number;
  lastY: number;
  eventsLeft: number;
}

export function AquaRefreshFlatList<ItemT>({
  refreshing,
  onRefresh,
  refreshEnabled,
  containerStyle,
  indicatorOffset,
  indicatorTop,
  topStripHeight,
  ListHeaderAboveRefreshGap,
  scrollOffsetOutput,
  ListHeaderComponent,
  maintainVisibleContentPosition,
  itemLayoutAnimation,
  extraData,
  onLayout,
  onContentSizeChange,
  ...listProps
}: AquaRefreshFlatListProps<ItemT>) {
  const listRef = useAnimatedRef<FlatList<ItemT>>();
  const internalScrollOffset = useSharedValue(0);
  const scrollOffset = scrollOffsetOutput ?? internalScrollOffset;
  const pull = useSharedValue(0);
  const bottomOverscroll = useBottomOverscroll(listRef, scrollOffset, pull, {
    onLayout,
    onContentSizeChange,
  });
  const [gapResize, setGapResize] = useState<GapResize | null>(null);
  const committedGapResize = useSharedValue<GapResize | null>(null);
  const isGapResizing = gapResize !== null;
  const isAnchoringPaused = isAnchoringPausedFor(gapResize);
  const previousGapResize = useRef<GapResize | null>(null);
  const gapAtPause = useSharedValue(0);
  const staleJump = useSharedValue<StaleJump | null>(null);

  // iOS may reuse a stale anchor after the pause; undo that one offset shift.
  function handleGapResize(next: GapResize | null) {
    if (Platform.OS === 'ios') {
      const wasPaused = isAnchoringPausedFor(previousGapResize.current);
      const willPause = isAnchoringPausedFor(next);
      if (!wasPaused && willPause) {
        gapAtPause.value = pull.value;
      } else if (wasPaused && !willPause) {
        const delta = pull.value - gapAtPause.value;
        staleJump.value =
          Math.abs(delta) > STALE_JUMP_TOLERANCE
            ? { delta, lastY: scrollOffset.value, eventsLeft: STALE_JUMP_MAX_EVENTS }
            : null;
      }
    }
    previousGapResize.current = next;
    setGapResize(next);
  }

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: event => {
      const y = event.contentOffset.y;
      recordScrollOffset(scrollOffset, y);
      const jump = staleJump.value;
      if (jump) {
        if (Math.abs(y - jump.lastY - jump.delta) <= STALE_JUMP_TOLERANCE) {
          staleJump.value = null;
          scrollTo(listRef, 0, y - jump.delta, false);
          return;
        }
        staleJump.value =
          jump.eventsLeft > 1 ? { ...jump, lastY: y, eventsLeft: jump.eventsLeft - 1 } : null;
      }
      clampTopBounce(listRef, y);
      bottomOverscroll.holdAtEndWhileStretched(y);
    },
    onBeginDrag: () => {
      staleJump.value = null;
    },
    onEndDrag: event => returnToTopIfOnlyGapOverflows(listRef, event, pull.value),
    onMomentumEnd: event => returnToTopIfOnlyGapOverflows(listRef, event, pull.value),
  });

  // Wait until the new FlatList props are applied before resizing the gap.
  useEffect(() => {
    committedGapResize.value = gapResize;
  }, [gapResize, committedGapResize]);

  const cellExtraData = useMemo(() => ({ extraData, isGapResizing }), [extraData, isGapResizing]);

  return (
    <DropletRefresh
      refreshing={refreshing}
      onRefresh={onRefresh}
      enabled={refreshEnabled}
      indicatorOffset={indicatorOffset}
      indicatorTop={indicatorTop}
      topStripHeight={topStripHeight}
      scrollOffset={scrollOffset}
      pull={pull}
      bottomOverscrollGesture={bottomOverscroll.gesture}
      onGapResize={handleGapResize}
      committedGapResize={committedGapResize}
      style={containerStyle}
    >
      <Animated.FlatList
        {...listProps}
        {...SCROLLABLE_PROPS}
        ListHeaderComponent={
          <>
            {ListHeaderAboveRefreshGap}
            <RefreshGap pull={pull} />
            {React.isValidElement(ListHeaderComponent)
              ? ListHeaderComponent
              : ListHeaderComponent
              ? React.createElement(ListHeaderComponent as React.ComponentType)
              : null}
          </>
        }
        // Pause anchoring while the gap resizes in view; keep it for an offscreen collapse.
        maintainVisibleContentPosition={
          isAnchoringPaused ? undefined : maintainVisibleContentPosition
        }
        itemLayoutAnimation={isGapResizing ? undefined : itemLayoutAnimation}
        extraData={cellExtraData}
        onScroll={scrollHandler}
        onLayout={bottomOverscroll.onLayout}
        onContentSizeChange={bottomOverscroll.onContentSizeChange}
        style={[styles.scrollable, listProps.style, bottomOverscroll.style]}
        ref={listRef}
      />
    </DropletRefresh>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  indicatorArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    overflow: 'hidden',
  },
  topStrip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  indicator: {
    width: INDICATOR_WIDTH,
    height: INDICATOR_HEIGHT,
    flexShrink: 0,
  },
  overscrollClip: {
    flex: 1,
    overflow: 'hidden',
  },
  scrollable: {
    flex: 1,
  },
});
