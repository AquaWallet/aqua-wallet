import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Animated,
  StyleSheet,
  ViewStyle,
  Dimensions,
  PanResponder,
  PanResponderGestureState,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { WaveLoading, useWaveLoading } from '../Animated/WaveLoading';

const SLIDER_TRIGGER_THRESHOLD = 0.75;
const SLIDER_DRAG_GAIN = 2.5;
const SLIDER_ANIMATION_DURATION = 600;
export const SLIDER_DEFAULT_THUMB_SIZE = 56;
const SLIDER_DEFAULT_THUMB_WIDTH = 72;

export type ConfirmationSliderState = 'initial' | 'inProgress' | 'completed' | 'error';

export interface ConfirmationSliderProps {
  text: string;
  onConfirm: () => void;
  enabled?: boolean;
  sliderState?: ConfirmationSliderState;
  width?: number;
  height?: number;
  thumbWidth?: number;
  thumbHeight?: number;
  style?: ViewStyle;
}

export const ConfirmationSlider: React.FC<ConfirmationSliderProps> = ({
  text,
  onConfirm,
  enabled = true,
  sliderState = 'initial',
  width,
  height = SLIDER_DEFAULT_THUMB_SIZE,
  thumbWidth = SLIDER_DEFAULT_THUMB_WIDTH,
  thumbHeight = SLIDER_DEFAULT_THUMB_SIZE,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { width: screenWidth } = Dimensions.get('window');
  const containerWidth = width || screenWidth - 32;
  const maxSlidePosition = containerWidth - thumbWidth;

  const position = useRef(new Animated.Value(0)).current;
  const [currentPosition, setCurrentPosition] = useState(0);
  const { isWaveVisible, handleWaveHidden } = useWaveLoading(sliderState === 'inProgress');

  // Use refs to track props so PanResponder can access current values
  // (PanResponder is created once and would otherwise capture stale closures)
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  useEffect(() => {
    if (sliderState === 'initial') {
      Animated.spring(position, {
        toValue: 0,
        useNativeDriver: false,
      }).start();
      setCurrentPosition(0);
    }
  }, [sliderState, position]);

  const thumbPositionFor = (gestureState: PanResponderGestureState) =>
    Math.max(0, Math.min(gestureState.dx * SLIDER_DRAG_GAIN, maxSlidePosition));

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => enabledRef.current,
      onMoveShouldSetPanResponder: () => enabledRef.current,
      onPanResponderGrant: () => {},
      onPanResponderMove: (_, gestureState: PanResponderGestureState) => {
        const newPosition = thumbPositionFor(gestureState);
        position.setValue(newPosition);
        setCurrentPosition(newPosition);
      },
      onPanResponderRelease: (_, gestureState: PanResponderGestureState) => {
        const triggerThreshold = maxSlidePosition * SLIDER_TRIGGER_THRESHOLD;
        const finalPosition = thumbPositionFor(gestureState);

        if (finalPosition > triggerThreshold) {
          Animated.timing(position, {
            toValue: maxSlidePosition,
            duration: SLIDER_ANIMATION_DURATION,
            useNativeDriver: false,
          }).start(() => {
            onConfirmRef.current();
          });
          setCurrentPosition(maxSlidePosition);
        } else {
          Animated.spring(position, {
            toValue: 0,
            useNativeDriver: false,
          }).start();
          setCurrentPosition(0);
        }
      },
    }),
  ).current;

  const percent = currentPosition / maxSlidePosition;
  const textOpacity = 1.0 - Math.min(percent * 2, 1.0);

  const renderThumbIcon = useCallback(() => {
    const iconColor = theme.colors.textInverse;

    switch (sliderState) {
      case 'completed':
        return (
          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
            <Path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" fill={iconColor} />
          </Svg>
        );
      case 'error':
        return (
          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
            <Path
              d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"
              fill={iconColor}
            />
          </Svg>
        );
      default:
        return (
          <Svg width={24} height={24} viewBox="0 0 25 24" fill="none">
            <Path
              d="M20.5 12C20.5 12.1 20.5 12.3 20.4 12.4C20.4 12.5 20.3 12.6 20.2 12.7L13.2 19.7C12.8 20.1 12.2 20.1 11.8 19.7C11.4 19.3 11.4 18.7 11.8 18.3L17.1 13L5.5 13C4.9 13 4.5 12.6 4.5 12C4.5 11.4 4.9 11 5.5 11L17.1 11L11.8 5.7C11.4 5.3 11.4 4.7 11.8 4.3C12.2 3.9 12.8 3.9 13.2 4.3L20.2 11.3C20.3 11.4 20.4 11.5 20.4 11.6C20.5 11.7 20.5 11.9 20.5 12Z"
              fill={iconColor}
            />
          </Svg>
        );
    }
  }, [sliderState, theme]);

  return (
    <View style={[styles.wrapper, style]}>
      <View
        style={[
          styles.container,
          {
            width: containerWidth,
            height,
            borderRadius: height / 2,
            backgroundColor:
              enabled || isWaveVisible
                ? theme.colors.accentBrandTransparent
                : `${theme.colors.surfaceTertiary}80`, // 50% opacity when disabled
          },
        ]}
      >
        {isWaveVisible && (
          <WaveLoading
            isLoading={sliderState === 'inProgress'}
            backColor={theme.colors.accentBrandTransparent}
            frontColor={theme.colors.accentBrandTransparent}
            borderRadius={height / 2}
            onHidden={handleWaveHidden}
          />
        )}
        <View
          style={[
            styles.labelContainer,
            { paddingLeft: thumbWidth },
            isWaveVisible && styles.hidden,
          ]}
          pointerEvents="none"
        >
          <View style={styles.labelLeadingSpace} />
          <Animated.View style={[styles.label, { opacity: textOpacity }]}>
            <AquaText.body1SemiBold
              text={text}
              textAlign="center"
              style={{
                color: enabled ? theme.colors.accentBrand : `${theme.colors.textTertiary}80`,
              }}
            />
          </Animated.View>
          <View style={[styles.labelTrailingSpace, { flexBasis: thumbWidth }]} />
        </View>

        {!isWaveVisible && (
          <>
            <Animated.View
              style={[
                styles.thumb,
                {
                  width: thumbWidth,
                  height: thumbHeight,
                  borderRadius: thumbHeight / 2,
                  backgroundColor: enabled
                    ? theme.colors.accentBrand
                    : theme.colors.surfaceTertiary,
                  opacity: enabled ? 1.0 : 0.5,
                  transform: [{ translateX: position }],
                },
              ]}
            >
              {renderThumbIcon()}
            </Animated.View>

            <Animated.View
              style={[
                styles.touchTarget,
                {
                  width: thumbWidth,
                  height: thumbHeight,
                  transform: [{ translateX: position }],
                },
              ]}
              {...(enabled ? panResponder.panHandlers : {})}
            />
          </>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {},
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
  labelContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelLeadingSpace: {
    flexGrow: 1,
    flexBasis: 0,
  },
  label: {
    maxWidth: '100%',
  },
  hidden: {
    opacity: 0,
  },
  labelTrailingSpace: {
    flexGrow: 1,
    flexShrink: 1,
  },
  thumb: {
    position: 'absolute',
    left: 0,
    top: 0,
    justifyContent: 'center',
    alignItems: 'center',
    // Figma: directional shadow on thumb (4px 0px 16px rgba(0,0,0,0.11))
    shadowColor: 'rgba(0, 0, 0, 0.11)',
    shadowOffset: { width: 4, height: 0 },
    shadowRadius: 16,
    shadowOpacity: 1,
    elevation: 4,
  },
  touchTarget: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
