import { formatFiat } from '../../src/services/utils/format/format';
import { CurrencyCode } from '../../src/services/utils/types';

describe('formatFiat with abbreviated', () => {
  it('abbreviates thousands with a K suffix', () => {
    expect(formatFiat(94250, CurrencyCode.USD, { abbreviated: true })).toBe('$94K');
    expect(formatFiat(94250, CurrencyCode.USD, { abbreviated: true, decimalPlaces: 1 })).toBe(
      '$94.3K',
    );
  });

  it('abbreviates millions with an M suffix', () => {
    expect(formatFiat(1_500_000, CurrencyCode.USD, { abbreviated: true, decimalPlaces: 2 })).toBe(
      '$1.50M',
    );
    expect(formatFiat(2_000_000, CurrencyCode.USD, { abbreviated: true })).toBe('$2M');
  });

  it('leaves sub-thousand values un-suffixed and crosses K exactly at 1000', () => {
    expect(formatFiat(500, CurrencyCode.USD, { abbreviated: true })).toBe('$500');
    expect(formatFiat(0, CurrencyCode.USD, { abbreviated: true })).toBe('$0');
    expect(formatFiat(999, CurrencyCode.USD, { abbreviated: true })).toBe('$999');
    expect(formatFiat(1000, CurrencyCode.USD, { abbreviated: true })).toBe('$1K');
  });

  it('honours sign and withSymbol like the full format', () => {
    expect(
      formatFiat(1234, CurrencyCode.USD, { abbreviated: true, decimalPlaces: 2, sign: 'always' }),
    ).toBe('+$1.23K');
    expect(
      formatFiat(-1234, CurrencyCode.USD, { abbreviated: true, decimalPlaces: 2, sign: 'always' }),
    ).toBe('-$1.23K');
    expect(formatFiat(94250, CurrencyCode.USD, { abbreviated: true, withSymbol: false })).toBe(
      '94K',
    );
  });

  it('uses the currency decimal separator and trailing-symbol placement', () => {
    // CZK: trailing "Kč", comma decimal separator.
    expect(formatFiat(94250, CurrencyCode.CZK, { abbreviated: true, decimalPlaces: 1 })).toBe(
      '94,3K Kč',
    );
    expect(formatFiat(1_500_000, CurrencyCode.CZK, { abbreviated: true, decimalPlaces: 2 })).toBe(
      '1,50M Kč',
    );
  });
});
