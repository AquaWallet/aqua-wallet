import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { withRgbaAlpha } from '../../theme/colors';
import AquaGlassBlurView from '../GlassBlur/AquaGlassBlurViewNativeComponent';

const ANDROID_GLASS_ALPHA = 0.9;

export interface AquaGlassBackdropProps {
  borderRadius: number;
}

export const AquaGlassBackdrop: React.FC<AquaGlassBackdropProps> = ({ borderRadius }) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[StyleSheet.absoluteFill, styles.clip, { borderRadius }]} pointerEvents="none">
      {Platform.OS === 'ios' ? (
        <>
          <AquaGlassBlurView isDark={theme.type === 'dark'} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.glassSurface }]} />
        </>
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: withRgbaAlpha(theme.colors.glassSurface, ANDROID_GLASS_ALPHA) },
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
