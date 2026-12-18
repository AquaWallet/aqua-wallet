import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

export const SWAP_ICON_SIZE = 80;
const ARROWS_WIDTH = 48;
const DIST = SWAP_ICON_SIZE + ARROWS_WIDTH;
const ARC = 16;
const SWAP_DURATION = 1400;
const HOLD_DURATION = 1800;

interface SwapIconsAnimationProps {
  left: React.ReactNode;
  right: React.ReactNode;
  arrows: React.ReactNode;
}

export const SwapIconsAnimation: React.FC<SwapIconsAnimationProps> = ({ left, right, arrows }) => {
  const swap = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(HOLD_DURATION),
        Animated.timing(swap, { toValue: 1, duration: SWAP_DURATION, useNativeDriver: true }),
        Animated.delay(HOLD_DURATION),
        Animated.timing(swap, { toValue: 0, duration: SWAP_DURATION, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [swap]);

  const leftX = swap.interpolate({ inputRange: [0, 1], outputRange: [0, DIST] });
  const leftY = swap.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -ARC, 0] });
  const rightX = swap.interpolate({ inputRange: [0, 1], outputRange: [0, -DIST] });
  const rightY = swap.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, ARC, 0] });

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
