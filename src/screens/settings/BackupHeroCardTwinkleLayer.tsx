import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useIsScreenVisible } from '../../hooks';
import { AquaPrimitiveColors } from '../../theme/colors';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Fixed positions of the 4 real diamond gaps in BACKUP_HERO_GRID_SVG (AquaIcon.tsx) that the design
// twinkles — measured off the grid's actual bevel-cut vertices, confirmed against the reference
// artwork. A 5th grid junction exists geometrically but sits behind the book illustration.
const DOTS = [
  { x: 31.15, y: 30.15 },
  { x: 66.24, y: 135.42 },
  { x: 276.78, y: 100.33 },
  { x: 311.87, y: 65.24 },
];

// Diamond half-width, matching the actual bevel-cut gap size in BACKUP_HERO_GRID_SVG.
const DOT_R = 3.6;

const DIM = 0.15;
const BRIGHT = 0.95;
const MIN_DURATION_MS = 900;
const MAX_DURATION_MS = 1800;
const MIN_DELAY_MS = 0;
const MAX_DELAY_MS = 2400;

const randomInRange = (min: number, max: number) => min + Math.random() * (max - min);

const diamond = (x: number, y: number) =>
  `M${x} ${y - DOT_R} L${x + DOT_R} ${y} L${x} ${y + DOT_R} L${x - DOT_R} ${y} Z`;

interface TwinkleDot {
  x: number;
  y: number;
  anim: Animated.Value;
  duration: number;
  delay: number;
}

function buildTwinkleDots(): TwinkleDot[] {
  return DOTS.map(({ x, y }) => ({
    x,
    y,
    anim: new Animated.Value(DIM),
    duration: randomInRange(MIN_DURATION_MS, MAX_DURATION_MS),
    delay: randomInRange(MIN_DELAY_MS, MAX_DELAY_MS),
  }));
}

export const BackupHeroCardTwinkleLayer: React.FC = () => {
  // Lazy initializer guarantees buildTwinkleDots() (which calls Math.random() and constructs
  // Animated.Value instances) runs exactly once per mount, not on every render.
  const [dots] = useState(buildTwinkleDots);
  const isScreenVisible = useIsScreenVisible();

  useEffect(() => {
    if (!isScreenVisible) return;
    const loops = dots.map(d =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(d.delay),
          Animated.timing(d.anim, {
            toValue: BRIGHT,
            duration: d.duration,
            useNativeDriver: false,
          }),
          Animated.timing(d.anim, { toValue: DIM, duration: d.duration, useNativeDriver: false }),
        ]),
      ),
    );
    loops.forEach(l => l.start());
    return () => {
      loops.forEach(l => l.stop());
      dots.forEach(d => d.anim.setValue(DIM));
    };
  }, [dots, isScreenVisible]);

  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 343 200"
      preserveAspectRatio="xMidYMid slice"
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      {dots.map((d, i) => (
        <AnimatedPath
          key={i}
          d={diamond(d.x, d.y)}
          fill={AquaPrimitiveColors.white}
          opacity={d.anim}
        />
      ))}
    </Svg>
  );
};
