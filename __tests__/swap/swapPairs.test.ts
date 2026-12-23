import { Asset, AssetId } from '../../src/services/wallet/types';
import { compareAssetOrder, sortByWalletOrder } from '../../src/services/wallet/assetUtils';
import {
  canSwap,
  getDefaultSwapPair,
  getSwapPairsFor,
  getSwapType,
  getSwappableAssets,
  isHiddenSwapAsset,
  isMarketOnlySwapPair,
  isBtcLusdtShiftPair,
  SwapType,
} from '../../src/services/swap/types';

const ids = (assets: Asset[]): AssetId[] => assets.map(a => a.id);

describe('SWAP_PAIRS regional assets (issue #271)', () => {
  describe('canSwap', () => {
    it('allows L-BTC -> DePix/EURx/MEXAS', () => {
      expect(canSwap(Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.DEPIX))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.EURX))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.MEXAS))).toBe(true);
    });

    it('allows DePix/EURx/MEXAS -> L-BTC (bidirectional)', () => {
      expect(canSwap(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.LBTC))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.EURX), Asset.fromId(AssetId.LBTC))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.MEXAS), Asset.fromId(AssetId.LBTC))).toBe(true);
    });

    it('allows DePix ↔ USDt (market API pair, issue #900)', () => {
      expect(canSwap(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.USDT_LIQUID))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.USDT_LIQUID), Asset.fromId(AssetId.DEPIX))).toBe(true);
    });

    it('does not regress existing pairs', () => {
      expect(canSwap(Asset.fromId(AssetId.BTC), Asset.fromId(AssetId.LBTC))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.BTC))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.USDT_LIQUID))).toBe(true);
      expect(canSwap(Asset.fromId(AssetId.USDT_LIQUID), Asset.fromId(AssetId.LBTC))).toBe(true);
    });
  });

  describe('getSwapType', () => {
    it('routes regional <-> L-BTC pairs to ATOMIC_SWAP (both directions)', () => {
      for (const id of [AssetId.DEPIX, AssetId.EURX, AssetId.MEXAS]) {
        expect(getSwapType(Asset.fromId(AssetId.LBTC), Asset.fromId(id))).toBe(
          SwapType.ATOMIC_SWAP,
        );
        expect(getSwapType(Asset.fromId(id), Asset.fromId(AssetId.LBTC))).toBe(
          SwapType.ATOMIC_SWAP,
        );
      }
    });

    it('routes DePix ↔ USDt to ATOMIC_SWAP (both directions)', () => {
      expect(getSwapType(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.USDT_LIQUID))).toBe(
        SwapType.ATOMIC_SWAP,
      );
      expect(getSwapType(Asset.fromId(AssetId.USDT_LIQUID), Asset.fromId(AssetId.DEPIX))).toBe(
        SwapType.ATOMIC_SWAP,
      );
    });

    it('keeps BTC <-> L-BTC as peg (no regression)', () => {
      expect(getSwapType(Asset.fromId(AssetId.BTC), Asset.fromId(AssetId.LBTC))).toBe(
        SwapType.PEG_IN,
      );
      expect(getSwapType(Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.BTC))).toBe(
        SwapType.PEG_OUT,
      );
    });

    it('routes BTC <-> L-USDt to CROSS_CHAIN_SWAP, and only that pair is the SideShift one', () => {
      const btc = Asset.fromId(AssetId.BTC);
      const usdt = Asset.fromId(AssetId.USDT_LIQUID);
      expect(getSwapType(btc, usdt)).toBe(SwapType.CROSS_CHAIN_SWAP);
      expect(getSwapType(usdt, btc)).toBe(SwapType.CROSS_CHAIN_SWAP);
      expect(isBtcLusdtShiftPair(btc, usdt)).toBe(true);
      expect(isBtcLusdtShiftPair(usdt, btc)).toBe(true);
      expect(isBtcLusdtShiftPair(Asset.fromId(AssetId.LBTC), usdt)).toBe(false);
      expect(isBtcLusdtShiftPair(Asset.fromId(AssetId.USDT_ETH), usdt)).toBe(false);
    });

    it('returns null for unsupported pairs', () => {
      expect(getSwapType(Asset.fromId(AssetId.BTC), Asset.fromId(AssetId.DEPIX))).toBeNull();
      expect(getSwapType(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.EURX))).toBeNull();
    });
  });

  describe('getSwapPairsFor (raw matrix)', () => {
    it('L-BTC targets are exactly [BTC, USDt, DePix, EURx, MEXAS] in display order', () => {
      expect(ids(getSwapPairsFor(Asset.fromId(AssetId.LBTC)))).toEqual([
        AssetId.BTC,
        AssetId.USDT_LIQUID,
        AssetId.DEPIX,
        AssetId.EURX,
        AssetId.MEXAS,
      ]);
    });

    it('USDt targets are [L-BTC, DePix, BTC] in display order', () => {
      expect(ids(getSwapPairsFor(Asset.fromId(AssetId.USDT_LIQUID)))).toEqual([
        AssetId.LBTC,
        AssetId.DEPIX,
        AssetId.BTC,
      ]);
    });

    it('BTC targets are [L-BTC, USDt] in display order', () => {
      expect(ids(getSwapPairsFor(Asset.fromId(AssetId.BTC)))).toEqual([
        AssetId.LBTC,
        AssetId.USDT_LIQUID,
      ]);
    });

    it('DePix targets are [L-BTC, USDt]; EURx/MEXAS stay L-BTC only', () => {
      expect(ids(getSwapPairsFor(Asset.fromId(AssetId.DEPIX)))).toEqual([
        AssetId.LBTC,
        AssetId.USDT_LIQUID,
      ]);
      expect(ids(getSwapPairsFor(Asset.fromId(AssetId.EURX)))).toEqual([AssetId.LBTC]);
      expect(ids(getSwapPairsFor(Asset.fromId(AssetId.MEXAS)))).toEqual([AssetId.LBTC]);
    });
  });

  describe('isMarketOnlySwapPair', () => {
    it('flags only DePix ↔ USDt', () => {
      expect(
        isMarketOnlySwapPair(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.USDT_LIQUID)),
      ).toBe(true);
      expect(
        isMarketOnlySwapPair(Asset.fromId(AssetId.USDT_LIQUID), Asset.fromId(AssetId.DEPIX)),
      ).toBe(true);
      expect(isMarketOnlySwapPair(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.LBTC))).toBe(
        false,
      );
      expect(
        isMarketOnlySwapPair(Asset.fromId(AssetId.USDT_LIQUID), Asset.fromId(AssetId.LBTC)),
      ).toBe(false);
      expect(isMarketOnlySwapPair(Asset.fromId(AssetId.DEPIX), Asset.fromId(AssetId.EURX))).toBe(
        false,
      );
    });
  });

  describe('isHiddenSwapAsset', () => {
    it('hides only MEXAS', () => {
      expect(isHiddenSwapAsset(AssetId.MEXAS)).toBe(true);
      expect(isHiddenSwapAsset(AssetId.DEPIX)).toBe(false);
      expect(isHiddenSwapAsset(AssetId.EURX)).toBe(false);
      expect(isHiddenSwapAsset(AssetId.LBTC)).toBe(false);
    });
  });

  describe('getSwappableAssets', () => {
    it('includes core + regional assets that have a swap pair', () => {
      const swappable = ids(getSwappableAssets());
      expect(swappable).toEqual(
        expect.arrayContaining([
          AssetId.BTC,
          AssetId.LBTC,
          AssetId.USDT_LIQUID,
          AssetId.DEPIX,
          AssetId.EURX,
        ]),
      );
    });
  });
});

describe('getDefaultSwapPair', () => {
  const visibleDeliver = [
    AssetId.BTC,
    AssetId.LBTC,
    AssetId.USDT_LIQUID,
    AssetId.DEPIX,
    AssetId.EURX,
  ];

  it.each([
    [
      'L-BTC held, alongside earlier assets',
      [AssetId.BTC, AssetId.LBTC],
      AssetId.LBTC,
      AssetId.USDT_LIQUID,
    ],
    ['only BTC held', [AssetId.BTC, AssetId.USDT_LIQUID], AssetId.BTC, AssetId.LBTC],
    ['only USDt held', [AssetId.USDT_LIQUID, AssetId.EURX], AssetId.USDT_LIQUID, AssetId.LBTC],
    ['only DePix held', [AssetId.DEPIX], AssetId.DEPIX, AssetId.USDT_LIQUID],
    ['only EURx held', [AssetId.EURX], AssetId.EURX, AssetId.LBTC],
    ['only a non-selectable asset held', [AssetId.MEXAS], AssetId.LBTC, AssetId.USDT_LIQUID],
    ['nothing held', [], AssetId.LBTC, AssetId.USDT_LIQUID],
  ])('%s', (_, held, deliver, receive) => {
    const pair = getDefaultSwapPair(
      visibleDeliver.map(id => Asset.fromId(id)),
      getSwapPairsFor,
      a => (held.includes(a.id) ? 1 : 0),
    );
    expect([pair.deliver.id, pair.receive.id]).toEqual([deliver, receive]);
  });

  it('follows the Manage Assets order when L-BTC is not held', () => {
    const preferences = {
      [AssetId.LBTC]: { order: 1 },
      [AssetId.DEPIX]: { order: 2 },
      [AssetId.USDT_LIQUID]: { order: 3 },
      [AssetId.EURX]: { order: 4 },
    };
    const held = [AssetId.USDT_LIQUID, AssetId.DEPIX];
    const pair = getDefaultSwapPair(
      sortByWalletOrder(
        visibleDeliver.map(id => Asset.fromId(id)),
        compareAssetOrder(preferences),
      ),
      getSwapPairsFor,
      a => (held.includes(a.id) ? 1 : 0),
    );
    expect([pair.deliver.id, pair.receive.id]).toEqual([AssetId.DEPIX, AssetId.USDT_LIQUID]);
  });
});
