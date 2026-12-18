import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useIsScreenVisible } from '../../hooks';

const DOT_COLOR = 'rgba(255,255,255,0.30)';
const DOT_COLOR_SPARSE = 'rgba(255,255,255,0.10)';
const DRIFT_AMPLITUDE = 4;

// [fractional x, fractional y, radius]
const NORMAL_DOTS: [number, number, number][] = [
  [0.15, 0.08, 5.5],
  [0.82, 0.12, 3.5],
  [0.05, 0.25, 2.5],
  [0.9, 0.3, 5.5],
  [0.25, 0.65, 3.5],
  [0.7, 0.6, 2.5],
  [0.1, 0.75, 5.5],
  [0.88, 0.72, 3.5],
  [0.5, 0.88, 2.5],
  [0.35, 0.18, 3.5],
  [0.65, 0.2, 5.5],
  [0.45, 0.45, 2.5],
];

const SPARSE_DOTS: [number, number, number][] = [
  [0.08, 0.06, 5.5],
  [0.92, 0.1, 3.5],
  [0.03, 0.5, 2.5],
  [0.97, 0.45, 5.5],
  [0.08, 0.92, 3.5],
  [0.9, 0.88, 5.5],
  [0.5, 0.96, 2.5],
];

const PHASES = [0.0, 0.5, 1.1, 1.7, 2.3, 2.9, 3.5, 4.1, 4.7, 5.3, 0.8, 1.4];

interface Props {
  sparse?: boolean;
  width: number;
  height: number;
}

export const GiftDotsBackground: React.FC<Props> = ({ sparse = false, width, height }) => {
  const anim = useRef(new Animated.Value(0)).current;
  const dots = sparse ? SPARSE_DOTS : NORMAL_DOTS;
  const color = sparse ? DOT_COLOR_SPARSE : DOT_COLOR;
  const isScreenVisible = useIsScreenVisible();

  useEffect(() => {
    if (!isScreenVisible) return;
    const loop = Animated.loop(
      Animated.timing(anim, {
        toValue: 1,
        duration: 4000,
        useNativeDriver: false,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      anim.setValue(0);
    };
  }, [anim, isScreenVisible]);

  // We render an Animated wrapper that re-renders SVG on each frame via listener
  const [tick, setTick] = React.useState(0);
  useEffect(() => {
    const id = anim.addListener(() => setTick(t => t + 1));
    return () => anim.removeListener(id);
  }, [anim]);

  const t = (anim as unknown as { _value: number })._value * 2 * Math.PI;

  return (
    <View style={[StyleSheet.absoluteFill, styles.container]} pointerEvents="none">
      <Svg width={width} height={height}>
        {dots.map(([fx, fy, r], i) => {
          const phase = i < PHASES.length ? PHASES[i] : 0;
          const dy = Math.sin(t + phase) * DRIFT_AMPLITUDE;
          const dx = Math.cos(t * 0.7 + phase) * DRIFT_AMPLITUDE * 0.5;
          return (
            <Circle
              key={`${i}-${tick}`}
              cx={width * fx + dx}
              cy={height * fy + dy}
              r={r}
              fill={color}
            />
          );
        })}
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
});
