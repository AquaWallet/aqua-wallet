import * as bitcoin from 'bitcoinjs-lib';
import {
  gdkUtxoToMarketUtxo,
  p2shP2wpkhRedeemScript,
} from '../../../src/services/swap/sideswap/market/gdkUtxoToMarketUtxo';
import type { GdkUtxo } from '../../../src/services/gdk/models/GdkConfig';

/** GDK docs example singlesig Liquid p2sh-p2wpkh pubkey */
const SAMPLE_PUBKEY = '030e18cc1d6474e092264aa44e7b81ce1068f2b12ec748c96f217d8de5cb2555dc';

function baseUtxo(overrides: Partial<GdkUtxo> = {}): GdkUtxo {
  return {
    txhash: 'eea0ccc14f823dfcf6afcaf9f57db43aac294d675dd19bb3b563fc11ee169864',
    pt_idx: 1,
    subaccount: 0,
    satoshi: 12340,
    asset_id: '5ac9f65c0efcc4775e0baec4ec03abdde22473cd3cf33c0419ca290e0751b225',
    assetblinder: 'a986f588d8f05e337627bc780732efde594ad3cf32cb17e994dc7dcb25bc72fd',
    amountblinder: '8efb0d0b21e6f14960f4c2affc166e50555f03bfc5ece3f2992b6ab4fd975caf',
    address_type: 'p2sh-p2wpkh',
    public_key: SAMPLE_PUBKEY,
    ...overrides,
  };
}

describe('p2shP2wpkhRedeemScript', () => {
  it('builds 0014 + HASH160(pubkey) (22 bytes)', () => {
    const redeem = p2shP2wpkhRedeemScript(SAMPLE_PUBKEY);
    const expectedHash = Buffer.from(
      bitcoin.crypto.hash160(Buffer.from(SAMPLE_PUBKEY, 'hex')),
    ).toString('hex');
    expect(redeem).toBe(`0014${expectedHash}`);
    expect(redeem.length).toBe(44); // 22 bytes hex
  });

  it('rejects non-compressed pubkey length', () => {
    expect(() => p2shP2wpkhRedeemScript('02aa')).toThrow(/compressed pubkey/);
  });
});

describe('gdkUtxoToMarketUtxo', () => {
  it('sets redeem_script for p2sh-p2wpkh', () => {
    const market = gdkUtxoToMarketUtxo(baseUtxo());
    expect(market.redeem_script).toBe(p2shP2wpkhRedeemScript(SAMPLE_PUBKEY));
    expect(market.txid).toBe(baseUtxo().txhash);
    expect(market.vout).toBe(1);
    expect(market.value).toBe(12340);
  });

  it('sets redeem_script null for native p2wpkh', () => {
    const market = gdkUtxoToMarketUtxo(baseUtxo({ address_type: 'p2wpkh', public_key: undefined }));
    expect(market.redeem_script).toBeNull();
  });

  it('throws when p2sh-p2wpkh lacks public_key', () => {
    expect(() => gdkUtxoToMarketUtxo(baseUtxo({ public_key: undefined }))).toThrow(
      /missing public_key/,
    );
  });

  it('throws on unsupported address_type', () => {
    expect(() => gdkUtxoToMarketUtxo(baseUtxo({ address_type: 'p2tr' }))).toThrow(
      /Unsupported Liquid UTXO/,
    );
  });

  it('throws when required spend fields are missing', () => {
    expect(() => gdkUtxoToMarketUtxo(baseUtxo({ txhash: '' }))).toThrow(/txhash/);
    expect(() => gdkUtxoToMarketUtxo(baseUtxo({ asset_id: undefined }))).toThrow(/asset_id/);
    expect(() =>
      gdkUtxoToMarketUtxo(baseUtxo({ satoshi: undefined as unknown as number })),
    ).toThrow(/satoshi/);
    expect(() => gdkUtxoToMarketUtxo(baseUtxo({ assetblinder: undefined }))).toThrow(
      /assetblinder/,
    );
    expect(() => gdkUtxoToMarketUtxo(baseUtxo({ amountblinder: undefined }))).toThrow(
      /amountblinder/,
    );
  });
});
