import React from 'react';
import { TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon/AquaIcon';

export interface VisibilityToggleButtonProps {
  isBalanceVisible: boolean;
  onBalanceVisibilityChanged?: (visible: boolean) => void;
  size?: number;
  style?: ViewStyle;
}

export const VisibilityToggleButton: React.FC<VisibilityToggleButtonProps> = ({
  isBalanceVisible,
  onBalanceVisibilityChanged,
  size = 16,
  style,
}) => {
  const { theme } = useAquaTheme();

  const handlePress = () => {
    onBalanceVisibilityChanged?.(!isBalanceVisible);
  };

  return (
    <TouchableOpacity onPress={handlePress} activeOpacity={0.7} style={[styles.container, style]}>
      {isBalanceVisible ? (
        <AquaIcon.eyeOpen color={theme.colors.textPrimary} size={size} />
      ) : (
        <AquaIcon.eyeClose color={theme.colors.textPrimary} size={size} />
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 4,
    borderRadius: 100,
  },
});
