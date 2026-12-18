// Node ships full ICU while Hermes uses the platform's: these prove the formatters follow the
// app language, not that a locale's data is present on a device.
import i18n, { resources } from '../../src/i18n';
import {
  formatExpirationDate,
  formatCountdown,
  formatTransactionDate,
  formatMonthShort,
} from '../../src/services/utils/date/date';
import {
  formatCrosshairLabel,
  generateXTicksWithStep,
} from '../../src/components/PriceChart/PriceChartLabels';

const TS = Date.UTC(2026, 9, 15, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('names months in the app language, not en-US', async () => {
  const dates = () => [
    formatTransactionDate(TS),
    formatExpirationDate(TS),
    formatCrosshairLabel(TS, 200 * DAY),
  ];
  const axis = () =>
    generateXTicksWithStep(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)).ticks.map(
      tick => tick.label,
    );
  const english = { dates: dates(), axis: axis() };
  await i18n.changeLanguage('de');

  dates().forEach((label, i) => expect(label).not.toBe(english.dates[i]));
  // The axis label cache must not serve the previous language's month names.
  expect(axis()).not.toEqual(english.axis);
  expect(dates()[0]).toBe(
    new Date(TS).toLocaleString('de', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: false,
    }),
  );
});

// 24-hour time is a product requirement in every language, midnight included.
it.each(Object.keys(resources))('keeps times on a 24-hour clock in %s', async code => {
  await i18n.changeLanguage(code);
  const midnight = new Date(2026, 9, 15, 0, 5).getTime();

  expect(formatCrosshairLabel(midnight, DAY)).toMatch(/ 00:05$/);
  const afternoon = formatTransactionDate(new Date(2026, 9, 15, 15, 45).getTime());
  expect(afternoon).toMatch(/15[:.]45/);
  expect(afternoon).not.toMatch(/\b[AaPp]\.?\s?[Mm]\.?\b/);
});

it('writes Serbian dates in Latin script, like the Serbian copy', async () => {
  await i18n.changeLanguage('sr');
  expect([formatTransactionDate(TS), formatMonthShort(new Date(TS))].join(' ')).not.toMatch(
    /[Ѐ-ӿ]/,
  );
});

it('preserves the expired default while allowing a zero countdown', () => {
  expect(formatCountdown(0)).toBe(i18n.t('expired'));
  expect(formatCountdown(-1, { zeroAsCountdown: true })).toBe('0:00');
  expect(formatCountdown(1200, { zeroAsCountdown: true })).toBe('20:00');
});
