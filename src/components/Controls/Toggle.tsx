import React, { useRef, useEffect } from 'react';
import { TouchableOpacity, Animated, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { directionStyle } from '../../theme/rtl';
import { useIsRTL } from '../../i18n/useIsRTL';

const TOGGLE_WIDTH = 40;
const TOGGLE_HEIGHT = 24;
const TOGGLE_PADDING = 3;
const THUMB_SIZE = TOGGLE_HEIGHT - TOGGLE_PADDING * 2;
const ANIMATION_DURATION = 200;
const THUMB_TRAVEL = TOGGLE_WIDTH - THUMB_SIZE - TOGGLE_PADDING * 2;

export interface AquaToggleProps {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  style?: ViewStyle;
}

export const AquaToggle: React.FC<AquaToggleProps> = ({
  value,
  onValueChange,
  disabled = false,
  style,
}) => {
  const { theme } = useAquaTheme();
  const isRTL = useIsRTL();
  const animatedValue = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(animatedValue, {
      toValue: value ? 1 : 0,
      duration: ANIMATION_DURATION,
      useNativeDriver: true,
    }).start();
  }, [value]);

  const handlePress = () => {
    if (!disabled) {
      onValueChange?.(!value);
    }
  };

  // translateX is physical, not direction-aware: in RTL the thumb starts at the right edge.
  const thumbTranslateX = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [0, isRTL ? -THUMB_TRAVEL : THUMB_TRAVEL],
  });

  const trackColor = value ? theme.colors.accentBrand : theme.colors.surfaceBorderSecondary;

  const containerStyle: ViewStyle = {
    width: TOGGLE_WIDTH,
    height: TOGGLE_HEIGHT,
    borderRadius: TOGGLE_HEIGHT / 2,
    backgroundColor: trackColor,
    padding: TOGGLE_PADDING,
    opacity: disabled ? 0.5 : 1,
    ...directionStyle(isRTL),
    ...style,
  };

  const thumbStyle: ViewStyle = {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: theme.colors.surfacePrimary,
    ...theme.boxShadow,
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      disabled={disabled}
      activeOpacity={0.8}
      style={containerStyle}
    >
      <Animated.View
        style={[
          thumbStyle,
          {
            transform: [{ translateX: thumbTranslateX }],
          },
        ]}
      />
    </TouchableOpacity>
  );
};
