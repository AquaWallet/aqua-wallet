import React from 'react';
import { TouchableOpacity, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { glassSurfaceShadow } from '../../theme/shadow';

export interface GlassButtonProps {
  icon: React.ReactNode;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  size?: number;
  disabled?: boolean;
}

export const GlassButton: React.FC<GlassButtonProps> = ({
  icon,
  onPress,
  style,
  size = 48,
  disabled = false,
}) => {
  const { theme } = useAquaTheme();

  return (
    <TouchableOpacity
      style={[
        styles.button,
        glassSurfaceShadow,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.colors.glassSurface,
        },
        disabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
    >
      {icon}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
});
