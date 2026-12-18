import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { AquaPrimitiveColors } from '../../theme/colors';
import type { ThemeSkin } from '../../theme/theme';

export interface SkinSwatchColorPair {
  light: string;
  dark: string;
}

/** Fixed preview color pairs for each available skin — used only in the skin selector UI. */
export const SkinSwatchColors = {
  default: {
    light: AquaPrimitiveColors.gray100,
    dark: AquaPrimitiveColors.gray900,
  },
  aquaBlue: {
    light: AquaPrimitiveColors.aquaBlue300,
    dark: AquaPrimitiveColors.aquaBlue800,
  },
} as const satisfies Record<ThemeSkin, SkinSwatchColorPair>;

export interface SkinSwatchProps {
  colors: SkinSwatchColorPair;
  size?: number;
  style?: ViewStyle;
}

export const SkinSwatch: React.FC<SkinSwatchProps> = ({ colors, size = 24, style }) => (
  <View style={[styles.container, { width: size, height: size, borderRadius: size / 6 }, style]}>
    <View style={[styles.half, { backgroundColor: colors.light }]} />
    <View style={[styles.half, { backgroundColor: colors.dark }]} />
  </View>
);

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    flexDirection: 'row',
  },
  half: {
    flex: 1,
  },
});
