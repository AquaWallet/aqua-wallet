import React from 'react';
import LottieView from 'lottie-react-native';

import { transactionProcessingNavy } from '../../assets/animations';

// The Lottie canvas is 512×512, but the dolphin content is 200px tall (138px wide),
// centered in the canvas — leaving ~156px of transparent space top and bottom.
// We compensate with a negative marginBottom so that any gap/margin applied by the
// parent measures from the dolphin's visible bottom edge, not the canvas edge.
const CANVAS_SIZE = 512;
const DOLPHIN_HEIGHT = 200;
const CANVAS_BOTTOM_WHITESPACE = (CANVAS_SIZE - DOLPHIN_HEIGHT) / 2;

interface DolphinAnimationViewProps {
  size: number;
}

export const DolphinAnimationView: React.FC<DolphinAnimationViewProps> = ({ size }) => {
  const scale = size / CANVAS_SIZE;
  const bottomCompensation = Math.round(CANVAS_BOTTOM_WHITESPACE * scale);

  return (
    <LottieView
      source={transactionProcessingNavy()}
      autoPlay
      loop
      resizeMode="contain"
      style={{ width: size, height: size, marginBottom: -bottomCompensation }}
    />
  );
};
