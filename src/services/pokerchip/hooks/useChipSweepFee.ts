import { chosenFeeState } from '../chipSweepFee';
import type { ChipSweepFeeState } from '../chipSweepFee';
import { useBitcoinSweepFee } from './useBitcoinSweepFee';
import { useLiquidSweepFee } from './useLiquidSweepFee';
import type { UseLiquidSweepFeeParams } from './useLiquidSweepFee';

export type UseChipSweepFeeParams = Omit<UseLiquidSweepFeeParams, 'enabled'>;

export function useChipSweepFee(params: UseChipSweepFeeParams): ChipSweepFeeState {
  const { chip, frozen } = params;
  const bitcoinQuote = useBitcoinSweepFee({ chip, frozen, enabled: chip.chain === 'bitcoin' });
  const liquidState = useLiquidSweepFee({ ...params, enabled: chip.chain === 'liquid' });
  return chip.chain === 'bitcoin' ? chosenFeeState(chip, bitcoinQuote) : liquidState;
}
