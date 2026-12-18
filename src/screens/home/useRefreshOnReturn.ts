import { useEffect, useEffectEvent, useRef } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '../../navigation';
import { useIsScreenVisible } from '../../hooks';

// navigation.reset to Home mounts a new HomeScreen, so any mount after the first is a return.
let hasMountedBefore = false;

export function useRefreshOnReturn(onReturn: () => void): void {
  const isFocused = useIsFocused();
  const isScreenVisible = useIsScreenVisible();
  const hasLeft = useRef(hasMountedBefore);

  useEffect(() => {
    hasMountedBefore = true;
  }, []);

  useEffect(() => {
    if (!isFocused) hasLeft.current = true;
  }, [isFocused]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') hasLeft.current = true;
    });
    return () => subscription.remove();
  }, []);

  const handleReturn = useEffectEvent(onReturn);

  useEffect(() => {
    if (!isScreenVisible || !hasLeft.current) return;
    hasLeft.current = false;
    handleReturn();
  }, [isScreenVisible]);
}
