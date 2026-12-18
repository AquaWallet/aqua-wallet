import React from 'react';
import { TouchableOpacity, View, StyleSheet, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useAquaTheme } from '../../theme/theme';

export interface CurrencyToggleButtonProps {
  onPress: () => void;
  disabled?: boolean;
  style?: ViewStyle;
}

export const CurrencyToggleButton: React.FC<CurrencyToggleButtonProps> = ({
  onPress,
  disabled = false,
  style,
}) => {
  const { theme } = useAquaTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[styles.container, style]}
      activeOpacity={0.6}
    >
      <View
        style={[
          styles.button,
          {
            backgroundColor: theme.colors.surfacePrimary,
            borderColor: theme.colors.surfaceTertiary,
          },
        ]}
      >
        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 18a6 6 0 0 1-6-6c0-1 .25-1.97.7-2.8l-1.46-1.46c-.78 1.23-1.24 2.69-1.24 4.26a8 8 0 0 0 8 8v3l4-4-4-4m0-11v-3l-4 4 4 4v-3a6 6 0 0 1 6 6c0 1-.25 1.97-.7 2.8l1.46 1.46c.78-1.23 1.24-2.69 1.24-4.26a8 8 0 0 0-8-8z"
            fill={theme.colors.textPrimary}
          />
        </Svg>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 32,
    height: 32,
  },
  button: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
