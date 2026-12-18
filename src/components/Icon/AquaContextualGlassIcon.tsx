import React from 'react';
import { TouchableOpacity, ViewStyle } from 'react-native';
import { LightColors } from '../../theme/colors';
import { glassSurfaceShadow } from '../../theme/shadow';

export interface AquaContextualGlassIconProps {
  icon: React.ReactNode;
  size?: number;
  backgroundColor?: string;
  onPress?: () => void;
  style?: ViewStyle;
}

export const AquaContextualGlassIcon: React.FC<AquaContextualGlassIconProps> = ({
  icon,
  size = 48,
  backgroundColor,
  onPress,
  style,
}) => {
  const containerStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: backgroundColor ?? LightColors.glassSurface,
    alignItems: 'center',
    justifyContent: 'center',
  };

  return (
    <TouchableOpacity
      style={[containerStyle, glassSurfaceShadow, style]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      {icon}
    </TouchableOpacity>
  );
};
