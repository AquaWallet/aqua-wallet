import React from 'react';
import { StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useAquaTheme } from '../../theme/theme';
import { withOpacity } from '../../theme/colors';
import AquaBackdropBlurView from '../GlassBlur/AquaBackdropBlurViewNativeComponent';

const RAMP_FADE_ALPHAS = [1, 0.905, 0.705, 0.485, 0.295, 0.156, 0.069, 0.023, 0.005, 0];

export interface AquaHeaderBackdropProps {
  height: number;
  rampSolidEnd: number;
  rampFadeEnd: number;
  blur?: { sigma: number; fullEnd: number };
}

export const AquaHeaderBackdrop: React.FC<AquaHeaderBackdropProps> = ({
  height,
  rampSolidEnd,
  rampFadeEnd,
  blur,
}) => {
  const { theme } = useAquaTheme();
  const toFraction = (y: number) => Math.min(Math.max(y / height, 0), 1);
  const fadeStart = toFraction(rampSolidEnd);
  const fadeEnd = toFraction(rampFadeEnd);
  const lastFadeIndex = RAMP_FADE_ALPHAS.length - 1;
  const locations = [
    0,
    ...RAMP_FADE_ALPHAS.map(
      (_, index) => fadeStart + ((fadeEnd - fadeStart) * index) / lastFadeIndex,
    ),
    1,
  ];
  const colors = [1, ...RAMP_FADE_ALPHAS, 0].map(alpha =>
    withOpacity(theme.colors.surfaceBackground, alpha),
  );

  return (
    <View style={[styles.backdrop, { height }]} pointerEvents="none">
      {blur && (
        <AquaBackdropBlurView
          blurRadius={blur.sigma}
          fadeStart={toFraction(blur.fullEnd)}
          isDark={theme.type === 'dark'}
          style={StyleSheet.absoluteFill}
        />
      )}
      <LinearGradient style={StyleSheet.absoluteFill} colors={colors} locations={locations} />
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
