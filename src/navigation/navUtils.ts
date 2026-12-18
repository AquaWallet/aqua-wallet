import { CommonActions } from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/native';

/**
 * Returns a dispatch action that pops back to an existing screen in the stack
 * and updates its params in-place, discarding everything above it. `mergeParams`
 * keeps the screen's current params and overlays `params` instead of replacing them.
 *
 * Solves the native stack "double-push" problem where navigation.navigate()
 * pushes a new instance instead of going back to the existing one.
 *
 * Usage:
 *   navigation.dispatch(popToScreen(Routes.RECEIVE_ASSET, { assetId, amount }));
 */
export const popToScreen =
  (routeName: string, params: Record<string, unknown>, { mergeParams = false } = {}) =>
  (state: NavigationState) => {
    const index = state.routes.findIndex(r => r.name === routeName);
    if (index < 0) return CommonActions.navigate(routeName, params);

    const routes = state.routes
      .slice(0, index + 1)
      .map(r =>
        r.name === routeName
          ? { ...r, params: mergeParams ? { ...r.params, ...params } : params }
          : r,
      ) as typeof state.routes;

    return CommonActions.reset({ ...state, routes, index: routes.length - 1 });
  };
