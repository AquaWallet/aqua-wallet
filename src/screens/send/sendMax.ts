/**
 * Pure math for "Use All Funds".
 *
 * The broadcast itself is greedy (GDK `is_greedy` sweeps `inputs − fee` at build
 * time), so the amount computed here is what the user *sees* — an inaccurate fee
 * estimate can never cause a failed or wrong send.
 *
 * `networkFee` = estimated sweep fee (0 for assets whose fee is paid in another
 * asset), `min` = dust floor, `resolvedAmount` = GDK's resolved greedy output when
 * available. Lightning and cross-chain sends never show the button.
 */

import type { Asset } from '../../services/wallet/types';

/** Alt-USDt sends are cross-chain swaps with provider limits, so a full-balance sweep doesn't apply. */
export function isSweepCapableAsset(asset: Asset): boolean {
  return (asset.isBitcoinNetwork() || asset.isLiquidNetwork()) && !asset.isAltUsdt();
}

export interface SendMaxInput {
  /** Spendable balance in smallest units. */
  balance: number;
  networkFee: number;
  /** Dust floor; null/<= 0 disables the check. */
  min: number | null;
  /**
   * GDK's resolved greedy-output amount from the estimate transaction. Preferred
   * over `balance − networkFee` because the sweep spends a single subaccount while
   * the balance aggregates all of them. Non-positive/absent → fall back.
   */
  resolvedAmount?: number | null;
}

export interface SendMaxResult {
  /** In smallest units; never negative. */
  amount: number;
  /** When true, the caller must not auto-continue. */
  belowMin: boolean;
}

export function computeSendMaxAmount({
  balance,
  networkFee,
  min,
  resolvedAmount,
}: SendMaxInput): SendMaxResult {
  const amount =
    resolvedAmount != null && resolvedAmount > 0
      ? resolvedAmount
      : Math.max(0, balance - networkFee);
  return { amount, belowMin: min != null && min > 0 && amount < min };
}
