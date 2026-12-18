import { DisplayUnit } from '../../src/services/utils/units';
import {
  convertFromSmallestUnit,
  convertSatsToUnit,
  convertToSmallestUnit,
  convertUnitToSats,
  smallestUnitToValue,
  valueToSmallestUnit,
} from '../../src/services/utils/units/convert';
import { btcAsset, lbtcAsset, usdtAsset } from './mocks.helper';
import {
  ONE_BTC_IN_SATS,
  HALF_BTC_IN_SATS,
  SATS_12345678,
  SATS_12345,
  ONE_SAT,
  ONE_AND_HALF_USDT,
} from './constants.helper';

describe('convertSatsToUnit', () => {
  describe('BTC unit', () => {
    it('should convert 100,000,000 sats to 1 BTC', () => {
      expect(convertSatsToUnit(ONE_BTC_IN_SATS, DisplayUnit.BTC)).toBe(1);
    });

    it('should convert 50,000,000 sats to 0.5 BTC', () => {
      expect(convertSatsToUnit(HALF_BTC_IN_SATS, DisplayUnit.BTC)).toBe(0.5);
    });

    it('should convert 1 sat to 0.00000001 BTC', () => {
      expect(convertSatsToUnit(ONE_SAT, DisplayUnit.BTC)).toBe(0.00000001);
    });
  });

  describe('Bits unit', () => {
    it('should convert 100 sats to 1 bit', () => {
      expect(convertSatsToUnit(100, DisplayUnit.Bits)).toBe(1);
    });

    it('should convert 12,345,678 sats to 123,456.78 bits', () => {
      expect(convertSatsToUnit(SATS_12345678, DisplayUnit.Bits)).toBe(123456.78);
    });
  });
});

describe('convertUnitToSats', () => {
  describe('BTC unit', () => {
    it('should convert 1 BTC to 100,000,000 sats', () => {
      expect(convertUnitToSats(1, DisplayUnit.BTC)).toBe(ONE_BTC_IN_SATS);
    });

    it('should convert 0.5 BTC to 50,000,000 sats', () => {
      expect(convertUnitToSats(0.5, DisplayUnit.BTC)).toBe(HALF_BTC_IN_SATS);
    });

    it('should convert 0.00000001 BTC to 1 sat', () => {
      expect(convertUnitToSats(0.00000001, DisplayUnit.BTC)).toBe(ONE_SAT);
    });
  });

  describe('Bits unit', () => {
    it('should convert 1 bit to 100 sats', () => {
      expect(convertUnitToSats(1, DisplayUnit.Bits)).toBe(100);
    });

    it('should convert 123,456.78 bits to 12,345,678 sats', () => {
      expect(convertUnitToSats(123456.78, DisplayUnit.Bits)).toBe(SATS_12345678);
    });
  });
});

describe('smallestUnitToValue', () => {
  it('should convert with precision 8', () => {
    expect(smallestUnitToValue(ONE_BTC_IN_SATS, 8)).toBe(1);
    expect(smallestUnitToValue(HALF_BTC_IN_SATS, 8)).toBe(0.5);
    expect(smallestUnitToValue(ONE_SAT, 8)).toBe(0.00000001);
  });

  it('should convert with precision 2', () => {
    expect(smallestUnitToValue(100, 2)).toBe(1);
    expect(smallestUnitToValue(150, 2)).toBe(1.5);
  });
});

describe('valueToSmallestUnit', () => {
  it('should convert with precision 8', () => {
    expect(valueToSmallestUnit(1, 8)).toBe(ONE_BTC_IN_SATS);
    expect(valueToSmallestUnit(0.5, 8)).toBe(HALF_BTC_IN_SATS);
    expect(valueToSmallestUnit(0.00000001, 8)).toBe(ONE_SAT);
  });

  it('should convert with precision 2', () => {
    expect(valueToSmallestUnit(1, 2)).toBe(100);
    expect(valueToSmallestUnit(1.5, 2)).toBe(150);
  });

  it('should round to nearest integer', () => {
    // 1.234 with precision 2 = 123.4 → rounds to 123
    expect(valueToSmallestUnit(1.234, 2)).toBe(123);
  });
});

// Each row would convert differently through the other branch, so a swapped
// isBtcLike() check fails here.
describe('convertToSmallestUnit / convertFromSmallestUnit', () => {
  it.each([
    ['BTC uses the display unit', btcAsset, DisplayUnit.Bits, 1.5, 150],
    ['L-BTC uses the display unit', lbtcAsset, DisplayUnit.Sats, SATS_12345, SATS_12345],
    [
      'USDt uses asset precision, ignoring the display unit',
      usdtAsset,
      DisplayUnit.Bits,
      1.5,
      ONE_AND_HALF_USDT,
    ],
  ])('%s', (_name, asset, displayUnit, value, smallestUnit) => {
    expect(convertToSmallestUnit(value, asset, displayUnit)).toBe(smallestUnit);
    expect(convertFromSmallestUnit(smallestUnit, asset, displayUnit)).toBe(value);
  });
});

describe('round-trip conversion', () => {
  it('should preserve value when converting sats → BTC → sats', () => {
    const btc = convertSatsToUnit(SATS_12345678, DisplayUnit.BTC);
    const backToSats = convertUnitToSats(btc, DisplayUnit.BTC);
    expect(backToSats).toBe(SATS_12345678);
  });

  it('should preserve value when converting sats → Bits → sats', () => {
    const divisibleBySatsPerBit = 12_345_600; // divisible by 100 for clean round-trip
    const bits = convertSatsToUnit(divisibleBySatsPerBit, DisplayUnit.Bits);
    const backToSats = convertUnitToSats(bits, DisplayUnit.Bits);
    expect(backToSats).toBe(divisibleBySatsPerBit);
  });

  it('should preserve value for smallestUnit conversions', () => {
    const original = 123_456_789;
    const value = smallestUnitToValue(original, 8);
    const back = valueToSmallestUnit(value, 8);
    expect(back).toBe(original);
  });
});
