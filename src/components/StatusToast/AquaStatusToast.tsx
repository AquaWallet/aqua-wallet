import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { glassSurfaceShadow } from '../../theme/shadow';
import { type AquaThemeColors } from '../../theme/colors';

export type AquaStatusToastType = 'informative' | 'success' | 'warning' | 'danger';

export interface AquaStatusToastProps {
  visible: boolean;
  type: AquaStatusToastType;
  message: string;
  action?: { label: string; onPress: () => void };
  onDismiss: () => void;
  animated?: boolean;
  duration?: number | null;
  bottomOffset?: number;
}

const ANIMATION_MS = 300;
const DURATION_MS = 4000;
const DURATION_WITH_ACTION_MS = 8000;
const SCREEN_INSET = 16;
const RADIUS = 8;
const COUNTDOWN_HEIGHT = 4;
const SWIPE_DISMISS_DISTANCE = 40;
const SWIPE_DISMISS_VELOCITY = 0.5;
const SWIPE_CLAIM_DISTANCE = 4;
// Android's native driver runs an animation started outside a render (timer end, swipe, effect)
// only on the next unrelated screen update, so the toast could sit past its lifetime.
const USE_NATIVE_DRIVER = false;

const STATUS_ICONS = {
  informative: AquaIcon.statusInfoFilled,
  success: AquaIcon.statusSuccessFilled,
  warning: AquaIcon.statusWarningFilled,
  danger: AquaIcon.statusDangerFilled,
} as const;

const statusColor = (type: AquaStatusToastType, colors: AquaThemeColors): string => {
  switch (type) {
    case 'informative':
      return colors.textPrimary;
    case 'success':
      return colors.accentBrand;
    case 'warning':
      return colors.accentWarning;
    case 'danger':
      return colors.accentDanger;
  }
};

export const AquaStatusToast: React.FC<AquaStatusToastProps> = ({
  visible,
  type,
  message,
  action,
  onDismiss,
  animated = true,
  duration: durationProp,
  bottomOffset: bottomOffsetProp,
}) => {
  const { theme } = useAquaTheme();
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  const [isMounted, setIsMounted] = useState(visible);

  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  // 1 → 0 over the toast's lifetime; its completion is the auto-dismiss timer.
  const remaining = useRef(new Animated.Value(1)).current;
  const [countdownWidth, setCountdownWidth] = useState(0);

  const bottomOffset = bottomOffsetProp ?? safeAreaBottom + SCREEN_INSET;
  const duration =
    durationProp !== undefined ? durationProp : action ? DURATION_WITH_ACTION_MS : DURATION_MS;
  // Distance that puts the toast just below the screen edge; 0 until the first layout.
  const offscreenYRef = useRef(0);
  const isLeavingRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const leave = useCallback(() => {
    if (isLeavingRef.current) return;
    isLeavingRef.current = true;
    remaining.stopAnimation();
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: ANIMATION_MS,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(translateY, {
        toValue: offscreenYRef.current,
        duration: ANIMATION_MS,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      offscreenYRef.current = 0;
      setIsMounted(false);
      onDismissRef.current();
    });
  }, [opacity, translateY, remaining]);

  const runCountdown = useCallback(() => {
    remaining.stopAnimation(value => {
      if (duration === null) return;
      Animated.timing(remaining, {
        toValue: 0,
        duration: value * duration,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (finished) leave();
      });
    });
  }, [remaining, duration, leave]);

  const enter = useCallback(() => {
    isLeavingRef.current = false;
    remaining.setValue(1);
    if (animated) {
      translateY.setValue(offscreenYRef.current);
      opacity.setValue(0);
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: ANIMATION_MS,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: ANIMATION_MS,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    } else {
      opacity.setValue(1);
      translateY.setValue(0);
    }
    runCountdown();
  }, [animated, opacity, translateY, remaining, runCountdown]);

  const isMountedRef = useRef(isMounted);
  const visibleRef = useRef(visible);
  const enterRef = useRef(enter);
  const leaveRef = useRef(leave);
  const runCountdownRef = useRef(runCountdown);
  useEffect(() => {
    isMountedRef.current = isMounted;
    visibleRef.current = visible;
    enterRef.current = enter;
    leaveRef.current = leave;
    runCountdownRef.current = runCountdown;
  }, [isMounted, visible, enter, leave, runCountdown]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const isFirstLayout = offscreenYRef.current === 0;
    offscreenYRef.current = event.nativeEvent.layout.height + bottomOffset;
    if (isFirstLayout && visibleRef.current) enter();
  };

  // New content replaces the toast in place with a fresh lifetime, even one already timing out.
  const contentKey = `${type}|${message}|${duration}`;
  useEffect(() => {
    if (!isMountedRef.current || offscreenYRef.current === 0 || !visibleRef.current) return;
    if (isLeavingRef.current) {
      enterRef.current();
    } else {
      remaining.setValue(1);
      runCountdownRef.current();
    }
  }, [contentKey, remaining]);

  useEffect(() => {
    if (visible) {
      // Shown again mid-exit: the view is laid out already, so no layout event will start it.
      if (isMountedRef.current && offscreenYRef.current > 0) enterRef.current();
      else setIsMounted(true);
    } else if (isMountedRef.current) {
      leaveRef.current();
    }
  }, [visible]);

  const springBackAndResume = () => {
    Animated.spring(translateY, { toValue: 0, useNativeDriver: USE_NATIVE_DRIVER }).start();
    runCountdownRef.current();
  };

  const panResponder = useRef(
    PanResponder.create({
      // Claimed at touch start: an RN Modal host otherwise holds the touch and a move-only
      // responder is never asked. Not while leaving: the spring-back would cancel the exit.
      onStartShouldSetPanResponder: () => !isLeavingRef.current,
      onMoveShouldSetPanResponder: (_, g) => !isLeavingRef.current && g.dy > SWIPE_CLAIM_DISTANCE,
      onPanResponderGrant: () => remaining.stopAnimation(),
      onPanResponderMove: (_, g) => translateY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > SWIPE_DISMISS_DISTANCE || g.vy > SWIPE_DISMISS_VELOCITY) leaveRef.current();
        else springBackAndResume();
      },
      onPanResponderTerminate: () => springBackAndResume(),
    }),
  ).current;

  if (!isMounted) return null;

  const hasCountdown = action !== undefined && duration !== null;
  const color = statusColor(type, theme.colors);
  const StatusIcon = STATUS_ICONS[type];
  const handleActionPress = () => {
    action?.onPress();
    leave();
  };

  return (
    <Animated.View
      style={[
        styles.container,
        glassSurfaceShadow,
        hasCountdown ? styles.squareTop : styles.rounded,
        { bottom: bottomOffset, opacity, transform: [{ translateY }] },
      ]}
      onLayout={handleLayout}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      {...panResponder.panHandlers}
    >
      <View style={[styles.clip, hasCountdown ? styles.squareTop : styles.rounded]}>
        {Platform.OS === 'ios' ? (
          <>
            <BlurView
              blurType={theme.type === 'dark' ? 'ultraThinMaterialDark' : 'ultraThinMaterialLight'}
              blurAmount={10}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.glassSurface }]}
            />
          </>
        ) : (
          // Android BlurView samples only the activity window, so inside a Modal it shows nothing.
          <>
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.surfaceBackground }]}
            />
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.glassSurface }]}
            />
          </>
        )}

        {hasCountdown && (
          <View
            style={[
              styles.countdownTrack,
              { backgroundColor: theme.colors.surfaceBorderSecondary },
            ]}
            onLayout={e => setCountdownWidth(e.nativeEvent.layout.width)}
          >
            <Animated.View
              style={[
                styles.countdownFill,
                {
                  backgroundColor: color,
                  transform: [
                    {
                      translateX: remaining.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-countdownWidth, 0],
                      }),
                    },
                  ],
                },
              ]}
            />
          </View>
        )}

        <View style={styles.content}>
          <View style={styles.iconSlot}>
            <StatusIcon color={color} glyphColor={theme.colors.textInverse} />
          </View>
          <View style={styles.copy}>
            <AquaText.body2Medium text={message} style={{ color: theme.colors.textPrimary }} />
            {action && (
              <Pressable onPress={handleActionPress} accessibilityRole="button" hitSlop={8}>
                <AquaText.body2SemiBold
                  text={action.label}
                  style={{ color: theme.colors.accentBrand }}
                />
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: SCREEN_INSET,
    right: SCREEN_INSET,
  },
  rounded: {
    borderRadius: RADIUS,
  },
  squareTop: {
    borderBottomLeftRadius: RADIUS,
    borderBottomRightRadius: RADIUS,
  },
  clip: {
    overflow: 'hidden',
  },
  countdownTrack: {
    height: COUNTDOWN_HEIGHT,
    overflow: 'hidden',
  },
  countdownFill: {
    height: COUNTDOWN_HEIGHT,
    borderTopRightRadius: RADIUS,
    borderBottomRightRadius: RADIUS,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 16,
    gap: 16,
  },
  iconSlot: {
    width: 18,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 8,
  },
});
