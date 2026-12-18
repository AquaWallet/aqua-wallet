import React, { useCallback } from 'react';
import {
  Animated,
  DimensionValue,
  LayoutChangeEvent,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useAquaTheme } from '../../theme/theme';
import { useShimmerValue } from './ShimmerAnimation';

interface AquaSkeletonPrimitiveProps {
  width: DimensionValue;
  height: number;
  borderRadius?: number;
  style?: ViewStyle;
}

export const AquaSkeletonPrimitive: React.FC<AquaSkeletonPrimitiveProps> = ({
  width,
  height,
  borderRadius = 4,
  style,
}) => {
  const { theme } = useAquaTheme();
  const shimmerValue = useShimmerValue();

  const [measuredWidth, setMeasuredWidth] = React.useState(0);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    setMeasuredWidth(e.nativeEvent.layout.width);
  }, []);

  const baseColor = theme.colors.surfaceSecondary;
  const highlightColor = theme.colors.surfaceTertiary;

  // Translate the gradient from -width to +width across the element
  const translateX = shimmerValue.interpolate({
    inputRange: [0, 1],
    outputRange: [-measuredWidth, measuredWidth],
  });

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.container,
        {
          width,
          height,
          borderRadius,
          backgroundColor: baseColor,
        },
        style,
      ]}
    >
      {measuredWidth > 0 && (
        <Animated.View
          style={[
            styles.shimmer,
            {
              width: measuredWidth,
              transform: [{ translateX }],
            },
          ]}
        >
          <LinearGradient
            colors={[baseColor, highlightColor, baseColor]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  shimmer: {
    ...StyleSheet.absoluteFill,
  },
});
