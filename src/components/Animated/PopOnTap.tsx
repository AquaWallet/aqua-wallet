import React from 'react';
import { Pressable } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const POP_SCALE = 0.95;
const POP_IN = { duration: 100, easing: Easing.out(Easing.quad) };
const POP_OUT = { stiffness: 300, damping: 10, mass: 1 } as const;

interface PopOnTapProps {
  children: React.ReactNode;
  disabled?: boolean;
}

/** Pops on a tap that nothing inside takes: plain content or a disabled touchable. */
export const PopOnTap: React.FC<PopOnTapProps> = ({ children, disabled }) => {
  const scale = useSharedValue(1);

  const popStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const pop = () => {
    scale.value = withSequence(withTiming(POP_SCALE, POP_IN), withSpring(1, POP_OUT));
  };

  return (
    <Pressable onPress={pop} disabled={disabled} accessible={false} focusable={false}>
      <Animated.View style={popStyle}>{children}</Animated.View>
    </Pressable>
  );
};
