import React from 'react';
import { View, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';

const DEFAULT_BORDER_RADIUS = 12;
const DEFAULT_PADDING = 16;

export interface AquaSurfaceProps {
  children: React.ReactNode;
  borderRadius?: number;
  padding?: number;
  backgroundColor?: string;
  bordered?: boolean;
  elevated?: boolean;
  style?: ViewStyle;
}

export const AquaSurface: React.FC<AquaSurfaceProps> = ({
  children,
  borderRadius = DEFAULT_BORDER_RADIUS,
  padding = DEFAULT_PADDING,
  backgroundColor,
  bordered = false,
  elevated = true,
  style,
}) => {
  const { theme } = useAquaTheme();

  const containerStyle: ViewStyle = {
    backgroundColor: backgroundColor || theme.colors.surfacePrimary,
    borderRadius,
    padding,
    ...(bordered && {
      borderWidth: 1,
      borderColor: theme.colors.surfaceBorderPrimary,
    }),
    ...(elevated && theme.boxShadow),
    ...style,
  };

  return <View style={containerStyle}>{children}</View>;
};
