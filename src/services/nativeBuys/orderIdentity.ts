import type { RampOrder } from './types';

type RampOrderIds = Pick<RampOrder, 'orderId' | 'orderIdOnProvider'>;

/** True if either Ankara or provider id is present. */
export function hasRampOrderIdentity(order: RampOrderIds): boolean {
  return order.orderId != null || order.orderIdOnProvider != null;
}

/**
 * Same logical order if they share a non-null Ankara id or a non-null provider id.
 * Needed because create vs list can populate those fields differently.
 */
export function rampOrdersMatch(a: RampOrderIds, b: RampOrderIds): boolean {
  if (a.orderId != null && a.orderId === b.orderId) return true;
  if (a.orderIdOnProvider != null && a.orderIdOnProvider === b.orderIdOnProvider) return true;
  return false;
}
