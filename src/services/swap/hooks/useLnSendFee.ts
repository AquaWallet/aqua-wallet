import { useMemo } from 'react';
import { lnSendTotalFee, type LnSwapFeeInfo } from '../lightning/LnSwapTypes';
import { submarineLockupAmount } from '../lightning/lnSwapVerification';
import { useLnSendLimits, type UseLnSendLimitsResult } from '../lightning/useLnSwapLimits';
import { useLnSendLockupFee } from './useLnSendLockupFee';

export interface LnSendFee {
  /** The fees shown, and so the ones the lockup is bounded by. */
  approvedFees: LnSwapFeeInfo;
  lockupAmount: number;
  /** Undefined while the lockup transaction's fee is estimated, or when the estimate fails. */
  lockupTxFee: number | undefined;
  /** Counts the lockup tx fee as 0 until it is estimated, so a provider fee shows before the slide. */
  totalFee: number | undefined;
}

export interface UseLnSendFeeResult extends Omit<UseLnSendLimitsResult, 'fees'> {
  /** Null until the provider's fees arrive: the compiled-in defaults are never shown or approved. */
  sendFee: LnSendFee | null;
}

export function useLnSendFee(
  invoiceAmount: number | undefined,
  enabled = true,
): UseLnSendFeeResult {
  const { fees, ...limits } = useLnSendLimits(enabled);
  const lockupAmount =
    limits.isLive && invoiceAmount != null && invoiceAmount > 0
      ? submarineLockupAmount(invoiceAmount, fees)
      : undefined;
  const lockupTxFee = useLnSendLockupFee(lockupAmount);

  const sendFee = useMemo(
    () =>
      lockupAmount != null && invoiceAmount != null
        ? {
            approvedFees: fees,
            lockupAmount,
            lockupTxFee,
            totalFee: lnSendTotalFee(lockupAmount, invoiceAmount, lockupTxFee ?? 0),
          }
        : null,
    [fees, lockupAmount, invoiceAmount, lockupTxFee],
  );

  return { ...limits, sendFee };
}
