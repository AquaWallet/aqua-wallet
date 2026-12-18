import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import {
  AquaLinearProgressIndicator,
  LINEAR_PROGRESS_COMPLETE_DURATION,
} from '../../components/Progress/Progress';
import { useIsRTL } from '../../i18n/useIsRTL';

const FADE_DURATION = 300;

interface HomeRefreshBarProps {
  active: boolean;
  // Read when `active` turns false: fade out without the completion sweep.
  interrupted?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const HomeRefreshBar: React.FC<HomeRefreshBarProps> = ({
  active,
  interrupted = false,
  style,
}) => {
  const reducedMotion = useReducedMotion();
  const isRTL = useIsRTL();
  const opacity = useRef(new Animated.Value(1)).current;
  const [isShown, setIsShown] = useState(active);
  const [wasActive, setWasActive] = useState(active);
  const [runKey, setRunKey] = useState(0);
  const [endsWithSweep, setEndsWithSweep] = useState(true);

  if (active !== wasActive) {
    setWasActive(active);
    if (active) {
      setIsShown(true);
      setRunKey(key => key + 1);
    } else {
      setEndsWithSweep(!interrupted);
    }
  }

  useLayoutEffect(() => {
    if (!active) return;
    opacity.stopAnimation();
    opacity.setValue(1);
  }, [active, opacity]);

  useEffect(() => {
    if (active || !isShown) return;
    const finish = Animated.sequence([
      Animated.delay(endsWithSweep ? LINEAR_PROGRESS_COMPLETE_DURATION : 0),
      Animated.timing(opacity, {
        toValue: 0,
        duration: reducedMotion ? 0 : FADE_DURATION,
        useNativeDriver: true,
      }),
    ]);
    finish.start(({ finished }) => {
      if (finished) setIsShown(false);
    });
    return () => finish.stop();
  }, [active, isShown, endsWithSweep, reducedMotion, opacity]);

  if (!isShown) return null;

  return (
    <Animated.View
      style={[{ opacity, transform: [{ scaleX: isRTL ? -1 : 1 }] }, style]}
      pointerEvents="none"
    >
      <AquaLinearProgressIndicator
        key={runKey}
        barDuration={1000}
        intervalDuration={0}
        completing={!active && endsWithSweep}
      />
    </Animated.View>
  );
};
