import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import { extractOutpointsFromHex, toOutpoints } from '../../src/services/wallet/txOutpoints';
import type { GdkUtxo } from '../../src/services/gdk/models/GdkConfig';

/**
 * A wrong outpoint does not weaken the balance correction, it inverts it: `knowsSpend`
 * asks whether any of the spend's outpoints is still in GDK's UTXO set, and a list that
 * can never match is vacuously "all gone" — so the correction credits change against a
 * debit GDK has not made. These cover the two ways an outpoint is obtained.
 */

/** Displayed txid — big-endian. The wire format stores its reverse. */
const TXID = '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20';

const utxo = (txhash: string, pt_idx: number): GdkUtxo =>
  ({ txhash, pt_idx, satoshi: 1000, subaccount: 0 } as GdkUtxo);

describe('toOutpoints (GDK create reply → correction input)', () => {
  it("renames GDK's txhash/pt_idx without touching the values", () => {
    expect(toOutpoints([utxo('aa', 0), utxo('bb', 7)])).toEqual([
      { txHash: 'aa', vout: 0 },
      { txHash: 'bb', vout: 7 },
    ]);
  });

  it('maps an empty reply to an empty list rather than inventing one', () => {
    // correctionFor treats an empty list as "proves nothing", so this must stay empty
    expect(toOutpoints([])).toEqual([]);
  });
});

describe('extractOutpointsFromHex (raw hex → correction input)', () => {
  it('reverses the little-endian input hash back into a txid — Bitcoin', () => {
    const tx = new bitcoin.Transaction();
    tx.addInput(Buffer.from(TXID, 'hex').reverse(), 3);

    expect(extractOutpointsFromHex(tx.toHex(), false)).toEqual([{ txHash: TXID, vout: 3 }]);
  });

  it('reverses the little-endian input hash back into a txid — Liquid', () => {
    const tx = new liquid.Transaction();
    tx.addInput(Buffer.from(TXID, 'hex').reverse(), 5);

    expect(extractOutpointsFromHex(tx.toHex(), true)).toEqual([{ txHash: TXID, vout: 5 }]);
  });

  it('returns nothing on unparsable hex instead of throwing', () => {
    // This runs inside a broadcast: a throw here would fail a send that already went out
    expect(extractOutpointsFromHex('not-hex', false)).toEqual([]);
    expect(extractOutpointsFromHex('', true)).toEqual([]);
  });
});
