import * as bitcoin from 'bitcoinjs-lib';
import * as ecc from '@bitcoinerlab/secp256k1';

import { logger } from '../../utils/logger';
import { GDK_MIN_SEND_BTC_SATS } from '../wallet/dustLimits';
import type { ChipUtxo } from './ChipService';
import type { ChipKey } from './chipKey';
import { ChipSweepBelowDustError, ChipUnsupportedScriptTypeError } from './chipErrors';

const LOG_TAG = 'ChipSweep';

/**
 * A P2WPKH sweep has one output and no change, so its size is linear in the input count.
 * 42 vbytes of overhead and header, plus 68 per input — measured at 110 for one input.
 *
 * The overhead assumes a P2WPKH output, which holds because the destination is always a
 * receive address from the wallet's own p2wpkh subaccount.
 */
const VBYTES_PER_INPUT = 68;
const VBYTES_OVERHEAD = 42;

export interface ChipSweepResult {
  hex: string;
  txid: string;
  vsize: number;
}

export function sweepVsize(inputCount: number): number {
  return VBYTES_PER_INPUT * inputCount + VBYTES_OVERHEAD;
}

export function sweepLeavesSpendable(amount: number, feeAmount: number): boolean {
  return amount - feeAmount >= GDK_MIN_SEND_BTC_SATS;
}

export interface BuildSweepParams {
  key: ChipKey;
  utxos: ChipUtxo[];
  /** The user's own address; receives everything the chip holds, minus the fee. */
  destination: string;
  /** Satoshis paid to miners. The sweep has no change, so this reduces what arrives. */
  feeAmount: number;
}

/**
 * Leaves the key intact: a refused broadcast is signed again at another fee, and the sweep
 * screen, which owns the key, zeroes it on every way out.
 */
export function buildSweep({
  key,
  utxos,
  destination,
  feeAmount,
}: BuildSweepParams): ChipSweepResult {
  if (key.scriptType !== 'p2wpkh') {
    // A non-witness input would need the whole previous transaction, which we never fetch.
    throw new ChipUnsupportedScriptTypeError(key.scriptType);
  }

  const total = utxos.reduce((sum, u) => sum + u.value, 0);
  const output = total - feeAmount;
  if (!sweepLeavesSpendable(total, feeAmount)) {
    throw new ChipSweepBelowDustError(output);
  }

  const pubkey = Buffer.from(key.publicKey);
  const chip = bitcoin.payments.p2wpkh({ pubkey, network: bitcoin.networks.bitcoin });
  const signer = {
    publicKey: pubkey,
    sign: (hash: Buffer) => Buffer.from(ecc.sign(hash, key.scalar)),
  };

  const psbt = new bitcoin.Psbt({ network: bitcoin.networks.bitcoin });
  for (const utxo of utxos) {
    psbt.addInput({
      hash: utxo.txid,
      index: utxo.vout,
      witnessUtxo: { script: chip.output as Buffer, value: BigInt(utxo.value) },
    });
  }
  psbt.addOutput({ address: destination, value: BigInt(output) });

  psbt.signAllInputs(signer);

  // Validate before finalising: a signature that does not verify would otherwise
  // become a broadcast the network silently rejects.
  if (!psbt.validateSignaturesOfAllInputs((pk, msghash, sig) => ecc.verify(msghash, pk, sig))) {
    throw new Error('Sweep signature did not validate');
  }

  psbt.finalizeAllInputs();
  const tx = psbt.extractTransaction();

  logger.info(LOG_TAG, `Signed a sweep of ${utxos.length} input(s), ${tx.virtualSize()} vbytes`);
  return { hex: tx.toHex(), txid: tx.getId(), vsize: tx.virtualSize() };
}
