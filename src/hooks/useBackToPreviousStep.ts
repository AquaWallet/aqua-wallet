import { useCallback, useEffect, useRef } from 'react';
import { useAppNavigation } from '../navigation';

// Only intercept back actions so deliberate exits like popToTop can still go through.
const BACK_ACTIONS = new Set(['GO_BACK', 'POP']);

/**
 * Rewinds an in-screen flow on back instead of dismissing the route.
 *
 * Returns `allowNextExit` for deliberate `goBack()` calls such as Cancel
 * or a completed flow.
 */
export const useBackToPreviousStep = (active: boolean, goToPreviousStep: () => void) => {
  const navigation = useAppNavigation();
  const allowExitRef = useRef(false);

  useEffect(() => {
    if (!active) return;

    return navigation.addListener('beforeRemove', e => {
      if (allowExitRef.current) {
        allowExitRef.current = false;
        return;
      }
      if (!BACK_ACTIONS.has(e.data.action.type)) return;

      e.preventDefault();
      goToPreviousStep();
    });
  }, [active, navigation, goToPreviousStep]);

  return useCallback(() => {
    allowExitRef.current = true;
  }, []);
};
