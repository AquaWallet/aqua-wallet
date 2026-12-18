import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import Svg, { Line } from 'react-native-svg';

export interface AquaDividerProps {
  height?: number;
  color?: string;
  style?: ViewStyle;
}

export const AquaDivider: React.FC<AquaDividerProps> = ({ height = 1, color, style }) => {
  const { theme } = useAquaTheme();

  return (
    <View
      style={[
        styles.divider,
        {
          height,
          backgroundColor: color ?? theme.colors.surfaceBorderSecondary,
        },
        style,
      ]}
    />
  );
};

const styles = StyleSheet.create({
  divider: {
    width: '100%',
  },
});

export interface AquaDashedDividerProps {
  color?: string;
  dashLength?: number;
  dashGap?: number;
  strokeWidth?: number;
}

export const AquaDashedDivider: React.FC<AquaDashedDividerProps> = ({
  color,
  dashLength = 4,
  dashGap = 6,
  strokeWidth = 2,
}) => {
  const { theme } = useAquaTheme();

  return (
    <Svg height={strokeWidth} width="100%">
      <Line
        x1="0"
        y1={strokeWidth / 2}
        x2="100%"
        y2={strokeWidth / 2}
        stroke={color ?? theme.colors.surfaceBorderSecondary}
        strokeWidth={strokeWidth}
        strokeDasharray={`${dashLength},${dashGap}`}
      />
    </Svg>
  );
};
