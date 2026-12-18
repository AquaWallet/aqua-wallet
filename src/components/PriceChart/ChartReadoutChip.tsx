import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';

export interface ChartReadoutChipProps {
  primaryText: string;
  secondaryText: string;
  primaryColor?: string;
  secondaryColor?: string;
}

export const ChartReadoutChip: React.FC<ChartReadoutChipProps> = ({
  primaryText,
  secondaryText,
  primaryColor,
  secondaryColor,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: theme.colors.surfaceSecondary,
          borderColor: theme.colors.surfaceBorderSecondary,
        },
      ]}
      pointerEvents="none"
    >
      <AquaText.caption1SemiBold
        text={primaryText}
        maxLines={1}
        style={{ color: primaryColor ?? theme.colors.textPrimary }}
      />
      <AquaText.caption2
        text={secondaryText}
        maxLines={1}
        style={{ color: secondaryColor ?? theme.colors.textSecondary }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    alignItems: 'flex-end',
    gap: 2,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
});
