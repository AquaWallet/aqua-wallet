import React, { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

const SHIMMER_DURATION = 1200;

const ShimmerContext = createContext<Animated.Value | null>(null);

export function useShimmerValue(): Animated.Value {
  const shared = useContext(ShimmerContext);
  const standalone = useRef<Animated.Value | null>(null);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);

  if (!standalone.current && !shared) {
    standalone.current = new Animated.Value(0);
  }

  useEffect(() => {
    if (shared || !standalone.current) return;

    const anim = Animated.loop(
      Animated.timing(standalone.current, {
        toValue: 1,
        duration: SHIMMER_DURATION,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    animationRef.current = anim;
    anim.start();

    return () => {
      anim.stop();
    };
  }, [shared]);

  return shared ?? standalone.current!;
}

interface ShimmerProviderProps {
  children: React.ReactNode;
}

export const ShimmerProvider: React.FC<ShimmerProviderProps> = ({ children }) => {
  const animatedValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(animatedValue, {
        toValue: 1,
        duration: SHIMMER_DURATION,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    anim.start();

    return () => {
      anim.stop();
    };
  }, [animatedValue]);

  return <ShimmerContext.Provider value={animatedValue}>{children}</ShimmerContext.Provider>;
};
