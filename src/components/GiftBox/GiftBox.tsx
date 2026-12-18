import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import Svg, { Ellipse, Defs, RadialGradient, Stop } from 'react-native-svg';
import GiftBoxBase from '../../../assets/svgs/ln_address_gift_box_base.svg';
import GiftBoxLid from '../../../assets/svgs/ln_address_gift_lid.svg';

// Intrinsic SVG dimensions — match the width/height in each SVG file.
const BASE_WIDTH = 193;
const BASE_HEIGHT = 159;
const LID_WIDTH = 205;
const LID_HEIGHT = 112;

const STACK_WIDTH = LID_WIDTH;
const STACK_HEIGHT = 30 + BASE_HEIGHT;
const BASE_LEFT = (STACK_WIDTH - BASE_WIDTH) / 2;

const SHADOW_WIDTH = 220;
const SHADOW_HEIGHT = 25;
const SHADOW_GAP = 12;

export const GIFT_BOX_LAYOUT_HEIGHT = STACK_HEIGHT + SHADOW_GAP + SHADOW_HEIGHT;

const BOX_SLIDE_DOWN = STACK_HEIGHT * 0.33;

interface Props {
  /** Plays the box-opening animation whenever this flips to true — not just on initial mount. */
  animated: boolean;
  floatOffset?: number;
}

export const GiftBox: React.FC<Props> = ({ animated, floatOffset = 0 }) => {
  const lidOpacity = useRef(new Animated.Value(1)).current;
  const lidTranslateY = useRef(new Animated.Value(0)).current;
  const baseOpacity = useRef(new Animated.Value(1)).current;
  const shadowOpacity = useRef(new Animated.Value(1)).current;
  const boxTranslateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!animated) {
      return;
    }

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(lidTranslateY, {
          toValue: -LID_HEIGHT * 1.5,
          duration: 600,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(lidOpacity, {
          toValue: 0,
          duration: 600,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(baseOpacity, {
          toValue: 0,
          duration: 600,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(shadowOpacity, {
          toValue: 0,
          duration: 600,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(boxTranslateY, {
          toValue: BOX_SLIDE_DOWN,
          duration: 600,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      ]).start();
    }, 300);

    return () => clearTimeout(timer);
  }, [animated, lidTranslateY, lidOpacity, baseOpacity, shadowOpacity, boxTranslateY]);

  return (
    <Animated.View
      style={[styles.column, animated && { transform: [{ translateY: boxTranslateY }] }]}
    >
      <Animated.View
        style={[
          styles.stack,
          !animated && floatOffset !== 0 && { transform: [{ translateY: floatOffset }] },
        ]}
      >
        <Animated.View style={[styles.base, { opacity: baseOpacity }]}>
          <GiftBoxBase width={BASE_WIDTH} height={BASE_HEIGHT} />
        </Animated.View>

        <Animated.View
          style={[
            styles.lid,
            {
              opacity: lidOpacity,
              transform: [{ translateY: lidTranslateY }],
            },
          ]}
        >
          <GiftBoxLid width={LID_WIDTH} height={LID_HEIGHT} />
        </Animated.View>
      </Animated.View>

      <Animated.View style={{ opacity: shadowOpacity, marginTop: SHADOW_GAP }}>
        <Svg width={SHADOW_WIDTH} height={SHADOW_HEIGHT}>
          <Defs>
            <RadialGradient
              id="shadowGrad"
              gradientUnits="objectBoundingBox"
              cx="0.5"
              cy="0.5"
              rx="0.5"
              ry="0.5"
            >
              <Stop offset="0" stopColor="#000000" stopOpacity="0.3" />
              <Stop offset="1" stopColor="#000000" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Ellipse
            cx={SHADOW_WIDTH / 2}
            cy={SHADOW_HEIGHT / 2}
            rx={SHADOW_WIDTH / 2}
            ry={SHADOW_HEIGHT / 2}
            fill="url(#shadowGrad)"
          />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  column: {
    alignItems: 'center',
  },
  stack: {
    width: STACK_WIDTH,
    height: STACK_HEIGHT,
  },
  base: {
    position: 'absolute',
    top: 30,
    left: BASE_LEFT,
  },
  lid: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
