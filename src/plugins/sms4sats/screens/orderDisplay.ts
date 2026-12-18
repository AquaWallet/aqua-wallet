import type { Sms4SatsActiveOrder } from '../types';

export function isSms4SatsPaymentReleased(order: Sms4SatsActiveOrder): boolean {
  return (
    (order.snapshot.status === 'cancelled' || order.snapshot.status === 'expired') &&
    Boolean(order.snapshot.paidAt) &&
    !order.snapshot.messages.some(message => message.code)
  );
}
