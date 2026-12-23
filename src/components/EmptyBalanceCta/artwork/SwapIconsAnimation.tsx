import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useIsScreenVisible } from '../../../hooks';

export const SWAP_ICON_SIZE = 80;
const ARROWS_WIDTH = 48;
const DIST = SWAP_ICON_SIZE + ARROWS_WIDTH;
const ARC = 16;
const SWAP_DURATION = 1400;
const HOLD_DURATION = 1800;
const CYCLE_DURATION = 2 * (HOLD_DURATION + SWAP_DURATION);
const SAMPLES_PER_SWAP = 24;

const swapEasing = Easing.inOut(Easing.ease);

// One linear timing per cycle keeps Animated.loop on the native driver (a looped sequence steps from JS), so the eased swap and arc are sampled into keyframes.
const buildKeyframes = () => {
  const swapStart = HOLD_DURATION / CYCLE_DURATION;
  const swapEnd = (HOLD_DURATION + SWAP_DURATION) / CYCLE_DURATION;
  const returnStart = (2 * HOLD_DURATION + SWAP_DURATION) / CYCLE_DURATION;

  const inputRange = [0];
  const progress = [0];
  const appendSwap = (start: number, end: number, from: number, to: number) => {
    for (let i = 1; i <= SAMPLES_PER_SWAP; i++) {
      const t = i / SAMPLES_PER_SWAP;
      inputRange.push(start + (end - start) * t);
      progress.push(from + (to - from) * swapEasing(t));
    }
  };

  inputRange.push(swapStart);
  progress.push(0);
  appendSwap(swapStart, swapEnd, 0, 1);
  inputRange.push(returnStart);
  progress.push(1);
  appendSwap(returnStart, 1, 1, 0);

  return {
    inputRange,
    x: progress.map(p => p * DIST),
    arc: progress.map(p => Math.sin(Math.PI * p) * ARC),
  };
};

const KEYFRAMES = buildKeyframes();

interface SwapIconsAnimationProps {
  left: React.ReactNode;
  right: React.ReactNode;
  arrows: React.ReactNode;
  isActive: boolean;
}

export const SwapIconsAnimation: React.FC<SwapIconsAnimationProps> = ({
  left,
  right,
  arrows,
  isActive,
}) => {
  const cycle = useRef(new Animated.Value(0)).current;
  const isScreenVisible = useIsScreenVisible();
  const isAnimating = isScreenVisible && isActive;

  useEffect(() => {
    if (!isAnimating) return;
    const loop = Animated.loop(
      Animated.timing(cycle, {
        toValue: 1,
        duration: CYCLE_DURATION,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      cycle.setValue(0);
    };
  }, [cycle, isAnimating]);

  const { inputRange } = KEYFRAMES;
  const leftX = cycle.interpolate({ inputRange, outputRange: KEYFRAMES.x });
  const leftY = cycle.interpolate({ inputRange, outputRange: KEYFRAMES.arc.map(y => -y) });
  const rightX = cycle.interpolate({ inputRange, outputRange: KEYFRAMES.x.map(x => -x) });
  const rightY = cycle.interpolate({ inputRange, outputRange: KEYFRAMES.arc });

  return (
    <View style={styles.row} pointerEvents="none">
      <Animated.View style={{ transform: [{ translateX: leftX }, { translateY: leftY }] }}>
        {left}
      </Animated.View>
      <View style={styles.arrows}>{arrows}</View>
      <Animated.View style={{ transform: [{ translateX: rightX }, { translateY: rightY }] }}>
        {right}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrows: {
    width: ARROWS_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
