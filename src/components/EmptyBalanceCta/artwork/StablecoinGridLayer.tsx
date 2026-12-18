import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { useIsScreenVisible } from '../../../hooks';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { CTA_ARTWORK_DESIGN_WIDTH, CTA_ARTWORK_HEIGHT } from './CtaArtworkFrame';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const W = CTA_ARTWORK_DESIGN_WIDTH;
const H = CTA_ARTWORK_HEIGHT;
const CELL = 44;
const DOT_R = 3;
const DIM = 0.22;
const BRIGHT = 0.6;
const TWINKLE_MS = 1500;
const STAGGER_MS = 430;

const V_LINES = Array.from({ length: Math.floor(W / CELL) }, (_, i) => (i + 1) * CELL);
const H_LINES = Array.from({ length: Math.floor(H / CELL) }, (_, i) => (i + 1) * CELL);

const DOTS = [
  { x: CELL, y: CELL },
  { x: CELL * 6, y: CELL },
  { x: CELL * 2, y: CELL * 3 },
  { x: CELL * 7, y: CELL * 2 },
  { x: CELL, y: CELL * 3 },
  { x: CELL * 5, y: CELL * 3 },
  { x: CELL * 3, y: CELL * 3 },
];

const diamond = (x: number, y: number) =>
  `M${x} ${y - DOT_R} L${x + DOT_R} ${y} L${x} ${y + DOT_R} L${x - DOT_R} ${y} Z`;

export const StablecoinGridLayer: React.FC<{ isActive: boolean }> = ({ isActive }) => {
  const anims = useRef(DOTS.map(() => new Animated.Value(DIM))).current;
  const isScreenVisible = useIsScreenVisible();
  const isAnimating = isScreenVisible && isActive;

  useEffect(() => {
    if (!isAnimating) return;
    const loops = anims.map((a, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * STAGGER_MS),
          Animated.timing(a, { toValue: BRIGHT, duration: TWINKLE_MS, useNativeDriver: false }),
          Animated.timing(a, { toValue: DIM, duration: TWINKLE_MS, useNativeDriver: false }),
        ]),
      ),
    );
    loops.forEach(l => l.start());
    return () => {
      loops.forEach(l => l.stop());
      anims.forEach(a => a.setValue(DIM));
    };
  }, [anims, isAnimating]);

  return (
    <Svg
      style={StyleSheet.absoluteFill}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      pointerEvents="none"
    >
      {V_LINES.map(x => (
        <Line
          key={`v${x}`}
          x1={x}
          y1={0}
          x2={x}
          y2={H}
          stroke={AquaPrimitiveColors.white}
          strokeWidth={1}
          opacity={0.08}
        />
      ))}
      {H_LINES.map(y => (
        <Line
          key={`h${y}`}
          x1={0}
          y1={y}
          x2={W}
          y2={y}
          stroke={AquaPrimitiveColors.white}
          strokeWidth={1}
          opacity={0.08}
        />
      ))}
      {DOTS.map((d, i) => (
        <AnimatedPath
          key={`${d.x}:${d.y}`}
          d={diamond(d.x, d.y)}
          fill={AquaPrimitiveColors.white}
          opacity={anims[i]}
        />
      ))}
    </Svg>
  );
};
