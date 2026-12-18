/**
 * Hook for "gate" screens — screens the user must pass through before
 * reaching a destination (e.g. region selection before Marketplace).
 *
 * The caller navigates to the gate and passes optional `returnTo` / `returnParams`:
 *
 *   navigation.navigate(Routes.SOME_GATE, {
 *     returnTo: Routes.DESTINATION,
 *     returnParams: { someParam: value },
 *   });
 *
 * The gate screen calls `completeAndReturn()` on success:
 *   - If `returnTo` is already in the stack → pops back to that instance, merging returnParams
 *     into its params, so its state survives (a plain navigate would push a duplicate)
 *   - If `returnTo` is set but not in the stack → navigates forward to it with returnParams
 *   - Otherwise → goBack() (normal back navigation)
 *
 * `hasReturnTo` is true when a destination was supplied — use it to drive UI
 * (e.g. hide the back button when the gate is required: showBackButton={!hasReturnTo})
 */

import { useCallback } from 'react';
import { useRoute } from '@react-navigation/native';
import { useAppNavigation, popToScreen } from '../navigation';
import type { ReturnToParams } from '../navigation/types';

export function useReturnTo() {
  const navigation = useAppNavigation();
  const route = useRoute();
  const params = route.params as ReturnToParams | undefined;
  const hasReturnTo = Boolean(params?.returnTo);

  const completeAndReturn = useCallback(
    (dynamicParams?: Record<string, unknown>) => {
      if (params?.returnTo) {
        navigation.dispatch(
          popToScreen(
            params.returnTo,
            { ...params.returnParams, ...dynamicParams },
            { mergeParams: true },
          ),
        );
      } else {
        navigation.goBack();
      }
    },
    [navigation, params],
  );

  return { hasReturnTo, completeAndReturn };
}
