import { useEffect } from 'react';
import { BackHandler } from 'react-native';

// Prevents the Android hardware back button from dismissing the current screen.
export const useBlockBackButton = (enabled = true) => {
  useEffect(() => {
    if (!enabled) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => handler.remove();
  }, [enabled]);
};
