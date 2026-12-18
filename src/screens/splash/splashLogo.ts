import { Animated, Easing } from 'react-native';

// Mirrored by the native splash assets; changing these means re-rendering them.
export const SPLASH_LOGO_WIDTH = 220;
export const SPLASH_LOGO_HEIGHT = 40.93;
const SPLASH_LOGO_CENTER_OFFSET = 25.5;
const LOGO_TRANSITION_MS = 800;

/** Top edge of the splash logo, measured from the top of a window this tall. */
export const splashLogoWindowTop = (windowHeight: number): number =>
  windowHeight / 2 - SPLASH_LOGO_CENTER_OFFSET - SPLASH_LOGO_HEIGHT / 2;

export const logoTransitionTiming = (value: Animated.Value, toValue: number) =>
  Animated.timing(value, {
    toValue,
    duration: LOGO_TRANSITION_MS,
    easing: Easing.inOut(Easing.ease),
    useNativeDriver: true,
  });
