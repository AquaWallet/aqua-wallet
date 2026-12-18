import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, Text, Platform } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';

export interface AquaToastProps {
  message: string;
  duration?: number;
  bottomOffset?: number;
  onHide?: () => void;
}

const DEFAULT_DURATION = 4000; // 4 seconds
const ANIMATION_DURATION = 300;
const TOAST_SCREEN_PADDING = 16;

export const AquaToast: React.FC<AquaToastProps> = ({
  message,
  duration = DEFAULT_DURATION,
  bottomOffset = TOAST_SCREEN_PADDING,
  onHide,
}) => {
  const { theme } = useAquaTheme();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: ANIMATION_DURATION,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: ANIMATION_DURATION,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: ANIMATION_DURATION,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 20,
          duration: ANIMATION_DURATION,
          useNativeDriver: true,
        }),
      ]).start(() => {
        onHide?.();
      });
    }, duration);

    return () => clearTimeout(timer);
  }, [fadeAnim, translateY, duration, onHide]);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          opacity: fadeAnim,
          transform: [{ translateY }],
          bottom: bottomOffset,
        },
      ]}
    >
      <View
        style={[
          styles.toast,
          {
            backgroundColor:
              theme.type === 'light' ? 'rgba(0, 0, 0, 0.8)' : 'rgba(255, 255, 255, 0.15)',
          },
        ]}
      >
        <Text
          style={[
            AquaTypography.body2Medium,
            {
              color: theme.type === 'light' ? '#FFFFFF' : theme.colors.textPrimary,
              includeFontPadding: false,
            },
          ]}
          maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
        >
          {message}
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 9999,
  },
  toast: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 32,
    maxWidth: '100%',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 8,
      },
      android: {
        elevation: 8,
      },
    }),
  },
});
