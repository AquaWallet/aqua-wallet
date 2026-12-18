import { ESTIMATED_LIQUID_SEND_NETWORK_FEE } from '../fee/constants';
import { Asset, feeAssetIdFor } from '../wallet/types';
import type { ChipBalance } from './ChipService';

export type ChipSweepFeePayer = 'chip' | 'wallet';

export interface SweepWalletFeeRequirement {
  required: number;
  feeAsset: Asset;
}

export function sweepFeePayer(chip: ChipBalance): ChipSweepFeePayer {
  return chip.chain === 'bitcoin' ? 'chip' : 'wallet';
}

export function sweepReceived(chip: ChipBalance, feeAmount: number): number {
  return sweepFeePayer(chip) === 'chip' ? chip.amount - feeAmount : chip.amount;
}

export function sweepFeeAsset(chip: ChipBalance): Asset {
  return Asset.fromId(feeAssetIdFor(chip.asset));
}

/** A usual Liquid send's fee, since the exact one is known only once LWK has built the sweep. */
export function sweepWalletFeeRequirement(
  chip: ChipBalance,
): SweepWalletFeeRequirement | undefined {
  if (sweepFeePayer(chip) === 'chip') return undefined;
  return { required: ESTIMATED_LIQUID_SEND_NETWORK_FEE, feeAsset: sweepFeeAsset(chip) };
}
