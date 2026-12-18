import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { AquaGlowGradient, AquaGlowPalette } from '../../Gradient/AquaGlowGradient';
import { spacing } from '../../../theme/spacing';

export const CTA_ARTWORK_HEIGHT = 200;
export const CTA_ARTWORK_MIN_HEIGHT = 120;
// Design-space width the waves paths are authored against.
export const CTA_ARTWORK_DESIGN_WIDTH = 343;

const DEFAULT_BACKGROUND: AquaGlowPalette = {
  base: {
    colors: [
      AquaPrimitiveColors.bitcoin400,
      AquaPrimitiveColors.bitcoin500,
      AquaPrimitiveColors.bitcoin600,
    ],
    locations: [0, 0.55, 1],
    start: { x: 1, y: 0 },
    end: { x: 0, y: 1 },
  },
  // Artwork-intrinsic glow, not a themeable token.
  glows: [{ color: '#FF6A33', cx: '28%', cy: '100%', r: '80%', opacity: 0.55 }],
};

interface CtaArtworkFrameProps {
  children?: React.ReactNode;
  style?: ViewStyle;
  showDefaultBackground?: boolean;
  height?: number;
}

export const CtaArtworkFrame: React.FC<CtaArtworkFrameProps> = ({
  children,
  style,
  showDefaultBackground = true,
  height = CTA_ARTWORK_HEIGHT,
}) => (
  <View style={[styles.frame, { height }, style]}>
    {showDefaultBackground && <AquaGlowGradient palette={DEFAULT_BACKGROUND} />}
    {children}
  </View>
);

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    borderRadius: spacing.m1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
