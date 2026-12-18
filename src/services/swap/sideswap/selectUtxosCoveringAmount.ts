/**
 * Shared SideSwap coin selection: largest-first until `target` is covered.
 */

import type { GdkUtxo } from '../../gdk/models/GdkConfig';

/**
 * Pick UTXOs largest-first until their sum covers `target`.
 * Returns `null` if the pool cannot cover `target` (callers map that to insufficient-funds).
 */
export function selectUtxosCoveringAmount(utxos: GdkUtxo[], target: number): GdkUtxo[] | null {
  const sorted = [...utxos].sort((a, b) => (b.satoshi || 0) - (a.satoshi || 0));
  const selected: GdkUtxo[] = [];
  let sum = 0;
  for (const utxo of sorted) {
    if (sum >= target) {
      break;
    }
    selected.push(utxo);
    sum += utxo.satoshi || 0;
  }
  return sum < target ? null : selected;
}
