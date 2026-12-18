/**
 * Animates switching between peg legs without remounting the screen.
 * The old leg slides out before the new one slides in to avoid overlap.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useWindowDimensions, type ViewStyle } from 'react-native';
import {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { Transaction } from '../../services/transactions/types';

const SLIDE_OUT_MS = 110;
const SLIDE_IN_MS = 200;

export interface UsePegLegSwitchResult {
  leg: Transaction;
  previousLeg: Transaction | undefined;
  switchTo: (from: Transaction, to: Transaction) => void;
  slideStyle: ReturnType<typeof useAnimatedStyle<ViewStyle>>;
}

// -1: content leaves to the left and the new leg enters from the right; 1: the reverse.
function slideDirection(to: Transaction): -1 | 1 {
  return to.asset.isLiquidNetwork() ? -1 : 1;
}

export function usePegLegSwitch(initialLeg: Transaction): UsePegLegSwitchResult {
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [leg, setLeg] = useState(initialLeg);
  const [previousLeg, setPreviousLeg] = useState<Transaction>();
  const translateX = useSharedValue(0);
  const pendingDirection = useRef<-1 | 1 | null>(null);
  const isSwitching = useRef(false);
  // Kept on the JS side: anything handed through a worklet is copied, and a copied Transaction
  // loses its Asset methods.
  const pendingLegs = useRef<{ from: Transaction; to: Transaction } | null>(null);

  const showLeg = useCallback((from: Transaction, to: Transaction) => {
    setPreviousLeg(from);
    setLeg(to);
  }, []);

  // Prevent layout changes during slide-out from triggering slide-in early.
  const showPendingLeg = useCallback(() => {
    const legs = pendingLegs.current;
    pendingLegs.current = null;
    if (!legs) return;
    pendingDirection.current = slideDirection(legs.to);
    showLeg(legs.from, legs.to);
  }, [showLeg]);

  const cancelSwitch = useCallback(() => {
    pendingLegs.current = null;
    isSwitching.current = false;
  }, []);

  const endSwitch = useCallback(() => {
    isSwitching.current = false;
  }, []);

  const switchTo = useCallback(
    (from: Transaction, to: Transaction) => {
      if (isSwitching.current) return;
      if (reducedMotion) {
        showLeg(from, to);
        return;
      }
      isSwitching.current = true;
      pendingLegs.current = { from, to };
      translateX.value = withTiming(
        slideDirection(to) * width,
        { duration: SLIDE_OUT_MS, easing: Easing.in(Easing.cubic) },
        finished => {
          if (finished) {
            runOnJS(showPendingLeg)();
          } else {
            translateX.value = 0;
            runOnJS(cancelSwitch)();
          }
        },
      );
    },
    [reducedMotion, showLeg, showPendingLeg, cancelSwitch, translateX, width],
  );

  // Runs once the new leg has rendered, still off-screen, so it never shows on the side it left by.
  useLayoutEffect(() => {
    const direction = pendingDirection.current;
    if (direction === null) return;
    pendingDirection.current = null;
    translateX.value = -direction * width;
    translateX.value = withTiming(
      0,
      { duration: SLIDE_IN_MS, easing: Easing.out(Easing.cubic) },
      () => {
        runOnJS(endSwitch)();
      },
    );
  }, [leg, translateX, width, endSwitch]);

  const slideStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));

  return { leg, previousLeg, switchTo, slideStyle };
}
