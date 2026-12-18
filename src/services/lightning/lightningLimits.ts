/**
 * Lightning amount limits & validation (pure, React-free — also used by the
 * non-React LightningSwapProvider). Single source of truth for what can be sent or
 * received over Lightning (a Boltz submarine or reverse swap).
 *
 * Floor is `minimalBatched ?? minimal`: our app pays batched submarine swaps down
 * to ~100 sats (see shouldTryCoopSubmarineSwap); `?? minimal` falls back to the
 * plain minimum when the API omits the batched field.
 */
import type { LnSwapLimits } from '../swap/lightning';
import type { LnurlPayParams, LnurlWithdrawParams } from '../address/types';

/**
 * Fixed app-level ceiling on Lightning amounts, independent of whatever Boltz's
 * live /v2/swap/submarine|reverse limits currently allow. Applies to both send
 * and receive — an additional upper bound, never a replacement for the live
 * Boltz min/max checks below it.
 */
export const LIGHTNING_APP_MAX_SATS = 10_000_000; // 0.1 BTC

export interface LightningAmountRange {
  minSats: number;
  maxSats: number;
}

export type LightningSendLimits = LightningAmountRange;
export type LightningReceiveLimits = LightningAmountRange;

/**
 * Effective Lightning send limits = Boltz submarine limits intersected with the
 * LNURL-pay sendable range (when paying an LNURL / Lightning address), capped at
 * {@link LIGHTNING_APP_MAX_SATS}.
 */
export function getLightningSendLimits(
  limits: LnSwapLimits,
  lnurl?: LnurlPayParams | null,
): LightningSendLimits {
  const boltzMin = limits.minimalBatched ?? limits.minimal;
  const boltzMax = limits.maximal;
  return {
    minSats: lnurl ? Math.max(boltzMin, lnurl.minSendableSats) : boltzMin,
    maxSats: Math.min(
      lnurl ? Math.min(boltzMax, lnurl.maxSendableSats) : boltzMax,
      LIGHTNING_APP_MAX_SATS,
    ),
  };
}

/**
 * Effective Lightning receive limits = Boltz reverse-swap limits capped at
 * {@link LIGHTNING_APP_MAX_SATS}.
 */
export function getLightningReceiveLimits(limits: LnSwapLimits): LightningReceiveLimits {
  return {
    minSats: limits.minimal,
    maxSats: Math.min(limits.maximal, LIGHTNING_APP_MAX_SATS),
  };
}

/**
 * Effective LNURL-withdraw limits = the receive limits (reverse-swap limits already capped at
 * {@link LIGHTNING_APP_MAX_SATS}) intersected with the voucher's withdrawable range. The
 * intersection can be empty (a voucher too small for the swap minimum, or larger than the
 * ceiling), which `minSats > maxSats` reports — callers must check that before offering the
 * redeem, since no amount would satisfy both.
 */
export function getLnurlWithdrawLimits(
  limits: LnSwapLimits,
  withdrawParams: LnurlWithdrawParams,
): LightningReceiveLimits {
  const receive = getLightningReceiveLimits(limits);
  return {
    minSats: Math.max(receive.minSats, withdrawParams.minWithdrawableSats),
    maxSats: Math.min(receive.maxSats, withdrawParams.maxWithdrawableSats),
  };
}

export type LightningAmountReason = 'noAmount' | 'belowMin' | 'aboveMax';

export type LightningAmountCheck =
  | { ok: true; limits: LightningAmountRange }
  | { ok: false; reason: LightningAmountReason; limits: LightningAmountRange };

function checkAmountAgainstRange(
  amount: number | undefined,
  range: LightningAmountRange,
): LightningAmountCheck {
  if (amount == null || amount <= 0) {
    return { ok: false, reason: 'noAmount', limits: range };
  }
  if (amount < range.minSats) {
    return { ok: false, reason: 'belowMin', limits: range };
  }
  if (amount > range.maxSats) {
    return { ok: false, reason: 'aboveMax', limits: range };
  }
  return { ok: true, limits: range };
}

/**
 * Validate a Lightning send amount (satoshis) against the effective limits.
 *
 * Returns a discriminated result so each caller can render its own message; the
 * resolved limits are returned in both branches so the caller can format the
 * offending bound (`reason: 'belowMin' → limits.minSats`, etc.).
 */
export function checkLightningSendAmount(
  amount: number | undefined,
  limits: LnSwapLimits,
  lnurl?: LnurlPayParams | null,
): LightningAmountCheck {
  return checkAmountAgainstRange(amount, getLightningSendLimits(limits, lnurl));
}

/**
 * Validate a Lightning receive amount (satoshis) against the effective limits.
 * Mirrors {@link checkLightningSendAmount} for the reverse-swap direction.
 */
export function checkLightningReceiveAmount(
  amount: number | undefined,
  limits: LnSwapLimits,
): LightningAmountCheck {
  return checkAmountAgainstRange(amount, getLightningReceiveLimits(limits));
}
