/**
 * Extract the input outpoints of a signed raw transaction.
 *
 * Outpoints are never blinded, so this works for confidential Liquid txs too —
 * including ones built outside GDK (SideSwap Taxi payjoins via LWK), where no
 * create_transaction reply exists to read inputs from.
 */

import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import type { Outpoint } from './pendingBalance';
import type { GdkUtxo } from '../gdk/models/GdkConfig';
import { logger } from '../../utils/logger';

const LOG_TAG = 'TxOutpoints';

/** GDK reports outpoints as txhash/pt_idx; the correction arithmetic uses txHash/vout. */
export function toOutpoints(utxos: readonly GdkUtxo[]): Outpoint[] {
  return utxos.map(utxo => ({ txHash: utxo.txhash, vout: utxo.pt_idx }));
}

/** Outpoints from the create reply when GDK built the tx, else from the signed hex. */
export function resolveSpentOutpoints(
  inputs: readonly GdkUtxo[],
  rawHex: string | undefined,
  isLiquid: boolean,
): Outpoint[] {
  if (inputs.length > 0) return toOutpoints(inputs);
  return rawHex ? extractOutpointsFromHex(rawHex, isLiquid) : [];
}

export function extractOutpointsFromHex(txHex: string, isLiquid: boolean): Outpoint[] {
  try {
    const ins = isLiquid
      ? liquid.Transaction.fromHex(txHex).ins
      : bitcoin.Transaction.fromHex(txHex).ins;

    return ins.map(input => ({
      // Input hashes are little-endian; txid is the reversed hex
      txHash: Buffer.from(input.hash).reverse().toString('hex'),
      vout: input.index,
    }));
  } catch (error) {
    logger.error(LOG_TAG, 'Failed to parse tx inputs from hex', error);
    return [];
  }
}
