import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { withRgbaAlpha } from '../../theme/colors';
import AquaBackdropBlurView from '../GlassBlur/AquaBackdropBlurViewNativeComponent';
import { useIsBackdropBlurSupported } from '../GlassBlur/backdropBlur';

// Lighter than Figma's Glass Bar blur of 20, which smears small rows into a flat fill.
const GLASS_BLUR_SIGMA = 4;
const UNBLURRED_GLASS_ALPHA = 0.9;

export interface AquaGlassBackdropProps {
  borderRadius: number;
}

export const AquaGlassBackdrop: React.FC<AquaGlassBackdropProps> = ({ borderRadius }) => {
  const { theme } = useAquaTheme();
  const isBlurred = useIsBackdropBlurSupported();

  return (
    <View style={[StyleSheet.absoluteFill, styles.clip, { borderRadius }]} pointerEvents="none">
      {isBlurred ? (
        <>
          <AquaBackdropBlurView
            blurRadius={GLASS_BLUR_SIGMA}
            fadeStart={1}
            isDark={theme.type === 'dark'}
            style={StyleSheet.absoluteFill}
          />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.glassSurface }]} />
        </>
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: withRgbaAlpha(theme.colors.glassSurface, UNBLURRED_GLASS_ALPHA),
            },
          ]}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
});
