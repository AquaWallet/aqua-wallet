/**
 * Returns a discriminated result rather than a formatted message, so this layer
 * stays free of i18n/formatting — each caller renders its own localized copy.
 */

/** Why an amount failed validation. `empty` is a "not ready" state, not a user-facing error. */
export type AmountCheckReason = 'empty' | 'insufficientFunds' | 'belowMinimum' | 'aboveMaximum';

/**
 * Discriminated validation result. On `belowMinimum` / `aboveMaximum` the offending
 * bound is returned in the same unit as the input (smallest units for crypto flows,
 * major units for fiat flows) so the caller can format it.
 */
export type AmountCheckResult =
  | { ok: true }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'insufficientFunds' }
  | { ok: false; reason: 'belowMinimum'; limit: number }
  | { ok: false; reason: 'aboveMaximum'; limit: number };

export interface AmountCheckInput {
  /** Amount to validate; same unit as balance/min/max (smallest units for crypto callers, fiat major units for fiat callers). */
  amount: number;
  /** Spendable balance, same unit as amount. Omit to skip the balance check (receive flows). */
  balance?: number;
  /** Minimum bound, same unit as amount. `null` / `undefined` / `<= 0` ⇒ no minimum. */
  min?: number | null;
  /** Maximum bound, same unit as amount. `null` / `undefined` / `<= 0` ⇒ no maximum. */
  max?: number | null;
}

export class ValidationService {
  /**
   * Order is load-bearing: empty → balance → min → max (so `insufficientFunds`
   * outranks `belowMinimum`/`aboveMaximum`, matching the screens being centralized).
   * Comparisons are strict (`<` / `>`), so an amount equal to a bound is valid.
   */
  validateAmount({ amount, balance, min, max }: AmountCheckInput): AmountCheckResult {
    if (amount <= 0) {
      return { ok: false, reason: 'empty' };
    }
    if (balance != null && amount > balance) {
      return { ok: false, reason: 'insufficientFunds' };
    }
    if (min != null && min > 0 && amount < min) {
      return { ok: false, reason: 'belowMinimum', limit: min };
    }
    if (max != null && max > 0 && amount > max) {
      return { ok: false, reason: 'aboveMaximum', limit: max };
    }
    // TODO: fee-aware balance (amount + estimatedFee <= balance) for on-chain sends
    //   and pegs — the estimate would have to be threaded in from feeEstimateService,
    //   the way SendAssetAmountPage.handleSendMax already does it.
    return { ok: true };
  }
}

export const validationService = new ValidationService();
