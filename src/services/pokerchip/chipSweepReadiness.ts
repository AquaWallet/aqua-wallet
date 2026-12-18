import type { LwkWalletState } from '../lwk';
import type { ChipBalance } from './ChipService';
import { isSweepableChipAddress } from './chipKey';
import { sweepWalletFeeRequirement, type SweepWalletFeeRequirement } from './chipSweepFeePolicy';

export type ChipSweepBlocker =
  | { kind: 'unsupportedAddress' }
  | { kind: 'liquidUnavailable' }
  | ({ kind: 'needsFeeFunds' } & SweepWalletFeeRequirement);

export interface ChipSweepReadinessInputs {
  lwkWallet: Pick<LwkWalletState, 'openedFromDescriptor'> | null;
  walletLbtcBalance: number;
}

/** Runs before the sticker is peeled, since a peeled key cannot be hidden again. */
export function chipSweepBlocker(
  chip: ChipBalance,
  { lwkWallet, walletLbtcBalance }: ChipSweepReadinessInputs,
): ChipSweepBlocker | undefined {
  if (!isSweepableChipAddress(chip.address)) {
    return { kind: 'unsupportedAddress' };
  }
  if (chip.chain === 'liquid' && !lwkWallet?.openedFromDescriptor) {
    return { kind: 'liquidUnavailable' };
  }
  const walletFee = sweepWalletFeeRequirement(chip);
  if (walletFee && walletLbtcBalance < walletFee.required) {
    return { kind: 'needsFeeFunds', ...walletFee };
  }
  return undefined;
}
