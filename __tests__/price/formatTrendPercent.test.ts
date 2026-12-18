import {
  formatTrendPercent,
  TREND_ROCKET,
  ROCKET_PERCENT_THRESHOLD,
} from '../../src/services/price/utils';
import { utilsService } from '../../src/services/utils/UtilsService';
import { CurrencyCode } from '../../src/services/utils/types';
import { forceLTRText } from '../../src/theme/rtl';

const usd = (percent: number) => utilsService.format.percent(percent, CurrencyCode.USD);
const eur = (percent: number) => utilsService.format.percent(percent, CurrencyCode.EUR);

describe('formatTrendPercent', () => {
  it('formats an ordinary percent with 2dp and no sign when unsigned', () => {
    expect(formatTrendPercent(12.345, usd)).toBe(`${forceLTRText('12.35')}%`);
  });

  it('uses the currency decimal separator', () => {
    expect(formatTrendPercent(-0.33, eur, { isNegative: true })).toBe(`-${forceLTRText('0,33')}%`);
  });

  it('prefixes a sign when isNegative is provided', () => {
    expect(formatTrendPercent(12.34, usd, { isNegative: false })).toBe(
      `+${forceLTRText('12.34')}%`,
    );
    expect(formatTrendPercent(12.34, usd, { isNegative: true })).toBe(`-${forceLTRText('12.34')}%`);
  });

  it('shows the rocket glyph past the shared threshold, regardless of sign option', () => {
    const huge = ROCKET_PERCENT_THRESHOLD + 1;
    // Signed and unsigned paths must render a given percent identically.
    expect(formatTrendPercent(huge, usd)).toBe(TREND_ROCKET);
    expect(formatTrendPercent(huge, usd, { isNegative: false })).toBe(TREND_ROCKET);
    expect(formatTrendPercent(-huge, usd, { isNegative: true })).toBe(TREND_ROCKET);
  });

  it('does not rocket exactly at the threshold', () => {
    expect(formatTrendPercent(ROCKET_PERCENT_THRESHOLD, usd)).toBe(`${forceLTRText('1,000.00')}%`);
  });
});
