import { lwkService, type ChipSweepBuildResult, type ChipSweepInput } from '../lwk';
import { chipService, type ChipUtxo } from './ChipService';
import type { ChipKey } from './chipKey';
import { ChipUnsupportedScriptTypeError } from './chipErrors';

export interface BuildLiquidSweepParams {
  key: ChipKey;
  utxos: ChipUtxo[];
  /** A confidential address of the user's wallet; receives everything the chip holds. */
  destination: string;
  walletId: string;
}

/**
 * Signs on a copy of the key, taken before the first await and zeroed once the build settles: the
 * caller may zero its own key at any time, even while the build waits in LWK's queue.
 */
export async function buildLiquidSweep({
  key,
  utxos,
  destination,
  walletId,
}: BuildLiquidSweepParams): Promise<ChipSweepBuildResult> {
  if (key.scriptType !== 'p2wpkh') {
    throw new ChipUnsupportedScriptTypeError(key.scriptType);
  }

  const chipKey = new Uint8Array(key.scalar);
  try {
    const parentTxids = [...new Set(utxos.map(utxo => utxo.txid))];
    const parentHexes = Object.fromEntries(
      await Promise.all(
        parentTxids.map(
          async txid => [txid, await chipService.fetchTxHex(txid, 'liquid')] as const,
        ),
      ),
    );

    const inputs: ChipSweepInput[] = utxos.map(({ txid, vout }) => ({
      txid,
      txHex: parentHexes[txid],
      vout,
    }));

    return await lwkService.buildChipSweep({
      chipKey,
      inputs,
      recipient: destination,
      walletId,
    });
  } finally {
    chipKey.fill(0);
  }
}
