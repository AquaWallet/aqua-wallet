import type { PaymentPhase } from '../../types';
import { TbcPurchaseStatus } from './types';
import type { TbcOrder } from './types';

const FAILURE_STATUSES: readonly TbcPurchaseStatus[] = [
  TbcPurchaseStatus.Underpaid,
  TbcPurchaseStatus.Expired,
  TbcPurchaseStatus.Refunded,
  TbcPurchaseStatus.Disputed,
  TbcPurchaseStatus.ClawedBack,
  TbcPurchaseStatus.Cancelled,
];

const DELIVERED_STATUSES: readonly TbcPurchaseStatus[] = [
  TbcPurchaseStatus.Completed,
  TbcPurchaseStatus.Sent,
  TbcPurchaseStatus.Claimed,
  TbcPurchaseStatus.Shipped,
];

/**
 * Driven by `status` alone. claimData is not a usable signal here: the orders
 * list never returns it populated, so keying "delivered" off it left every
 * fulfilled order reading as still in progress.
 *
 * An unrecognized or missing status (a freshly created order can come back
 * without one) defaults to 'unpaid' — the safe assumption. Treating it as
 * already paid would skip the pay screen entirely.
 */
export function classifyPaymentPhase(order: TbcOrder): PaymentPhase {
  if (!order.status || order.status === TbcPurchaseStatus.Unpaid) {
    return 'unpaid';
  }
  if (FAILURE_STATUSES.includes(order.status)) {
    return 'failed';
  }
  if (DELIVERED_STATUSES.includes(order.status)) {
    return 'delivered';
  }
  return order.status === TbcPurchaseStatus.Confirming ? 'confirming' : 'processing';
}
