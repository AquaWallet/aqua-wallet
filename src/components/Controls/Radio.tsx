import React from 'react';
import { TouchableOpacity, View, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';

export type AquaRadioSize = 'large' | 'small';

export interface AquaRadioProps {
  isSelected?: boolean;
  size?: AquaRadioSize;
  onPress?: () => void;
  style?: ViewStyle;
}

export const AquaRadio: React.FC<AquaRadioProps> = React.memo(
  ({ isSelected = false, size = 'large', onPress, style }) => {
    const { theme } = useAquaTheme();

    // Large: 24x24, border 2 (unselected) or 7 (selected)
    // Small: 18x18, border 1 (unselected) or 5.25 (selected)
    const radioSize = size === 'large' ? 24 : 18;
    const borderWidth = isSelected ? (size === 'large' ? 7 : 5.25) : size === 'large' ? 2 : 1;

    const containerStyle: ViewStyle = {
      width: radioSize,
      height: radioSize,
      borderRadius: radioSize / 2,
      borderWidth,
      borderColor: isSelected ? theme.colors.accentBrand : theme.colors.surfaceBorderSecondary,
      backgroundColor: isSelected ? 'transparent' : theme.colors.surfaceSecondary,
      alignItems: 'center',
      justifyContent: 'center',
      ...style,
    };

    if (onPress) {
      return <TouchableOpacity style={containerStyle} onPress={onPress} activeOpacity={0.7} />;
    }

    return <View style={containerStyle} />;
  },
);
