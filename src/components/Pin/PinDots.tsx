import React, { useEffect, useRef } from 'react';
import { View, Animated, StyleSheet } from 'react-native';
import { AquaIcon } from '../Icon';
import { PIN_CONFIG } from '../../services/storage/types';
import { AquaPrimitiveColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';

const { palatinateBlue750 } = AquaPrimitiveColors;

export interface PinDotsProps {
  filledCount: number;
  total?: number;
  /** Triggers horizontal shake animation on error */
  isError?: boolean;
}

export const PinDots: React.FC<PinDotsProps> = ({
  filledCount,
  total = PIN_CONFIG.PIN_LENGTH,
  isError = false,
}) => {
  const shakeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isError) {
      Animated.sequence([
        Animated.timing(shakeAnim, {
          toValue: 12,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: -12,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: 8,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: -8,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: 4,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: 0,
          duration: 50,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [isError, shakeAnim]);

  return (
    <Animated.View style={[styles.container, { transform: [{ translateX: shakeAnim }] }]}>
      {Array.from({ length: total }, (_, index) => (
        <View key={index} style={[styles.dot, index >= filledCount && styles.emptyDot]}>
          <AquaIcon.circleFilled color={palatinateBlue750} size={16} />
        </View>
      ))}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.m2,
  },
  dot: {
    width: 16,
    height: 16,
  },
  emptyDot: {
    opacity: 0.32,
  },
});
