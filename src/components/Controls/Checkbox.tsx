import React from 'react';
import { TouchableOpacity, View, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';

const CHECKBOX_SIZE = 20;
const CHECKBOX_BORDER_RADIUS = 4;

export interface AquaCheckboxProps {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  style?: ViewStyle;
}

export const AquaCheckbox: React.FC<AquaCheckboxProps> = ({
  value,
  onValueChange,
  disabled = false,
  style,
}) => {
  const { theme } = useAquaTheme();

  const handlePress = () => {
    if (!disabled) {
      onValueChange?.(!value);
    }
  };

  const containerStyle: ViewStyle = {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    borderRadius: CHECKBOX_BORDER_RADIUS,
    borderWidth: 2,
    borderColor: value ? theme.colors.accentBrand : theme.colors.surfaceBorderSecondary,
    backgroundColor: value ? theme.colors.accentBrand : 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    opacity: disabled ? 0.5 : 1,
    ...style,
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      disabled={disabled}
      activeOpacity={0.7}
      style={containerStyle}
    >
      {value && (
        <View style={styles.checkmarkContainer}>
          <View
            style={[
              styles.checkmarkLine,
              {
                width: 3,
                height: 7,
                borderBottomWidth: 2,
                borderRightWidth: 2,
                borderColor: theme.colors.textInverse,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  checkmarkContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkmarkLine: {
    marginBottom: 2,
  },
});
