import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { CTA_ARTWORK_HEIGHT } from './CtaArtworkFrame';

const VIEW_WIDTH = 343;
const VIEW_HEIGHT = CTA_ARTWORK_HEIGHT;
const SPACING = 12;
const FOCAL_X = VIEW_WIDTH / 2;
const FOCAL_Y = 208;
const MAX_DIST = 212;
const OPACITY_LEVELS = 24;

// Cream halftone endpoint; artwork-intrinsic, not a themeable token.
const DOT_COLOR_FAR = '#FFF1DF';

interface DotGroup {
  opacity: number;
  d: string;
}

const circlePath = (cx: number, cy: number, r: number) =>
  `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0`;

const DOT_GROUPS: DotGroup[] = (() => {
  const paths = new Map<number, string>();
  for (let y = SPACING / 2; y < VIEW_HEIGHT; y += SPACING) {
    for (let x = SPACING / 2; x < VIEW_WIDTH; x += SPACING) {
      const intensity = 1 - Math.hypot(x - FOCAL_X, y - FOCAL_Y) / MAX_DIST;
      if (intensity <= 0.04) continue;
      const opacity = Math.round((0.25 + intensity * 0.75) * OPACITY_LEVELS) / OPACITY_LEVELS;
      paths.set(opacity, (paths.get(opacity) ?? '') + circlePath(x, y, 0.7 + intensity * 1.9));
    }
  }
  return Array.from(paths, ([opacity, d]) => ({ opacity, d }));
})();

export const DotsLayer: React.FC = () => {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.03] });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity, transform: [{ scale }] }]}
      pointerEvents="none"
    >
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="none"
      >
        <Defs>
          <LinearGradient
            id="ctaDots"
            x1="0"
            y1="0"
            x2="0"
            y2={VIEW_HEIGHT}
            gradientUnits="userSpaceOnUse"
          >
            <Stop offset="0" stopColor={AquaPrimitiveColors.bitcoin400} />
            <Stop offset="1" stopColor={DOT_COLOR_FAR} />
          </LinearGradient>
        </Defs>
        {DOT_GROUPS.map(group => (
          <Path key={group.opacity} d={group.d} fill="url(#ctaDots)" fillOpacity={group.opacity} />
        ))}
      </Svg>
    </Animated.View>
  );
};
