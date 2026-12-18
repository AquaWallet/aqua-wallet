import {
  appendStoredBlindingData,
  getFeeRowAsset,
} from '../../src/services/transactions/transactionUtils';
import { Asset, AssetId } from '../../src/services/wallet/types';
import {
  GdkTransactionType,
  type GdkTransaction,
} from '../../src/services/gdk/models/GdkTransaction';

const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);
const lbtcId = lbtc.toLiquidId();
const usdtId = usdt.toLiquidId();
const depixId = Asset.fromId(AssetId.DEPIX).toLiquidId();

/** Build a GDK tx, defaulting to an outgoing L-BTC-only movement. */
const tx = (over: Partial<GdkTransaction>): GdkTransaction => ({
  type: GdkTransactionType.OUTGOING,
  satoshi: { [lbtcId]: -34 },
  ...over,
});

const chipSweep = (over: Partial<GdkTransaction> = {}): GdkTransaction =>
  tx({
    type: GdkTransactionType.MIXED,
    fee: 36,
    satoshi: { [lbtcId]: -36, [usdtId]: 100_000_000 },
    ...over,
  });

describe('getFeeRowAsset', () => {
  it('returns the sent asset for a USDt send viewed on the L-BTC page', () => {
    // L-BTC entry is just the fee; the USDt entry is the actually-sent asset.
    expect(getFeeRowAsset(tx({ satoshi: { [lbtcId]: -34, [usdtId]: -5_000_000 } }), lbtc)).toEqual({
      liquidAssetId: usdtId,
      purpose: 'send',
    });
  });

  it('returns undefined for a pure L-BTC send (no other asset)', () => {
    expect(getFeeRowAsset(tx({ satoshi: { [lbtcId]: -100 } }), lbtc)).toBeUndefined();
  });

  it('returns undefined for non-outgoing transactions', () => {
    const satoshi = { [lbtcId]: -34, [usdtId]: -5_000_000 };
    for (const type of [
      GdkTransactionType.INCOMING,
      GdkTransactionType.REDEPOSIT,
      GdkTransactionType.SWAP,
    ]) {
      expect(getFeeRowAsset(tx({ type, satoshi }), lbtc)).toBeUndefined();
    }
  });

  it('returns undefined when the viewing asset is not L-BTC', () => {
    // Same tx viewed on the USDt page must stay a normal send, not a fee.
    expect(
      getFeeRowAsset(tx({ satoshi: { [lbtcId]: -34, [usdtId]: -5_000_000 } }), usdt),
    ).toBeUndefined();
  });

  it('returns the first non-L-BTC entry when several are present', () => {
    expect(
      getFeeRowAsset(tx({ satoshi: { [lbtcId]: -34, [usdtId]: -5, [depixId]: -9 } }), lbtc),
    ).toEqual({ liquidAssetId: usdtId, purpose: 'send' });
  });

  it.each([
    [
      'returns the received asset for a mixed tx whose L-BTC leg is exactly the fee',
      chipSweep(),
      lbtc,
      { liquidAssetId: usdtId, purpose: 'receive' },
    ],
    [
      'returns the received asset for a mixed tx whose L-BTC leg is below the fee',
      chipSweep({ satoshi: { [lbtcId]: -20, [usdtId]: 100_000_000 } }),
      lbtc,
      { liquidAssetId: usdtId, purpose: 'receive' },
    ],
    [
      'returns the asset the wallet gained, not one it spent',
      chipSweep({ satoshi: { [lbtcId]: -36, [depixId]: -9, [usdtId]: 100_000_000 } }),
      lbtc,
      { liquidAssetId: usdtId, purpose: 'receive' },
    ],
    [
      'returns undefined for a mixed tx whose L-BTC leg is larger than the fee',
      chipSweep({ satoshi: { [lbtcId]: -1000, [usdtId]: 100_000_000 } }),
      lbtc,
      undefined,
    ],
    [
      'returns undefined for a mixed tx whose L-BTC leg is positive',
      chipSweep({ satoshi: { [lbtcId]: 20, [depixId]: -9, [usdtId]: 100_000_000 } }),
      lbtc,
      undefined,
    ],
    [
      'returns undefined for a mixed tx that reports no fee',
      chipSweep({ fee: undefined }),
      lbtc,
      undefined,
    ],
    [
      'returns undefined for the same mixed tx viewed on the USDt page',
      chipSweep(),
      usdt,
      undefined,
    ],
    [
      'returns undefined for a tx shaped like a chip sweep that GDK does not type mixed',
      chipSweep({ type: GdkTransactionType.INCOMING }),
      lbtc,
      undefined,
    ],
  ])('%s', (_name, gdkTx, viewingAsset, expected) => {
    expect(getFeeRowAsset(gdkTx, viewingAsset)).toEqual(expected);
  });
});

describe('appendStoredBlindingData', () => {
  it('adds the stored quadruples after the ones GDK could unblind', () => {
    expect(appendStoredBlindingData('abc#blinded=1,a1,b1,c1', 'abc', '2,a2,b2,c2')).toBe(
      'abc#blinded=1,a1,b1,c1,2,a2,b2,c2',
    );
  });

  it('builds the fragment from the stored data alone when GDK unblinded nothing', () => {
    expect(appendStoredBlindingData(undefined, 'abc', '2,a2,b2,c2')).toBe('abc#blinded=2,a2,b2,c2');
  });
});
