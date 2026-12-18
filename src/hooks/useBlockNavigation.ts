import { useCallback, useEffect, useRef } from 'react';
import { useAppNavigation } from '../navigation';
import type { NativeStackNavigationOptions } from '../navigation/types';

// Disables the swipe-back gesture and blocks header-back/gesture/goBack dismissal while
// `active` — for real in-flight work (secure storage writes, network calls) that shouldn't be
// interrupted by navigating away mid-flight.
//
// Lifting the block restores `routeOptions.gestureEnabled` (on when unset): a screen cannot read
// its route's options, so a route that keeps the gesture off passes them in.
//
// Returns `allowNextExit`: call it right before a navigation call that should be let through
// despite the block (e.g. a Save handler forwarding to the next step) — a one-shot grant, not a
// toggle back to fully unblocked.
export const useBlockNavigation = (
  active: boolean,
  routeOptions: Pick<NativeStackNavigationOptions, 'gestureEnabled'> = {},
) => {
  const navigation = useAppNavigation();
  const allowExitRef = useRef(false);
  const blockedRef = useRef(false);
  const routeGestureEnabled = routeOptions.gestureEnabled ?? true;

  useEffect(() => {
    if (active !== blockedRef.current) {
      blockedRef.current = active;
      navigation.setOptions({ gestureEnabled: active ? false : routeGestureEnabled });
    }
    if (!active) return;
    // A grant spent on a forward push must not outlive a return to this screen.
    const unsubscribeFocus = navigation.addListener('focus', () => {
      allowExitRef.current = false;
    });
    const unsubscribeBeforeRemove = navigation.addListener('beforeRemove', e => {
      if (allowExitRef.current) return;
      e.preventDefault();
    });
    return () => {
      unsubscribeFocus();
      unsubscribeBeforeRemove();
    };
  }, [active, navigation, routeGestureEnabled]);

  return useCallback(() => {
    allowExitRef.current = true;
  }, []);
};
