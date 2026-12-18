import React from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';

type HeroCardBackgroundProps =
  | { background: React.ReactNode; gradientHighlight?: never; gradientBase?: never }
  | { background?: never; gradientHighlight: string; gradientBase: string };

export type HeroCardProps = HeroCardBackgroundProps & {
  icon: React.ReactNode;
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: ViewStyle;
};

export const HeroCard: React.FC<HeroCardProps> = ({
  gradientHighlight,
  gradientBase,
  background,
  icon,
  width,
  height = 160,
  borderRadius = 16,
  style,
}) => (
  <View style={[styles.container, { width, height, borderRadius }, style]}>
    {background ? (
      <View style={StyleSheet.absoluteFill}>{background}</View>
    ) : gradientHighlight && gradientBase ? (
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height={height}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <Defs>
          <RadialGradient id="heroCardBg" cx="75%" cy="25%" r="70%" gradientUnits="userSpaceOnUse">
            <Stop offset="0%" stopColor={gradientHighlight} />
            <Stop offset="100%" stopColor={gradientBase} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#heroCardBg)" />
      </Svg>
    ) : null}
    {icon}
  </View>
);

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
