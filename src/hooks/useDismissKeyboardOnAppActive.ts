import { useEffect } from 'react';
import { AppState, Keyboard } from 'react-native';

export function useDismissKeyboardOnAppActive(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') Keyboard.dismiss();
    });
    return () => sub.remove();
  }, [enabled]);
}
