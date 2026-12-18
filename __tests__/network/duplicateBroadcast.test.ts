import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import { GdkError } from '../../src/services/gdk/errors';
import { duplicateBroadcastTxId } from '../../src/services/network/duplicateBroadcast';

const PREVIOUS_TX_ID = '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20';

describe('duplicateBroadcastTxId', () => {
  const bitcoinTx = new bitcoin.Transaction();
  bitcoinTx.addInput(Buffer.from(PREVIOUS_TX_ID, 'hex').reverse(), 0);

  const liquidTx = new liquid.Transaction();
  liquidTx.addInput(Buffer.from(PREVIOUS_TX_ID, 'hex').reverse(), 0);

  it('recovers the Bitcoin txid when GDK reports it already in a block', () => {
    expect(
      duplicateBroadcastTxId(
        new GdkError('sendrawtransaction RPC error -27: Transaction already in block chain'),
        bitcoinTx.toHex(),
        false,
      ),
    ).toBe(bitcoinTx.getId());
  });

  it('recovers the Liquid txid when GDK reports it already known', () => {
    expect(
      duplicateBroadcastTxId(
        new GdkError('sendrawtransaction RPC error -26: txn-already-known'),
        liquidTx.toHex(),
        true,
      ),
    ).toBe(liquidTx.getId());
  });

  it('does not turn other broadcast failures into success', () => {
    const hex = bitcoinTx.toHex();

    expect(
      duplicateBroadcastTxId(new GdkError('bad-txns-inputs-missingorspent'), hex, false),
    ).toBeNull();
    expect(
      duplicateBroadcastTxId(new GdkError('sendrawtransaction RPC error -27'), hex, false),
    ).toBeNull();
    expect(
      duplicateBroadcastTxId(new Error('Transaction already in block chain'), hex, false),
    ).toBeNull();
  });

  it('requires a parseable signed transaction', () => {
    const duplicate = new GdkError(
      'sendrawtransaction RPC error -27: Transaction already in block chain',
    );

    expect(duplicateBroadcastTxId(duplicate, undefined, false)).toBeNull();
    expect(duplicateBroadcastTxId(duplicate, 'not-hex', false)).toBeNull();
  });
});
