import { GdkTransactionType, type GdkTransaction } from '../gdk/models/GdkTransaction';
import { AssetLiquidId } from '../wallet/types';

/**
 * Reclassify a multi-asset Liquid tx as a swap when the wallet has exactly two
 * opposing asset legs (spent one asset, received another).
 *
 * L-BTC that only covers the network fee (`|amount| <= fee`) is dropped
 * before counting legs.
 */
export function detectSwapTransaction(tx: GdkTransaction): GdkTransaction {
  const fee = tx.fee || 0;
  const policyAsset = AssetLiquidId.LBTC;
  const amounts: Record<string, number> = {};
  const allInOuts = [...(tx.inputs || []), ...(tx.outputs || [])];

  for (const inOut of allInOuts) {
    if (
      inOut.is_relevant === true &&
      inOut.asset_id &&
      inOut.satoshi !== 0 &&
      inOut.satoshi !== null &&
      inOut.satoshi !== undefined
    ) {
      const multiplier = inOut.is_output === true ? 1 : -1;
      amounts[inOut.asset_id] = (amounts[inOut.asset_id] || 0) + inOut.satoshi * multiplier;
    }
  }

  const policyAmount = amounts[policyAsset];
  if (policyAmount !== undefined && Math.abs(policyAmount) <= fee) {
    delete amounts[policyAsset];
  }

  const entries = Object.entries(amounts).filter(([, val]) => val !== 0);
  if (entries.length === 2 && entries[0][1] > 0 !== entries[1][1] > 0) {
    const [swapOutgoing, swapIncoming] = entries.sort(([, a], [, b]) => a - b);

    return {
      ...tx,
      type: GdkTransactionType.SWAP,
      swap_outgoing_asset_id: swapOutgoing[0],
      swap_outgoing_satoshi: swapOutgoing[1],
      swap_incoming_asset_id: swapIncoming[0],
      swap_incoming_satoshi: swapIncoming[1],
    };
  }

  return tx;
}

export function detectSwapTransactions(transactions: GdkTransaction[]): GdkTransaction[] {
  return transactions.map(detectSwapTransaction);
}
