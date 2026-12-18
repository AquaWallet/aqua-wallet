import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, LayoutChangeEvent, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, G, Path, Pattern, Rect } from 'react-native-svg';
import { CTA_ARTWORK_HEIGHT } from './CtaArtworkFrame';

interface DriftingGlyphFieldProps {
  glyph: string; // path d, authored in its own pixel coordinate box
  gradientId: string; // unique per glyph (avoids cross-field def clashes)
  topColor: string;
  bottomColor: string;
  colGap: number;
  band: number; // vertical spacing between the two staggered bands
  duration?: number;
}

export const DriftingGlyphField: React.FC<DriftingGlyphFieldProps> = ({
  glyph,
  gradientId,
  topColor,
  bottomColor,
  colGap,
  band,
  duration = 6000,
}) => {
  const period = band * 2;
  const fieldTop = -period * 2;
  const fieldHeight = CTA_ARTWORK_HEIGHT + period * 3;
  const [width, setWidth] = useState(0);
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(drift, {
        toValue: 1,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [drift, duration]);

  const tileGlyphs = [
    [0, 0],
    [colGap / 2, band],
  ].flatMap(([x, y]) => [
    [x, y],
    [x - colGap, y],
    [x, y - period],
    [x - colGap, y - period],
  ]);
  const patternId = `${gradientId}Tile`;

  const translateY = drift.interpolate({ inputRange: [0, 1], outputRange: [0, period] });

  return (
    <Animated.View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.field, { top: fieldTop, height: fieldHeight, transform: [{ translateY }] }]}
      pointerEvents="none"
    >
      {width > 0 && (
        <Svg width={width} height={fieldHeight}>
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={topColor} />
              <Stop offset="1" stopColor={bottomColor} />
            </LinearGradient>
            <Pattern id={patternId} patternUnits="userSpaceOnUse" width={colGap} height={period}>
              {tileGlyphs.map(([x, y]) => (
                <G key={`${x}:${y}`} transform={`translate(${x}, ${y})`} opacity={0.4}>
                  <Path d={glyph} fill={`url(#${gradientId})`} />
                </G>
              ))}
            </Pattern>
          </Defs>
          <Rect width={width} height={fieldHeight} fill={`url(#${patternId})`} />
        </Svg>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  field: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
});
