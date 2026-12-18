import React, { useEffect, useRef } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import LottieView from 'lottie-react-native';

import { SUCCESS_ANIMATION_FPS, type SuccessAnimation } from './successAnimation';

interface TxSuccessAnimationProps {
  animation: SuccessAnimation;
  onReveal: () => void;
  style?: StyleProp<ViewStyle>;
}

export const TxSuccessAnimation: React.FC<TxSuccessAnimationProps> = ({
  animation,
  onReveal,
  style,
}) => {
  const lottieRef = useRef<LottieView>(null);

  useEffect(() => {
    lottieRef.current?.play(0, animation.totalFrames);

    const revealMs = (animation.logoFadeInFrame / SUCCESS_ANIMATION_FPS) * 1000;
    const timer = setTimeout(onReveal, revealMs);
    return () => clearTimeout(timer);
  }, []);

  const handleFinish = (isCancelled: boolean) => {
    if (isCancelled) return;
    lottieRef.current?.play(animation.loopStartFrame, animation.totalFrames);
  };

  return (
    <LottieView
      ref={lottieRef}
      source={animation.source}
      autoPlay={false}
      loop={false}
      onAnimationFinish={handleFinish}
      resizeMode="cover"
      style={[StyleSheet.absoluteFill, style]}
    />
  );
};
