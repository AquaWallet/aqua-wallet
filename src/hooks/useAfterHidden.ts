import { useCallback, useRef } from 'react';

// Pass `onHidden` to the sheet and call `afterHidden(action)` as it starts closing: `action` runs
// once the sheet is fully hidden. Navigating while a sheet still closes can freeze Android
// mid-transition.
interface AfterHidden {
  afterHidden: (action: () => void) => void;
  onHidden: () => void;
}

export const useAfterHidden = (): AfterHidden => {
  const pendingRef = useRef<(() => void) | undefined>(undefined);

  const afterHidden = useCallback((action: () => void) => {
    pendingRef.current = action;
  }, []);

  const onHidden = useCallback(() => {
    const pending = pendingRef.current;
    pendingRef.current = undefined;
    pending?.();
  }, []);

  return { afterHidden, onHidden };
};
