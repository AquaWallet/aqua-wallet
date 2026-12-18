import type { PaymentPhase } from './types';

/** Phases an order never leaves: its code is stored, or nothing was bought. */
const FINAL_PAYMENT_PHASES: readonly PaymentPhase[] = ['delivered', 'failed'];

export function isFinalPaymentPhase(phase: PaymentPhase): boolean {
  return FINAL_PAYMENT_PHASES.includes(phase);
}

const PHASE_LABEL_KEYS = {
  unpaid: 'giftCardOrderStatusUnpaid',
  confirming: 'giftCardOrderStatusConfirming',
  processing: 'giftCardOrderStatusProcessing',
  delivered: 'giftCardOrderStatusDelivered',
  failed: 'giftCardOrderStatusFailed',
} as const satisfies Record<PaymentPhase, string>;

export function paymentPhaseLabelKey(phase: PaymentPhase): (typeof PHASE_LABEL_KEYS)[PaymentPhase] {
  return PHASE_LABEL_KEYS[phase];
}

/** A stored phase this build doesn't know reads as 'unpaid', the state that never skips the pay screen. */
export function toPaymentPhase(value: string): PaymentPhase {
  return Object.prototype.hasOwnProperty.call(PHASE_LABEL_KEYS, value)
    ? (value as PaymentPhase)
    : 'unpaid';
}
