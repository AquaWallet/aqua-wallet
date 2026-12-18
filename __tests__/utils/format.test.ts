import { formatFiat, formatCrypto, formatFeeRate } from '../../src/services/utils/format/format';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import { THIN_SPACE, APPROX_GLYPH } from '../../src/services/utils/format/constants';
import { btcAsset, lbtcAsset, usdtAsset } from './mocks.helper';
import {
  ONE_BTC_IN_SATS,
  SATS_12345678,
  SATS_12340000,
  SATS_12345,
  SATS_10000,
  ONE_SAT,
  ONE_USDT,
  ONE_AND_HALF_USDT,
} from './constants.helper';

describe('formatFiat', () => {
  describe('USD formatting', () => {
    it('should format with dollar sign and comma separators', () => {
      expect(formatFiat(1234.56, CurrencyCode.USD)).toBe('$1,234.56');
    });

    it('should format large numbers with thousands separators', () => {
      expect(formatFiat(1234567.89, CurrencyCode.USD)).toBe('$1,234,567.89');
    });

    it('should format without symbol when withSymbol is false', () => {
      expect(formatFiat(1234.56, CurrencyCode.USD, { withSymbol: false })).toBe('1,234.56');
    });

    it('should respect custom decimal places', () => {
      expect(formatFiat(1234.5678, CurrencyCode.USD, { decimalPlaces: 4 })).toBe('$1,234.5678');
    });
  });

  describe('EUR formatting', () => {
    it('should format with euro sign and dot thousands separator', () => {
      expect(formatFiat(1234.56, CurrencyCode.EUR)).toBe('€1.234,56');
    });

    it('should format negative numbers', () => {
      expect(formatFiat(-1234.56, CurrencyCode.EUR)).toBe('-€1.234,56');
    });
  });

  describe('RUB formatting', () => {
    it('should format with ruble sign trailing', () => {
      expect(formatFiat(1234.56, CurrencyCode.RUB)).toBe(`1${THIN_SPACE}234,56 ₽`);
    });
  });

  describe('JPY formatting', () => {
    it('should format with 2 decimal places', () => {
      expect(formatFiat(1234, CurrencyCode.JPY)).toBe('¥1,234.00');
    });
  });
});

describe('formatCrypto', () => {
  describe('BTC asset with BTC display unit', () => {
    it('should format 1 BTC correctly', () => {
      const result = formatCrypto(ONE_BTC_IN_SATS, btcAsset, DisplayUnit.BTC, CurrencyCode.USD);
      expect(result).toBe(`1.00${THIN_SPACE}000${THIN_SPACE}000`);
    });

    it('should format 0.12345678 BTC with thin space grouping', () => {
      const result = formatCrypto(SATS_12345678, btcAsset, DisplayUnit.BTC, CurrencyCode.USD);
      expect(result).toBe(`0.12${THIN_SPACE}345${THIN_SPACE}678`);
    });

    it('should format zero correctly', () => {
      const result = formatCrypto(0, btcAsset, DisplayUnit.BTC, CurrencyCode.USD);
      expect(result).toBe(`0.00${THIN_SPACE}000${THIN_SPACE}000`);
    });

    it('should remove trailing zeros when removeTrailingZeros is true', () => {
      const result = formatCrypto(SATS_12340000, btcAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        removeTrailingZeros: true,
      });
      expect(result).toBe(`0.12${THIN_SPACE}34`);
    });

    it('should append ticker when withTicker is true', () => {
      const result = formatCrypto(ONE_BTC_IN_SATS, btcAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe(`1.00${THIN_SPACE}000${THIN_SPACE}000 BTC`);
    });
  });

  describe('BTC asset with Sats display unit', () => {
    it('should format as integer with thousands separator', () => {
      const result = formatCrypto(SATS_12345678, btcAsset, DisplayUnit.Sats, CurrencyCode.USD);
      expect(result).toBe('12,345,678');
    });

    it('should format 1 sat correctly', () => {
      const result = formatCrypto(ONE_SAT, btcAsset, DisplayUnit.Sats, CurrencyCode.USD);
      expect(result).toBe('1');
    });

    it('should append ticker when withTicker is true', () => {
      const result = formatCrypto(SATS_12345, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe('12,345 Sats');
    });
  });

  describe('BTC asset with Bits display unit', () => {
    it('should format correctly (100 sats = 1 bit)', () => {
      const result = formatCrypto(SATS_12345678, btcAsset, DisplayUnit.Bits, CurrencyCode.USD);
      expect(result).toBe('123,456.78');
    });

    it('should append ticker when withTicker is true', () => {
      const result = formatCrypto(SATS_10000, btcAsset, DisplayUnit.Bits, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe('100.00 Bits');
    });
  });

  describe('L-BTC asset', () => {
    it('should use L-BTC ticker', () => {
      const result = formatCrypto(ONE_BTC_IN_SATS, lbtcAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe(`1.00${THIN_SPACE}000${THIN_SPACE}000 L-BTC`);
    });

    it('should use L-Sats ticker for Sats unit', () => {
      const result = formatCrypto(SATS_12345, lbtcAsset, DisplayUnit.Sats, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe('12,345 L-Sats');
    });

    it('should use L-Bits ticker for Bits unit', () => {
      const result = formatCrypto(SATS_10000, lbtcAsset, DisplayUnit.Bits, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe('100.00 L-Bits');
    });
  });

  describe('USDt asset (non-BTC)', () => {
    it('should format using asset precision, not display unit', () => {
      const result = formatCrypto(ONE_USDT, usdtAsset, DisplayUnit.Sats, CurrencyCode.USD);
      expect(result).toBe('1.00000000');
    });

    it('should use asset ticker regardless of display unit', () => {
      const result = formatCrypto(ONE_USDT, usdtAsset, DisplayUnit.Sats, CurrencyCode.USD, {
        withTicker: true,
      });
      expect(result).toBe('1.00000000 USDT');
    });

    it('should remove trailing zeros when requested', () => {
      const result = formatCrypto(ONE_AND_HALF_USDT, usdtAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        removeTrailingZeros: true,
      });
      expect(result).toBe('1.5');
    });

    it('should keep the fixed 2dp compact-stablecoin precision even when removeTrailingZeros is set', () => {
      const result = formatCrypto(ONE_AND_HALF_USDT, usdtAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        compactStablecoin: true,
        removeTrailingZeros: true,
      });
      expect(result).toBe('1.50');
    });

    it('should show a non-zero sub-cent stablecoin amount in full with revealSubCent', () => {
      const options = { compactStablecoin: true, revealSubCent: true };
      const format = (amount: number) =>
        formatCrypto(amount, usdtAsset, DisplayUnit.BTC, CurrencyCode.USD, options);

      expect(format(-10)).toBe('-0.0000001');
      expect(format(123_400_000)).toBe('1.23');
      expect(format(0)).toBe('0.00');
    });

    it('should show a stablecoin amount with digits past 2 decimals in full with revealFullPrecision', () => {
      const options = { compactStablecoin: true, revealFullPrecision: true };
      const format = (amount: number) =>
        formatCrypto(amount, usdtAsset, DisplayUnit.BTC, CurrencyCode.USD, options);

      expect(format(100_050_000)).toBe('1.00050000');
      expect(format(-500_000)).toBe('-0.00500000');
      expect(format(29_000_000)).toBe('0.29');
      expect(format(0)).toBe('0.00');
    });
  });

  describe('EUR locale formatting', () => {
    it('should use comma as decimal separator', () => {
      const result = formatCrypto(SATS_12345678, btcAsset, DisplayUnit.BTC, CurrencyCode.EUR);
      expect(result).toBe(`0,12${THIN_SPACE}345${THIN_SPACE}678`);
    });

    it('should use dot as thousands separator for Sats', () => {
      const result = formatCrypto(SATS_12345678, btcAsset, DisplayUnit.Sats, CurrencyCode.EUR);
      expect(result).toBe('12.345.678');
    });
  });
});

describe('formatFiat sign/approx options', () => {
  it('auto (default): shows "-" for negative, nothing for positive/zero', () => {
    expect(formatFiat(-5, CurrencyCode.USD)).toBe('-$5.00');
    expect(formatFiat(5, CurrencyCode.USD)).toBe('$5.00');
    expect(formatFiat(0, CurrencyCode.USD)).toBe('$0.00');
  });

  it('always: shows "+" for positive/zero, "-" for negative', () => {
    expect(formatFiat(5, CurrencyCode.USD, { sign: 'always' })).toBe('+$5.00');
    expect(formatFiat(0, CurrencyCode.USD, { sign: 'always' })).toBe('+$0.00');
    expect(formatFiat(-5, CurrencyCode.USD, { sign: 'always' })).toBe('-$5.00');
  });

  it('never: strips any sign character regardless of value', () => {
    expect(formatFiat(-5, CurrencyCode.USD, { sign: 'never' })).toBe('$5.00');
    expect(formatFiat(5, CurrencyCode.USD, { sign: 'never' })).toBe('$5.00');
  });

  it('applies sign before the value with withSymbol: false', () => {
    expect(formatFiat(-5, CurrencyCode.USD, { withSymbol: false })).toBe('-5.00');
    expect(formatFiat(5, CurrencyCode.USD, { withSymbol: false, sign: 'always' })).toBe('+5.00');
  });

  it('prefixes the approx glyph + one space ahead of any sign/symbol', () => {
    expect(formatFiat(5, CurrencyCode.USD, { approx: true })).toBe(`${APPROX_GLYPH} $5.00`);
    expect(formatFiat(-5, CurrencyCode.USD, { approx: true })).toBe(`${APPROX_GLYPH} -$5.00`);
  });

  it('composes approx with withSymbol: false', () => {
    expect(formatFiat(5, CurrencyCode.USD, { approx: true, withSymbol: false })).toBe(
      `${APPROX_GLYPH} 5.00`,
    );
  });
});

describe('formatCrypto sign/approx options', () => {
  it('auto (default): shows "-" for negative, nothing for positive/zero (BTC-like)', () => {
    expect(formatCrypto(-SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD)).toBe('-10,000');
    expect(formatCrypto(SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD)).toBe('10,000');
    expect(formatCrypto(0, btcAsset, DisplayUnit.Sats, CurrencyCode.USD)).toBe('0');
  });

  it('always: shows "+" for positive/zero, "-" for negative (BTC-like)', () => {
    expect(
      formatCrypto(SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, { sign: 'always' }),
    ).toBe('+10,000');
    expect(formatCrypto(0, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, { sign: 'always' })).toBe(
      '+0',
    );
    expect(
      formatCrypto(-SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, { sign: 'always' }),
    ).toBe('-10,000');
  });

  it('never: strips any sign character regardless of value (BTC-like)', () => {
    expect(
      formatCrypto(-SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, { sign: 'never' }),
    ).toBe('10,000');
  });

  it('applies sign for non-BTC-like (stablecoin) assets too', () => {
    expect(
      formatCrypto(-ONE_AND_HALF_USDT, usdtAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        compactStablecoin: true,
      }),
    ).toBe('-1.50');
    expect(
      formatCrypto(ONE_AND_HALF_USDT, usdtAsset, DisplayUnit.BTC, CurrencyCode.USD, {
        sign: 'always',
        compactStablecoin: true,
      }),
    ).toBe('+1.50');
  });

  it('sign is applied before the ticker when withTicker: true', () => {
    expect(
      formatCrypto(-SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, {
        withTicker: true,
      }),
    ).toBe('-10,000 Sats');
  });

  it('prefixes the approx glyph + one space ahead of any sign/ticker', () => {
    expect(
      formatCrypto(SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, { approx: true }),
    ).toBe(`${APPROX_GLYPH} 10,000`);
    expect(
      formatCrypto(-SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, {
        approx: true,
        withTicker: true,
      }),
    ).toBe(`${APPROX_GLYPH} -10,000 Sats`);
  });

  it('composes approx with sign: always (used by ghost PEG to-leg rows)', () => {
    expect(
      formatCrypto(SATS_10000, btcAsset, DisplayUnit.Sats, CurrencyCode.USD, {
        sign: 'always',
        approx: true,
      }),
    ).toBe(`${APPROX_GLYPH} +10,000`);
  });
});

describe('formatFiat rounding option', () => {
  it('nearest (default) keeps toFixed rounding', () => {
    expect(formatFiat(25.101, CurrencyCode.USD)).toBe('$25.10');
    expect(formatFiat(25.105001, CurrencyCode.USD)).toBe('$25.11');
  });

  it('up: rounds any fraction of a cent up', () => {
    expect(formatFiat(25.101, CurrencyCode.USD, { rounding: 'up' })).toBe('$25.11');
  });

  it('down: drops any fraction of a cent', () => {
    expect(formatFiat(25.109, CurrencyCode.USD, { rounding: 'down' })).toBe('$25.10');
  });

  it('does not move a value that is already on a cent despite float noise', () => {
    // 2.1 * 100 === 210.00000000000003 and 4.35 * 100 === 434.99999999999994
    expect(formatFiat(2.1, CurrencyCode.USD, { rounding: 'up' })).toBe('$2.10');
    expect(formatFiat(4.35, CurrencyCode.USD, { rounding: 'down' })).toBe('$4.35');
  });

  it('honours decimalPlaces', () => {
    expect(formatFiat(25.01, CurrencyCode.USD, { rounding: 'up', decimalPlaces: 0 })).toBe('$26');
  });
});

describe('formatFeeRate', () => {
  it('renders an integer rate without decimals', () => {
    expect(formatFeeRate(12, CurrencyCode.USD)).toBe('12 Sats/vB');
  });

  it('renders a fractional rate with its decimals', () => {
    expect(formatFeeRate(1.5, CurrencyCode.USD)).toBe('1.5 Sats/vB');
  });
});
