import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';

export type RingedIconVariant = 'normal' | 'success' | 'danger' | 'warning' | 'info';

export interface AquaRingedIconProps {
  icon: React.ReactNode;
  variant?: RingedIconVariant;
}

export const AquaRingedIcon: React.FC<AquaRingedIconProps> = ({ icon, variant = 'normal' }) => {
  const { theme } = useAquaTheme();

  const colors = useMemo(() => {
    switch (variant) {
      case 'success':
        return {
          outer: theme.colors.accentSuccessTransparent,
          inner: theme.colors.accentSuccess,
        };
      case 'danger':
        return {
          outer: theme.colors.accentDangerTransparent,
          inner: theme.colors.accentDanger,
        };
      case 'warning':
        return {
          outer: theme.colors.accentWarningTransparent,
          inner: theme.colors.accentWarning,
        };
      case 'info':
        return {
          outer: theme.colors.accentBrandTransparent,
          inner: theme.colors.accentBrand,
        };
      case 'normal':
      default:
        return {
          outer: theme.colors.surfaceTertiary,
          inner: theme.colors.surfaceSecondary,
        };
    }
  }, [variant, theme]);

  return (
    <View style={[styles.outer, { backgroundColor: colors.outer }]}>
      <View style={[styles.inner, { backgroundColor: colors.inner }]}>{icon}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    width: 88,
    height: 88,
    padding: 16,
    borderRadius: 100,
  },
  inner: {
    flex: 1,
    padding: 16,
    borderRadius: 100,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
