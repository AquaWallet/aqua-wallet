import { Routes } from '../../navigation';
import { parseRampProvider } from './types';
import { getProviderHandler } from './providers';

export type NativeBuysOrderSuccessRoute = typeof Routes.NATIVE_BUYS_ORDER_SUCCESS;

export function resolveOrderSuccessRoute(provider: string): NativeBuysOrderSuccessRoute {
  const parsed = parseRampProvider(provider);
  if (parsed == null) return Routes.NATIVE_BUYS_ORDER_SUCCESS;
  return getProviderHandler(parsed)?.getOrderSuccessRoute() ?? Routes.NATIVE_BUYS_ORDER_SUCCESS;
}
