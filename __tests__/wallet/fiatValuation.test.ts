jest.mock('../../src/services/gdk/NativeGdk', () => ({}));

import { computeFiatValuation, isSameValuation } from '../../src/services/wallet/fiatValuation';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { CurrencyCode } from '../../src/services/utils/types';

const BTC = Asset.fromId(AssetId.BTC);
const LBTC = Asset.fromId(AssetId.LBTC);
const LUSDT = Asset.fromId(AssetId.USDT_LIQUID);

// 100,000 EUR per BTC; 1 USD = 0.9 EUR; smallest units are 1e-8 of a unit.
const convert = {
  satoshiToFiat: (satoshi: number) => satoshi,
  usdToFiat: (usd: number) => usd * 0.9,
  fromSmallestUnit: (smallestUnit: number) => smallestUnit / 100_000_000,
};

const valuation = (balances: Array<[Asset, number]>, usdRateAvailable: boolean) =>
  computeFiatValuation(
    {
      currency: CurrencyCode.EUR,
      usdRateAvailable,
      balances: balances.map(([asset, balance]) => ({ asset, balance })),
    },
    convert,
  );

describe('computeFiatValuation', () => {
  it('values an empty wallet at 0, with a 0 entry per bitcoin-like asset', () => {
    const result = valuation(
      [
        [BTC, 0],
        [LBTC, 0],
        [LUSDT, 0],
      ],
      false,
    );

    expect(result.total).toBe(0);
    expect([...result.byAsset]).toEqual([
      [AssetId.BTC, 0],
      [AssetId.LBTC, 0],
    ]);
  });

  it('leaves the total null, but the rows valued, while an L-USDt balance lacks the USD rate', () => {
    const result = valuation(
      [
        [BTC, 1_000],
        [LBTC, 2_000],
        [LUSDT, 500_000_000],
      ],
      false,
    );

    expect(result.total).toBeNull();
    expect(result.byAsset.get(AssetId.BTC)).toBe(1_000);
    expect(result.byAsset.get(AssetId.LBTC)).toBe(2_000);
  });

  it('folds an L-USDt balance into the total once the USD rate is cached', () => {
    const result = valuation(
      [
        [BTC, 1_000],
        [LUSDT, 500_000_000],
      ],
      true,
    );

    expect(result.total).toBeCloseTo(1_000 + 5 * 0.9);
    expect(result.byAsset.has(AssetId.USDT_LIQUID)).toBe(false);
  });
});

describe('isSameValuation', () => {
  it('treats the same figures in another currency as a change', () => {
    const eur = valuation([[BTC, 0]], false);
    const usd = { ...eur, currency: CurrencyCode.USD };

    expect(isSameValuation(eur, valuation([[BTC, 0]], false))).toBe(true);
    expect(isSameValuation(eur, usd)).toBe(false);
    expect(isSameValuation(null, eur)).toBe(false);
  });
});
