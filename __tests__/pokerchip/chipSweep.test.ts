import * as bitcoin from 'bitcoinjs-lib';
import * as ecc from '@bitcoinerlab/secp256k1';

import {
  buildSweep,
  sweepLeavesSpendable,
  sweepVsize,
} from '../../src/services/pokerchip/chipSweep';
import { ChipSweepBelowDustError } from '../../src/services/pokerchip/chipErrors';
import type { ChipUtxo } from '../../src/services/pokerchip/ChipService';
import { initBitcoinEcc } from '../../src/services/address/initBitcoinEcc';
import { canonicalChipKey } from './chip.helper';

const DESTINATION = 'bc1qjyhtvc6hp8h0k3u7msxpdvlv2xek2hwdjhk5hy';

beforeAll(() => initBitcoinEcc());

function utxo(value: number, index = 0): ChipUtxo {
  return { txid: String(index).repeat(64).slice(0, 64), vout: index, value, confirmed: true };
}

describe('sweepVsize', () => {
  it('matches the size a one-input sweep actually serialises to', () => {
    expect(sweepVsize(1)).toBe(110);
  });

  it('grows by one input at a time', () => {
    expect(sweepVsize(3) - sweepVsize(2)).toBe(68);
  });
});

describe('sweepLeavesSpendable', () => {
  it('is the dust floor applied to what arrives', () => {
    expect(sweepLeavesSpendable(1_000, 454)).toBe(true);
    expect(sweepLeavesSpendable(1_000, 455)).toBe(false);
  });
});

describe('buildSweep', () => {
  it('signs every input and reports the size it predicted', () => {
    const result = buildSweep({
      key: canonicalChipKey(),
      utxos: [utxo(10_000)],
      destination: DESTINATION,
      feeAmount: 200,
    });

    expect(result.vsize).toBe(sweepVsize(1));
    expect(result.txid).toHaveLength(64);
    expect(result.hex.length).toBeGreaterThan(0);
  });

  it('produces a transaction the network can verify', () => {
    const key = canonicalChipKey();
    const pubkey = Buffer.from(key.publicKey);
    const { hex } = buildSweep({
      key,
      utxos: [utxo(10_000)],
      destination: DESTINATION,
      feeAmount: 200,
    });

    // Re-verify from the serialised bytes rather than trusting the builder's own check.
    // BIP143 signs a P2PKH-shaped scriptCode, not the witness program itself.
    const tx = bitcoin.Transaction.fromHex(hex);
    const scriptCode = bitcoin.payments.p2pkh({ pubkey, network: bitcoin.networks.bitcoin })
      .output as Buffer;
    const hash = tx.hashForWitnessV0(0, scriptCode, 10_000n, bitcoin.Transaction.SIGHASH_ALL);
    const signature = bitcoin.script.signature.decode(tx.ins[0].witness[0]);

    expect(ecc.verify(hash, pubkey, signature.signature)).toBe(true);
    expect(tx.outs).toHaveLength(1);
    expect(tx.outs[0].value).toBe(9_800n);
  });

  it('sweeps several outputs into one', () => {
    const result = buildSweep({
      key: canonicalChipKey(),
      utxos: [utxo(4_000, 1), utxo(5_000, 2), utxo(6_000, 3)],
      destination: DESTINATION,
      feeAmount: 500,
    });

    const tx = bitcoin.Transaction.fromHex(result.hex);
    expect(tx.ins).toHaveLength(3);
    expect(tx.outs).toHaveLength(1);
    expect(tx.outs[0].value).toBe(14_500n);
    expect(result.vsize).toBeLessThanOrEqual(sweepVsize(3));
  });

  it('refuses to leave an output below the dust minimum', () => {
    expect(() =>
      buildSweep({
        key: canonicalChipKey(),
        utxos: [utxo(1_000)],
        destination: DESTINATION,
        feeAmount: 455, // leaves 545, one satoshi under
      }),
    ).toThrow(ChipSweepBelowDustError);
  });

  it('leaves the key usable so the sweep can be re-signed at a higher fee', () => {
    const key = canonicalChipKey();
    const first = buildSweep({
      key,
      utxos: [utxo(10_000)],
      destination: DESTINATION,
      feeAmount: 200,
    });
    const second = buildSweep({
      key,
      utxos: [utxo(10_000)],
      destination: DESTINATION,
      feeAmount: 900,
    });

    expect(key.scalar.every(byte => byte === 0)).toBe(false);
    expect(second.hex).not.toBe(first.hex);
  });

  it('spends an unconfirmed output rather than refusing it', () => {
    const { hex } = buildSweep({
      key: canonicalChipKey(),
      utxos: [{ ...utxo(10_000), confirmed: false }],
      destination: DESTINATION,
      feeAmount: 200,
    });
    expect(bitcoin.Transaction.fromHex(hex).ins).toHaveLength(1);
  });
});
