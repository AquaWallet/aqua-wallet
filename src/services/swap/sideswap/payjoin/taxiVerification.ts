import type { ErrorLocalizationContext, LocalizableError } from '../../../errors/LocalizableError';
import { Asset, AssetId } from '../../../wallet/types';

/**
 * Headroom for the estimate's own error: it prices a modelled tx shape at the app's BTC rate,
 * SideSwap prices the real transaction at its own `price` (about a tenth apart on a real send).
 */
export const TAXI_FEE_TOLERANCE_FACTOR = 2;

/** Our choice, not a SideSwap limit: the most a build may charge above the fee Review showed. */
export const TAXI_MAX_FEE_HEADROOM_USDT = 100_000_000;

/** Twice the fee Review showed, but never more than 1 USDt above it, so a fee equal to it always passes. */
export function maxApprovedTaxiFee(approvedFee: number): number {
  return Math.min(
    approvedFee * TAXI_FEE_TOLERANCE_FACTOR,
    approvedFee + TAXI_MAX_FEE_HEADROOM_USDT,
  );
}

export function isTaxiFeeApproved(assetFee: number, approvedFee: number): boolean {
  return (
    Number.isSafeInteger(assetFee) &&
    assetFee >= 0 &&
    Number.isFinite(approvedFee) &&
    approvedFee > 0 &&
    assetFee <= maxApprovedTaxiFee(approvedFee)
  );
}

export interface TaxiFeeBound {
  assetFee: number;
  approvedFee: number;
  ceiling: number;
}

export class TaxiVerificationError extends Error implements LocalizableError {
  readonly feeBound?: TaxiFeeBound;

  constructor(message: string, feeBound?: TaxiFeeBound) {
    super(message);
    this.name = 'TaxiVerificationError';
    this.feeBound = feeBound;
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('sendTaxiVerificationFailed');
  }

  toLocalizedDetail({ t, formatCrypto }: ErrorLocalizationContext): string | undefined {
    if (!this.feeBound) {
      return this.message || undefined;
    }
    const usdt = Asset.fromId(AssetId.USDT_LIQUID);
    return t('sendTaxiVerificationFeeDetail', {
      fee: formatCrypto(this.feeBound.assetFee, usdt),
      ceiling: formatCrypto(this.feeBound.ceiling, usdt),
    });
  }
}

export class TaxiBalanceOutOfSyncError extends Error implements LocalizableError {
  constructor(reviewed: number, held: number) {
    super(`LWK holds ${held} of the ${reviewed} L-USDt Review showed`);
    this.name = 'TaxiBalanceOutOfSyncError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('sendTaxiBalanceOutOfSync');
  }
}
