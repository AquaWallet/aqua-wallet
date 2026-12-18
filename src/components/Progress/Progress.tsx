import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  View,
  ActivityIndicator,
  ViewStyle,
  LayoutChangeEvent,
  DimensionValue,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useAquaTheme } from '../../theme/theme';

export interface AquaIndefiniteProgressIndicatorProps {
  color?: string;
  size?: 'small' | 'large';
  style?: ViewStyle;
}

export const AquaIndefiniteProgressIndicator: React.FC<AquaIndefiniteProgressIndicatorProps> = ({
  color,
  size = 'small',
  style,
}) => {
  const { theme } = useAquaTheme();

  return <ActivityIndicator size={size} color={color || theme.colors.accentBrand} style={style} />;
};

export interface AquaLinearProgressIndicatorProps {
  /** 0 to 1 for determinate, undefined for indeterminate (animated sliding bar) */
  progress?: number;
  color?: string;
  backgroundColor?: string;
  height?: number;
  /** Animation duration per cycle in ms. Only used in indeterminate mode. */
  barDuration?: number;
  /** Pause between animation cycles in ms. Only used in indeterminate mode. */
  intervalDuration?: number;
  /**
   * Indeterminate mode only: when flipped to true the sliding loop stops and the
   * bar sweeps to a full-width fill — the "done" cue (e.g. a tx confirming).
   */
  completing?: boolean;
  style?: ViewStyle;
}

export const AquaLinearProgressIndicator: React.FC<AquaLinearProgressIndicatorProps> = ({
  progress,
  color,
  backgroundColor,
  height = 4,
  barDuration = 500,
  intervalDuration = 500,
  completing = false,
  style,
}) => {
  const { theme } = useAquaTheme();

  if (progress === undefined) {
    return (
      <IndeterminateBar
        color={color || theme.colors.accentBrand}
        backgroundColor={backgroundColor || theme.colors.accentBrandTransparent}
        height={height}
        barDuration={barDuration}
        intervalDuration={intervalDuration}
        completing={completing}
        style={style}
      />
    );
  }

  const widthPercent = `${Math.max(0, Math.min(1, progress)) * 100}%`;

  return (
    <View
      style={{
        height,
        backgroundColor: backgroundColor || theme.colors.surfaceSecondary,
        borderRadius: height / 2,
        overflow: 'hidden',
        ...style,
      }}
    >
      <View
        style={{
          height: '100%',
          width: widthPercent as DimensionValue,
          backgroundColor: color || theme.colors.accentBrand,
          borderRadius: height / 2,
        }}
      />
    </View>
  );
};

// Duration of the completion sweep (loop stops, bar fills to 100%).
export const LINEAR_PROGRESS_COMPLETE_DURATION = 200;

const IndeterminateBar: React.FC<{
  color: string;
  backgroundColor: string;
  height: number;
  barDuration: number;
  intervalDuration: number;
  completing: boolean;
  style?: ViewStyle;
}> = ({ color, backgroundColor, height, barDuration, intervalDuration, completing, style }) => {
  const animValue = useRef(new Animated.Value(0)).current;
  const fillValue = useRef(new Animated.Value(0)).current;
  const trackRef = useRef<React.ComponentRef<typeof View>>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reducedMotion = useReducedMotion();

  const animate = useCallback(() => {
    animValue.setValue(0);
    Animated.timing(animValue, {
      toValue: 1,
      duration: barDuration,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        timeoutRef.current = setTimeout(animate, intervalDuration);
      }
    });
  }, [animValue, barDuration, intervalDuration]);

  // Measured in the mounting commit instead of waiting for onLayout, which a busy JS thread can delay for as long as the work runs.
  useLayoutEffect(() => {
    setContainerWidth(trackRef.current?.getBoundingClientRect().width ?? 0);
  }, []);

  useLayoutEffect(() => {
    if (!(containerWidth > 0) || completing) {
      return;
    }
    if (reducedMotion) {
      animValue.setValue(0.5);
      return;
    }
    if (intervalDuration === 0) {
      // Native-driven loop (no JS re-arm) so the bar doesn't freeze when JS is congested.
      animValue.setValue(0);
      const loop = Animated.loop(
        Animated.timing(animValue, {
          toValue: 1,
          duration: barDuration,
          useNativeDriver: true,
        }),
      );
      loop.start();
      return () => loop.stop();
    }
    animate();
    return () => {
      animValue.stopAnimation();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [
    containerWidth,
    completing,
    reducedMotion,
    intervalDuration,
    barDuration,
    animate,
    animValue,
  ]);

  // Completion sweep: native scaleX transform, armed pre-paint via useLayoutEffect.
  useLayoutEffect(() => {
    if (!completing) {
      return;
    }
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    animValue.stopAnimation();
    if (reducedMotion) {
      fillValue.setValue(1);
      return;
    }
    const anim = Animated.timing(fillValue, {
      toValue: 1,
      duration: LINEAR_PROGRESS_COMPLETE_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [completing, reducedMotion, animValue, fillValue]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  // Bar slides from -0.3 to 1.3 of container width
  const translateX =
    containerWidth > 0
      ? animValue.interpolate({
          inputRange: [0, 1],
          outputRange: [-0.3 * containerWidth, 1.3 * containerWidth],
        })
      : 0;

  return (
    <View
      ref={trackRef}
      onLayout={onLayout}
      style={{
        height,
        backgroundColor,
        borderRadius: height / 2,
        overflow: 'hidden',
        ...style,
      }}
    >
      {containerWidth > 0 &&
        (completing ? (
          <Animated.View
            style={{
              height: '100%',
              width: containerWidth,
              backgroundColor: color,
              borderRadius: height / 2,
              transform: [
                {
                  translateX: fillValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-containerWidth / 2, 0],
                  }),
                },
                {
                  scaleX: fillValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.0001, 1],
                  }),
                },
              ],
            }}
          />
        ) : (
          <Animated.View
            style={{
              height: '100%',
              width: containerWidth * 0.3,
              backgroundColor: color,
              borderRadius: height / 2,
              transform: [{ translateX }],
            }}
          />
        ))}
    </View>
  );
};
