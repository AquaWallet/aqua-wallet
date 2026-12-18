/**
 * Horizontal step pager without swipe gestures: steps advance only through the
 * caller's Continue/Back controls.
 */

import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';

const SLIDE_DURATION_MS = 300;

export interface AquaPagerProps {
  /** 0-indexed current step */
  currentStep: number;
  numSteps: number;
  /** One element per step, length must equal numSteps */
  children: React.ReactNode[];
}

export const AquaPager: React.FC<AquaPagerProps> = ({ currentStep, numSteps, children }) => {
  const { width } = useWindowDimensions();
  const slideAnim = useRef(new Animated.Value(-width * currentStep)).current;

  useEffect(() => {
    Animated.timing(slideAnim, {
      toValue: -width * currentStep,
      duration: SLIDE_DURATION_MS,
      useNativeDriver: true,
    }).start();
  }, [currentStep, width, slideAnim]);

  return (
    <View style={styles.pagerClip}>
      <Animated.View
        style={[
          styles.pagerTrack,
          { width: width * numSteps, transform: [{ translateX: slideAnim }] },
        ]}
      >
        {children.map((child, index) => (
          <View key={index} style={[styles.slide, { width }]}>
            {child}
          </View>
        ))}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  pagerClip: {
    flex: 1,
    overflow: 'hidden',
  },
  pagerTrack: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  // Width alone is not enough — without an explicit height, flex children inside
  // the slide (ScrollView / numpad) collapse to 0 and the page looks empty.
  slide: {
    height: '100%',
  },
});
