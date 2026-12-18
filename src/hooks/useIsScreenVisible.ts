import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useIsAppLocked } from '../contexts';
import { useIsFocused } from '../navigation';

const subscribeToAppState = (onChange: () => void) => {
  const subscription = AppState.addEventListener('change', onChange);
  return () => subscription.remove();
};

const isAppActive = () => AppState.currentState === 'active';

// JS-driven animations must stop when hidden or backgrounded.
// The lock overlay doesn't change screen focus, so check the lock state too.
export function useIsScreenVisible(): boolean {
  const isFocused = useIsFocused();
  const isAppLocked = useIsAppLocked();
  const isActive = useSyncExternalStore(subscribeToAppState, isAppActive);

  return isFocused && isActive && !isAppLocked;
}
