import React, { useCallback, useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Path } from 'react-native-svg';

const RISE_DURATION = 850;
const DROP_DURATION = 250;

// Wave contours from the Figma Button Loading state, drawn for a 343-wide, 56-tall button
// placed WAVE_REST_OFFSET into the path.
const WAVE_PATH_WIDTH = 1260;
const WAVE_PATH_HEIGHT = 56;
const WAVE_FRAME_WIDTH = 343;
const WAVE_REST_OFFSET = 458.5;
const WAVE_BACK_PATH =
  'M0,26.19 C11.67,26.16 23.33,25.95 35,25.55 C46.67,25.14 58.33,24.52 70,23.89 C81.67,23.25 93.33,22.61 105,22.23 C116.67,21.84 128.33,21.72 140,21.94 C151.67,22.16 163.33,22.72 175,23.4 C186.67,24.08 198.33,24.87 210,25.49 C221.67,26.1 233.33,26.54 245,26.69 C256.67,26.85 268.33,26.73 280,26.48 C291.67,26.23 303.33,25.86 315,25.54 C326.67,25.23 338.33,24.97 350,24.8 C361.67,24.62 373.33,24.5 385,24.36 C396.67,24.21 408.33,24.01 420,23.75 C431.67,23.48 443.33,23.15 455,22.89 C466.67,22.63 478.33,22.46 490,22.54 C501.67,22.62 513.33,22.97 525,23.52 C536.67,24.07 548.33,24.83 560,25.53 C571.67,26.23 583.33,26.85 595,27.16 C606.67,27.47 618.33,27.45 630,27.14 C641.67,26.82 653.33,26.22 665,25.57 C676.67,24.92 688.33,24.24 700,23.77 C711.67,23.29 723.33,23.01 735,22.93 C746.67,22.85 758.33,22.97 770,23.12 C781.67,23.27 793.33,23.45 805,23.58 C816.67,23.7 828.33,23.78 840,23.88 C851.67,23.97 863.33,24.1 875,24.36 C886.67,24.62 898.33,25.01 910,25.45 C921.67,25.9 933.33,26.39 945,26.71 C956.67,27.02 968.33,27.16 980,26.98 C991.67,26.8 1003.33,26.3 1015,25.64 C1026.67,24.97 1038.33,24.15 1050,23.46 C1061.67,22.78 1073.33,22.25 1085,22.05 C1096.67,21.85 1108.33,21.98 1120,22.34 C1131.67,22.7 1143.33,23.28 1155,23.82 C1166.67,24.36 1178.33,24.86 1190,25.19 C1201.67,25.52 1213.33,25.68 1225,25.74 C1236.67,25.8 1248.33,25.78 1260,25.78 V60 H0 V26.19 Z';
const WAVE_FRONT_PATH =
  'M0,38.05 C11.67,38.19 23.33,38.2 35,38.12 C46.67,38.05 58.33,37.9 70,37.76 C81.67,37.63 93.33,37.51 105,37.45 C116.67,37.38 128.33,37.38 140,37.39 C151.67,37.41 163.33,37.44 175,37.41 C186.67,37.39 198.33,37.29 210,37.08 C221.67,36.87 233.33,36.53 245,36.09 C256.67,35.66 268.33,35.12 280,34.59 C291.67,34.05 303.33,33.52 315,33.12 C326.67,32.72 338.33,32.44 350,32.35 C361.67,32.26 373.33,32.36 385,32.62 C396.67,32.87 408.33,33.28 420,33.73 C431.67,34.19 443.33,34.69 455,35.12 C466.67,35.56 478.33,35.92 490,36.19 C501.67,36.45 513.33,36.6 525,36.7 C536.67,36.79 548.33,36.82 560,36.86 C571.67,36.91 583.33,36.97 595,37.1 C606.67,37.23 618.33,37.42 630,37.64 C641.67,37.87 653.33,38.12 665,38.31 C676.67,38.51 688.33,38.63 700,38.62 C711.67,38.6 723.33,38.44 735,38.11 C746.67,37.78 758.33,37.3 770,36.74 C781.67,36.18 793.33,35.55 805,34.96 C816.67,34.38 828.33,33.86 840,33.49 C851.67,33.12 863.33,32.9 875,32.85 C886.67,32.79 898.33,32.9 910,33.1 C921.67,33.3 933.33,33.58 945,33.85 C956.67,34.12 968.33,34.37 980,34.55 C991.67,34.74 1003.33,34.86 1015,34.93 C1026.67,35.01 1038.33,35.05 1050,35.13 C1061.67,35.2 1073.33,35.32 1085,35.53 C1096.67,35.75 1108.33,36.06 1120,36.44 C1131.67,36.83 1143.33,37.28 1155,37.72 C1166.67,38.16 1178.33,38.58 1190,38.86 C1201.67,39.14 1213.33,39.28 1225,39.24 C1236.67,39.2 1248.33,38.96 1260,38.59 V60 H0 V38.05 Z';

const WAVE_BACK_DRIFT = { distance: 80, duration: 2100 };
const WAVE_FRONT_DRIFT = { distance: 100, duration: 1200 };

export function useWaveLoading(isLoading: boolean): {
  isWaveVisible: boolean;
  handleWaveHidden: () => void;
} {
  const [wasLoading, setWasLoading] = useState(isLoading);
  const [isDropping, setIsDropping] = useState(false);
  if (wasLoading !== isLoading) {
    setWasLoading(isLoading);
    setIsDropping(!isLoading);
  }
  const handleWaveHidden = useCallback(() => setIsDropping(false), []);
  return { isWaveVisible: isLoading || isDropping, handleWaveHidden };
}

interface WaveLoadingProps {
  isLoading: boolean;
  backColor: string;
  frontColor: string;
  borderRadius: number;
  onHidden: () => void;
}

export const WaveLoading: React.FC<WaveLoadingProps> = ({
  isLoading,
  backColor,
  frontColor,
  borderRadius,
  onHidden,
}) => {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const level = useSharedValue(0);

  useEffect(() => {
    if (isLoading) {
      level.value = withTiming(1, { duration: RISE_DURATION, easing: Easing.out(Easing.cubic) });
      return;
    }
    level.value = withTiming(
      0,
      { duration: DROP_DURATION, easing: Easing.in(Easing.cubic) },
      finished => {
        if (finished) {
          scheduleOnRN(onHidden);
        }
      },
    );
  }, [isLoading, level, onHidden]);

  useEffect(() => () => cancelAnimation(level), [level]);

  const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    const { width, height } = nativeEvent.layout;
    setSize(current =>
      current?.width === width && current?.height === height ? current : { width, height },
    );
  };

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.clip, { borderRadius }]}
      onLayout={handleLayout}
      pointerEvents="none"
      testID="wave-loading"
    >
      {size && (
        <>
          <Wave
            path={WAVE_BACK_PATH}
            color={backColor}
            drift={WAVE_BACK_DRIFT}
            level={level}
            size={size}
          />
          <Wave
            path={WAVE_FRONT_PATH}
            color={frontColor}
            drift={WAVE_FRONT_DRIFT}
            level={level}
            size={size}
          />
        </>
      )}
    </View>
  );
};

interface WaveProps {
  path: string;
  color: string;
  drift: { distance: number; duration: number };
  level: SharedValue<number>;
  size: { width: number; height: number };
}

const Wave: React.FC<WaveProps> = ({ path, color, drift, level, size }) => {
  const progress = useSharedValue(0);
  const scaleX = Math.max(1, size.width / WAVE_FRAME_WIDTH);
  const width = WAVE_PATH_WIDTH * scaleX;
  const restX = -WAVE_REST_OFFSET * scaleX;
  const driftX = drift.distance * scaleX;

  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, { duration: drift.duration, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(progress);
  }, [progress, drift.duration]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: restX + driftX * (progress.value - 0.5) },
      { translateY: (1 - level.value) * size.height },
    ],
  }));

  return (
    <Animated.View
      style={[
        styles.wave,
        {
          width,
          height: size.height,
          transform: [{ translateX: restX }, { translateY: size.height }],
        },
        animatedStyle,
      ]}
    >
      <Svg
        width={width}
        height={size.height}
        viewBox={`0 0 ${WAVE_PATH_WIDTH} ${WAVE_PATH_HEIGHT}`}
        preserveAspectRatio="none"
      >
        <Path d={path} fill={color} />
      </Svg>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  wave: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
