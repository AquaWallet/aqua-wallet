import React from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';

export interface AquaCardProps {
  children: React.ReactNode;
  onTap?: () => void;
  color?: string;
  borderRadius?: number;
  elevation?: number;
  style?: ViewStyle;
}

const AquaCardComponent: React.FC<AquaCardProps> = ({
  children,
  onTap,
  color,
  borderRadius = 12,
  elevation = 4,
  style,
}) => {
  const { theme } = useAquaTheme();

  const containerStyle = [
    styles.container,
    {
      backgroundColor: color || theme.colors.surfacePrimary,
      borderRadius,
      // shadowColor/Offset/Opacity/Radius apply on iOS; elevation covers Android
      shadowColor: 'rgba(0, 0, 0, 0.04)', // AquaPrimitiveColors.shadow
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 1,
      shadowRadius: 16,
      elevation,
    },
    style,
  ].filter(Boolean);

  if (onTap) {
    return (
      <TouchableOpacity onPress={onTap} activeOpacity={0.7} style={containerStyle}>
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={containerStyle}>{children}</View>;
};

// glass and surface are currently identical — both render the same component.
// The split exists so the two can visually diverge later without a call-site change.
export const AquaCard = {
  glass: (props: AquaCardProps) => <AquaCardComponent {...props} />,
  surface: (props: AquaCardProps) => <AquaCardComponent {...props} />,
};

const styles = StyleSheet.create({
  container: {
    // No default padding - child components handle their own padding
    overflow: 'hidden',
  },
});
