import React from 'react';
import { DimensionValue, View, ViewStyle } from 'react-native';
import { AquaSkeletonPrimitive } from './AquaSkeletonPrimitive';
import { ShimmerProvider } from './ShimmerAnimation';
import { useTranslation } from '../../services';

interface BoxProps {
  width: DimensionValue;
  height: number;
  borderRadius?: number;
  style?: ViewStyle;
}

const Box: React.FC<BoxProps> = ({ width, height, borderRadius = 4, style }) => (
  <AquaSkeletonPrimitive width={width} height={height} borderRadius={borderRadius} style={style} />
);

interface TextProps {
  /** Width of a single line (or each line when `lines` > 1). */
  width?: DimensionValue;
  height?: number;
  lines?: number;
  lineSpacing?: number;
  /** Width of the last line when `lines` > 1. */
  lastLineWidth?: DimensionValue;
  style?: ViewStyle;
}

const Text: React.FC<TextProps> = ({
  width = '100%',
  height = 16,
  lines = 1,
  lineSpacing = 8,
  lastLineWidth = '60%',
  style,
}) => {
  if (lines <= 1) {
    return <AquaSkeletonPrimitive width={width} height={height} borderRadius={4} style={style} />;
  }

  return (
    <View style={style}>
      {Array.from({ length: lines }).map((_, index) => {
        const isLast = index === lines - 1;
        return (
          <AquaSkeletonPrimitive
            key={index}
            width={isLast ? lastLineWidth : width}
            height={height}
            borderRadius={4}
            style={index > 0 ? { marginTop: lineSpacing } : undefined}
          />
        );
      })}
    </View>
  );
};

interface CircleProps {
  size: number;
  style?: ViewStyle;
}

const Circle: React.FC<CircleProps> = ({ size, style }) => (
  <AquaSkeletonPrimitive width={size} height={size} borderRadius={size / 2} style={style} />
);

interface GroupProps {
  children: React.ReactNode;
  gap?: number;
  style?: ViewStyle;
}

const Group: React.FC<GroupProps> = ({ children, gap, style }) => {
  const { t } = useTranslation();
  return (
    <ShimmerProvider>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t('loading')}
        style={[gap !== undefined ? { gap } : undefined, style]}
      >
        {children}
      </View>
    </ShimmerProvider>
  );
};

export const AquaSkeleton = {
  Box,
  Text,
  Circle,
  Group,
} as const;
