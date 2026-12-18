/**
 * Crossfade primitives for the pending → confirmed transaction transition.
 * `CrossfadeSwitch` — same height, different width (e.g. "Sending" → "Sent").
 * `CrossfadeReveal` — different height (e.g. progress bar → timestamp); the
 * persistent `to` node defines the box, `from` is overlaid and unmounts once hidden.
 */

import React, { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

const DURATION = 300;

/** Drives a 1 (active) ↔ 0 (inactive) progress value, animating on `active` flips. */
function useCrossfade(active: boolean, duration: number, delay: number) {
  const progress = useRef(new Animated.Value(active ? 1 : 0)).current;
  const inverseProgress = useRef(
    progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
  ).current;
  const [transitioning, setTransitioning] = useState(false);
  const prevActiveRef = useRef(active);
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    if (prevActiveRef.current === active) {
      return;
    }
    prevActiveRef.current = active;

    if (reducedMotion) {
      progress.setValue(active ? 1 : 0);
      setTransitioning(false);
      return;
    }

    setTransitioning(true);
    const anim = Animated.timing(progress, {
      toValue: active ? 1 : 0,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) {
        setTransitioning(false);
      }
    });
    return () => anim.stop();
  }, [active, duration, delay, progress, reducedMotion]);

  return { progress, inverseProgress, transitioning };
}

interface CrossfadeSwitchProps {
  /** true → show `first`; false → show `second`. A change crossfades between them. */
  showFirst: boolean;
  first: React.ReactNode;
  second: React.ReactNode;
  duration?: number;
  /** Delay before the fade starts, in ms (e.g. to let a progress bar complete). */
  delay?: number;
}

export const CrossfadeSwitch: React.FC<CrossfadeSwitchProps> = ({
  showFirst,
  first,
  second,
  duration = DURATION,
  delay = 0,
}) => {
  const { progress, inverseProgress, transitioning } = useCrossfade(showFirst, duration, delay);
  const renderFirst = showFirst || transitioning;
  const renderSecond = !showFirst || transitioning;

  return (
    <View>
      {renderFirst && (
        <Animated.View
          style={transitioning ? { opacity: progress } : undefined}
          accessibilityElementsHidden={!showFirst}
          importantForAccessibility={!showFirst ? 'no-hide-descendants' : 'auto'}
        >
          {first}
        </Animated.View>
      )}
      {renderSecond && (
        <Animated.View
          pointerEvents={transitioning ? 'none' : undefined}
          accessibilityElementsHidden={showFirst}
          importantForAccessibility={showFirst ? 'no-hide-descendants' : 'auto'}
          style={
            transitioning ? [StyleSheet.absoluteFill, { opacity: inverseProgress }] : undefined
          }
        >
          {second}
        </Animated.View>
      )}
    </View>
  );
};

interface CrossfadeRevealProps {
  /** true → show the transient `from`; false → show the persistent `to`. */
  active: boolean;
  /** Transient content (e.g. the progress bar). Overlaid; unmounts once hidden. */
  from: React.ReactNode;
  /** Persistent content (e.g. the timestamp). Always in flow — defines the box. */
  to: React.ReactNode;
  duration?: number;
  /** Delay before the fade starts, in ms (e.g. to let a progress bar complete). */
  delay?: number;
}

export const CrossfadeReveal: React.FC<CrossfadeRevealProps> = ({
  active,
  from,
  to,
  duration = DURATION,
  delay = 0,
}) => {
  const { progress, inverseProgress, transitioning } = useCrossfade(active, duration, delay);
  const renderFrom = active || transitioning;

  return (
    <View>
      <Animated.View
        style={{ opacity: inverseProgress }}
        accessibilityElementsHidden={active}
        importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}
      >
        {to}
      </Animated.View>
      {renderFrom && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden={!active}
          importantForAccessibility={!active ? 'no-hide-descendants' : 'auto'}
          style={[StyleSheet.absoluteFill, styles.center, { opacity: progress }]}
        >
          {from}
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  center: { justifyContent: 'center' },
});
