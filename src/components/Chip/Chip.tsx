import React from 'react';
import { TouchableOpacity, View, StyleSheet, ViewStyle } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';
import { glassSurfaceShadow } from '../../theme/shadow';

const CHIP_BORDER_RADIUS = 32;

export type AquaChipVariant = 'normal' | 'success' | 'error' | 'accent';

export interface AquaChipProps {
  label?: string;
  text?: string; // Alternative prop name for compatibility
  variant?: AquaChipVariant;
  icon?: React.ReactNode;
  compact?: boolean;
  onTap?: () => void;
  onPress?: () => void; // Alternative prop name for compatibility
  disabled?: boolean;
  style?: ViewStyle;
}

const AquaChipComponent: React.FC<AquaChipProps> = ({
  label,
  text,
  variant = 'normal',
  icon,
  compact = false,
  onTap,
  onPress,
  disabled = false,
  style,
}) => {
  const { theme } = useAquaTheme();
  const displayText = label || text || '';
  const handlePress = onTap || onPress;

  const getBackgroundColor = (): string => {
    switch (variant) {
      case 'success':
        return theme.colors.chipSuccessBackgroundColor;
      case 'error':
        return theme.colors.chipErrorBackgroundColor;
      case 'accent':
        // Figma: rgba(0,154,214,0.16) = accentBrandTransparent
        return theme.colors.accentBrandTransparent;
      default:
        return theme.colors.surfaceSecondary;
    }
  };

  const getTextColor = (): string => {
    switch (variant) {
      case 'success':
        return theme.colors.chipSuccessForegroundColor;
      case 'error':
        return theme.colors.chipErrorForegroundColor;
      case 'accent':
        return theme.colors.accentBrand;
      default:
        return theme.colors.textPrimary;
    }
  };

  const containerStyle: ViewStyle = {
    paddingHorizontal: compact ? 8 : 16,
    paddingVertical: 4,
    borderRadius: CHIP_BORDER_RADIUS,
    backgroundColor: getBackgroundColor(),
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    ...(variant === 'normal' && {
      shadowColor: 'rgba(0, 0, 0, 0.26)',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 1,
      shadowRadius: 8,
      elevation: 8,
    }),
    ...(variant !== 'normal' && glassSurfaceShadow),
    ...(disabled && { opacity: 0.5 }),
    ...style,
  };

  const TextComponent = compact ? AquaText.caption1SemiBold : AquaText.body2SemiBold;

  const content = (
    <>
      <TextComponent text={displayText} style={{ color: getTextColor() }} />
      {icon && <View style={styles.iconContainer}>{icon}</View>}
    </>
  );

  if (handlePress) {
    return (
      <TouchableOpacity
        style={containerStyle}
        onPress={handlePress}
        activeOpacity={0.7}
        disabled={disabled}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return <View style={containerStyle}>{content}</View>;
};

export const AquaChip = {
  normal: (props: Omit<AquaChipProps, 'variant'>) => (
    <AquaChipComponent {...props} variant="normal" />
  ),
  success: (props: Omit<AquaChipProps, 'variant'>) => (
    <AquaChipComponent {...props} variant="success" />
  ),
  error: (props: Omit<AquaChipProps, 'variant'>) => (
    <AquaChipComponent {...props} variant="error" />
  ),
  accent: (props: Omit<AquaChipProps, 'variant'>) => (
    <AquaChipComponent {...props} variant="accent" />
  ),
};

const styles = StyleSheet.create({
  iconContainer: {
    marginLeft: 4,
  },
});
