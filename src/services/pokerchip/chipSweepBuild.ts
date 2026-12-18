import { logger } from '../../utils/logger';
import type { ChipBalance } from './ChipService';
import type { ChipKey } from './chipKey';
import { buildSweep } from './chipSweep';
import { buildLiquidSweep } from './liquidSweep';

const LOG_TAG = 'ChipSweepBuild';

export type ChipSweepBuild =
  | { kind: 'signed'; hex: string; txid: string; feeAmount: number }
  | { kind: 'insufficientFee' }
  | { kind: 'feeRaised' };

export interface BuildChipSweepParams {
  chip: ChipBalance;
  key: ChipKey;
  destination: string;
  walletId: string;
  feeAmount: number;
}

function warnAboutUnconfirmedOutputs({ utxos }: ChipBalance): void {
  const unconfirmed = utxos.filter(utxo => !utxo.confirmed).length;
  if (unconfirmed > 0) {
    // Spending them is intentional (a chip loaded minutes ago is still the user's), but a sweep
    // whose parents get replaced is the one case that can vanish from the mempool.
    logger.warn(LOG_TAG, `Sweeping ${unconfirmed} unconfirmed output(s)`);
  }
}

export async function buildChipSweep({
  chip,
  key,
  destination,
  walletId,
  feeAmount,
}: BuildChipSweepParams): Promise<ChipSweepBuild> {
  warnAboutUnconfirmedOutputs(chip);

  if (chip.chain === 'bitcoin') {
    const { hex, txid } = buildSweep({ key, utxos: chip.utxos, destination, feeAmount });
    return { kind: 'signed', hex, txid, feeAmount };
  }

  const built = await buildLiquidSweep({ key, utxos: chip.utxos, destination, walletId });
  if (built.kind !== 'signed') return built;
  if (built.fee > feeAmount) {
    logger.warn(
      LOG_TAG,
      `Liquid sweep costs ${built.fee}, more than the ${feeAmount} shown; discarding it`,
    );
    return { kind: 'feeRaised' };
  }
  return { kind: 'signed', hex: built.txHex, txid: built.txid, feeAmount: built.fee };
}
