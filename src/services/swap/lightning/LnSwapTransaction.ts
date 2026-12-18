/**
 * Boltz Transaction Utilities
 *
 * Provides helper functions for parsing Lightning swap transactions.
 *
 * NOTE: Transaction building, signing, and MuSig2 operations are handled
 * by the native boltz-rust module (AquaBoltzUniffi). This module only
 * provides utilities for parsing lockup transactions.
 */

import * as liquid from 'liquidjs-lib';
import type { LnSwapTree as SwapTree } from './LnSwapTypes';

export interface LnSwapUtxo {
  txid: string;
  vout: number;
  value: number;
  /** Hex-encoded */
  scriptPubKey: string;
  asset?: string;
  valueBlindingFactor?: string;
  assetBlindingFactor?: string;
  /** Present only for Liquid confidential outputs */
  nonce?: string;
}

export function parseLockupTransaction(
  txHex: string,
  outputIndex: number,
  _expectedAddress: string,
): LnSwapUtxo {
  const tx = liquid.Transaction.fromHex(txHex);
  const output = tx.outs[outputIndex];

  if (!output) {
    throw new Error(`Output ${outputIndex} not found in transaction`);
  }

  // Parse the Liquid output
  // Output format: { script, value, asset, nonce }
  let value = 0;
  let asset: string | undefined;

  if (output.value && Buffer.isBuffer(output.value) && output.value.length === 9) {
    // Explicit value: 0x01 prefix + 8 bytes big-endian
    if (output.value[0] === 0x01) {
      let bigValue = BigInt(0);
      for (let i = 1; i < 9; i++) {
        bigValue = (bigValue << BigInt(8)) | BigInt(output.value[i]);
      }
      value = Number(bigValue);
    }
  }

  if (output.asset && Buffer.isBuffer(output.asset) && output.asset.length === 33) {
    if (output.asset[0] === 0x01) {
      asset = output.asset.subarray(1).reverse().toString('hex');
    }
  }

  return {
    txid: tx.getId(),
    vout: outputIndex,
    value,
    scriptPubKey: output.script.toString('hex'),
    asset,
  };
}

/**
 * Build control block for scriptpath spend
 *
 * Control block format:
 * - 1 byte: leaf version + parity
 * - 32 bytes: internal key (x-only)
 * - 32*n bytes: merkle path (sibling hashes)
 */
export function buildControlBlock(
  internalKey: string,
  leafVersion: number,
  merklePath: string[],
): Buffer {
  // Parity is determined by the output key's y-coordinate
  // For simplicity, assume even parity (this should be calculated properly)
  const parity = 0;
  const versionByte = (leafVersion & 0xfe) | parity;

  const parts: Buffer[] = [Buffer.from([versionByte]), Buffer.from(internalKey, 'hex')];

  for (const hash of merklePath) {
    parts.push(Buffer.from(hash, 'hex'));
  }

  return Buffer.concat(parts);
}

export function getScriptFromSwapTree(swapTree: SwapTree, isRefund: boolean): Buffer {
  const leaf = isRefund ? swapTree.refundLeaf : swapTree.claimLeaf;
  return Buffer.from(leaf.output, 'hex');
}

export const lnSwapTransaction = {
  parseLockupTransaction,
  buildControlBlock,
  getScriptFromSwapTree,
};
