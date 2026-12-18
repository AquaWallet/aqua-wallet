import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';

export type AquaChipLabelVariant = 'normal' | 'success' | 'warning' | 'error';

export interface AquaChipLabelProps {
  message: string;
  variant?: AquaChipLabelVariant;
  maxLines?: number;
  style?: ViewStyle;
}

export const AquaChipLabel: React.FC<AquaChipLabelProps> = ({
  message,
  variant = 'normal',
  maxLines,
  style,
}) => {
  const { theme } = useAquaTheme();

  const getBackgroundColor = (): string => {
    switch (variant) {
      case 'success':
        return theme.colors.accentSuccessTransparent;
      case 'warning':
        return theme.colors.accentWarningTransparent;
      case 'error':
        return theme.colors.accentDangerTransparent;
      default:
        return `${theme.colors.glassInverse}CC`; // CC in hex = 0.8 opacity
    }
  };

  const getTextColor = (): string => {
    switch (variant) {
      case 'success':
        return theme.colors.accentSuccess;
      case 'warning':
        return theme.colors.accentWarning;
      case 'error':
        return theme.colors.accentDanger;
      default:
        return theme.colors.textInverse;
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: getBackgroundColor(),
        },
        style,
      ]}
    >
      <AquaText.caption1SemiBold
        text={message}
        numberOfLines={maxLines}
        style={{
          color: getTextColor(),
          textAlign: 'center',
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 32,
    alignSelf: 'center',
  },
});
