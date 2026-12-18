import { useCallback, useEffect, useRef } from 'react';
import { useAppNavigation } from '../navigation';

// Returns `afterTransitionOut(callback)`: call it right before pushing a screen, and `callback`
// runs once that push has finished animating and fully covers this one. Lets a screen keep what
// it is showing until it is out of sight, instead of re-rendering underneath the incoming screen.
// A screen that unmounts first (e.g. removed by a reset) never runs the callback.
export const useAfterTransitionOut = () => {
  const navigation = useAppNavigation();
  const pendingRef = useRef<(() => void) | null>(null);

  useEffect(
    () =>
      navigation.addListener('transitionEnd', event => {
        if (!event.data.closing) return;
        const pending = pendingRef.current;
        pendingRef.current = null;
        pending?.();
      }),
    [navigation],
  );

  return useCallback((callback: () => void) => {
    pendingRef.current = callback;
  }, []);
};
