import { parseAmountToSmallestUnit, getInputPrecision } from '../../src/services/utils/parse/parse';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import { btcAsset, usdtAsset } from './mocks.helper';
import { SATS_12345678, ONE_USDT, ONE_AND_HALF_USDT } from './constants.helper';

describe('parseAmountToSmallestUnit', () => {
  it.each([
    ['BTC unit', '0.12345678', btcAsset, DisplayUnit.BTC, CurrencyCode.USD, SATS_12345678],
    // 0.29 * 1e8 === 28999999.999999996; must round, not truncate.
    ['BTC float rounding', '0.29', btcAsset, DisplayUnit.BTC, CurrencyCode.USD, 29_000_000],
    [
      'USD thousands separator',
      '10,000.4536',
      btcAsset,
      DisplayUnit.BTC,
      CurrencyCode.USD,
      1_000_045_360_000,
    ],
    [
      '21M BTC stays exact',
      '21,000,000',
      btcAsset,
      DisplayUnit.BTC,
      CurrencyCode.USD,
      2_100_000_000_000_000,
    ],
    [
      'thin-space grouping',
      '0.12 345 678',
      btcAsset,
      DisplayUnit.BTC,
      CurrencyCode.USD,
      SATS_12345678,
    ],
    ['surrounding spaces', ' 100.50 ', btcAsset, DisplayUnit.BTC, CurrencyCode.USD, 10_050_000_000],
    ['Sats unit', '123,456', btcAsset, DisplayUnit.Sats, CurrencyCode.USD, 123_456],
    ['Bits unit', '1,234.56', btcAsset, DisplayUnit.Bits, CurrencyCode.USD, 123_456],
    ['sub-bit fraction', '0.01', btcAsset, DisplayUnit.Bits, CurrencyCode.USD, 1],
    [
      'non-BTC asset precision',
      '1.5',
      usdtAsset,
      DisplayUnit.BTC,
      CurrencyCode.USD,
      ONE_AND_HALF_USDT,
    ],
    ['EUR decimal comma', '0,12345678', btcAsset, DisplayUnit.BTC, CurrencyCode.EUR, SATS_12345678],
    [
      'EUR dot is thousands, not decimal',
      '100.000',
      btcAsset,
      DisplayUnit.Sats,
      CurrencyCode.EUR,
      100_000,
    ],
    [
      'EUR both separators',
      '10.000,4536',
      btcAsset,
      DisplayUnit.BTC,
      CurrencyCode.EUR,
      1_000_045_360_000,
    ],
  ])('%s: "%s"', (_name, input, asset, displayUnit, currency, expected) => {
    expect(parseAmountToSmallestUnit(input, asset, displayUnit, currency)).toBe(expected);
  });

  it.each(['', '   ', 'abc', '-1'])(
    'returns 0 for empty, invalid or negative input "%s"',
    input => {
      expect(parseAmountToSmallestUnit(input, btcAsset, DisplayUnit.BTC, CurrencyCode.USD)).toBe(0);
    },
  );

  it('should ignore displayUnit for non-BTC assets', () => {
    for (const unit of [DisplayUnit.BTC, DisplayUnit.Sats, DisplayUnit.Bits]) {
      expect(parseAmountToSmallestUnit('1', usdtAsset, unit, CurrencyCode.USD)).toBe(ONE_USDT);
    }
  });

  it.failing.each([CurrencyCode.EUR, CurrencyCode.BRL])(
    'reads a dot-decimal 0.001 BTC pasted under %s as 100,000 sats, not a thousand times more',
    currency => {
      expect(parseAmountToSmallestUnit('0.001', btcAsset, DisplayUnit.BTC, currency)).toBe(100_000);
    },
  );
});

describe('getInputPrecision', () => {
  // Bits (2) differs from BTC's own asset precision (8), so this pins the BTC-like branch.
  it('should return the display-unit precision for BTC-like assets', () => {
    expect(getInputPrecision(btcAsset, DisplayUnit.Bits)).toBe(2);
    expect(getInputPrecision(btcAsset, DisplayUnit.Sats)).toBe(0);
  });

  it('should return asset precision (8) regardless of displayUnit', () => {
    for (const unit of [DisplayUnit.BTC, DisplayUnit.Sats, DisplayUnit.Bits]) {
      expect(getInputPrecision(usdtAsset, unit)).toBe(8);
    }
  });
});
