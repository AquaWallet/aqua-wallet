import { useCallback, useEffect, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const MORPH_OPEN_MS = 280;
const MORPH_CLOSE_MS = 240;
const PLAIN_FADE_MS = 150;
// Matches the home chart card's corner radius.
const ORIGIN_BORDER_RADIUS = 8;

export interface ChartOriginRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UseChartMorphParams {
  visible: boolean;
  /** Window rect to morph out of; null/undefined = plain fade. */
  originRect?: ChartOriginRect | null;
  onClose: () => void;
}

// Only the surface morphs; the chart content crossfades in. Scaling the rendered
// chart non-uniformly warps the line and blurs text.
export function useChartMorph({ visible, originRect, onClose }: UseChartMorphParams) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const morphProgress = useSharedValue(0);
  const morphOrigin = useSharedValue<ChartOriginRect | null>(null);
  const morphClosing = useSharedValue(false);
  const reduceMotion = useReducedMotion();
  const openAnimStartedRef = useRef(false);
  const closingRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      morphProgress.value = 0;
      morphOrigin.value = null;
      morphClosing.value = false;
      openAnimStartedRef.current = false;
      closingRef.current = false;
      return;
    }
    if (originRect && !reduceMotion) {
      morphOrigin.value = originRect;
    } else {
      morphOrigin.value = null;
    }
    if (!openAnimStartedRef.current) {
      openAnimStartedRef.current = true;
      morphProgress.value = withTiming(1, {
        duration: reduceMotion ? 0 : originRect ? MORPH_OPEN_MS : PLAIN_FADE_MS,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [visible, originRect, reduceMotion, morphProgress, morphOrigin, morphClosing]);

  // closingRef guards double-fires from the close button + Android back.
  const handleAnimatedClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    morphClosing.value = true;
    morphProgress.value = withTiming(
      0,
      {
        duration: reduceMotion ? 0 : MORPH_CLOSE_MS,
        easing: Easing.in(Easing.cubic),
      },
      finished => {
        if (finished) runOnJS(onClose)();
      },
    );
  }, [onClose, reduceMotion, morphProgress, morphClosing]);

  const morphBackgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morphProgress.value, [0, 0.5], [0, 1], Extrapolation.CLAMP),
  }));
  // Prevents chart overlap and reveals the Home chart before the modal unmounts.
  const chartSurfaceStyle = useAnimatedStyle(() => {
    const origin = morphOrigin.value;
    if (!origin) return { opacity: 0 };
    const p = morphProgress.value;
    return {
      opacity: morphClosing.value ? interpolate(p, [0, 0.5], [0, 1], Extrapolation.CLAMP) : 1,
      left: interpolate(p, [0, 1], [origin.x, 0]),
      top: interpolate(p, [0, 1], [origin.y, 0]),
      width: interpolate(p, [0, 1], [origin.width, windowWidth]),
      height: interpolate(p, [0, 1], [origin.height, windowHeight]),
      borderRadius: interpolate(p, [0, 1], [ORIGIN_BORDER_RADIUS, 0], Extrapolation.CLAMP),
    };
  });
  const chartContentStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morphProgress.value, [0.55, 0.95], [0, 1], Extrapolation.CLAMP),
  }));
  const morphUiStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morphProgress.value, [0.6, 1], [0, 1], Extrapolation.CLAMP),
  }));

  return {
    morphBackgroundStyle,
    chartSurfaceStyle,
    chartContentStyle,
    morphUiStyle,
    handleAnimatedClose,
  };
}
