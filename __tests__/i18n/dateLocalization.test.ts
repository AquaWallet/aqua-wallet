// Node ships full ICU while Hermes uses the platform's: these prove the formatters follow the
// app language, not that a locale's data is present on a device.
import i18n, { resources } from '../../src/i18n';
import {
  formatExpirationDate,
  formatCountdown,
  formatTransactionDate,
  formatTimeOrDate,
  formatMonthShort,
} from '../../src/services/utils/date/date';
import {
  formatCrosshairLabel,
  generateXTicksWithStep,
} from '../../src/components/PriceChart/PriceChartLabels';

const TS = Date.UTC(2026, 9, 15, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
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
    }),
  );
});

const AM_PM = /\b[AaPp]\.?\s?[Mm]\.?(?![a-z])/;
const afternoon = new Date(2026, 9, 15, 15, 45).getTime();
const midnight = new Date(2026, 9, 15, 0, 5).getTime();
const noon = new Date(2026, 9, 15, 12, 5).getTime();

it('writes English times on a 12-hour clock with AM/PM', () => {
  expect(formatTransactionDate(afternoon)).toBe('Oct 15, 2026, 3:45 PM');
  expect(formatTimeOrDate(Date.now())).toMatch(AM_PM);
  expect(formatCrosshairLabel(midnight, DAY)).toMatch(/ 12:05\sAM$/);
  expect(formatCrosshairLabel(noon, DAY)).toMatch(/ 12:05\sPM$/);
});

it('keeps the 24-hour clock of a language that uses it', async () => {
  await i18n.changeLanguage('de');
  expect(formatTransactionDate(afternoon)).toMatch(/ 15:45$/);
  expect(formatCrosshairLabel(midnight, DAY)).toMatch(/ 0?0:05$/);
});

it.each(Object.keys(resources))('never writes midnight as hour 24 or 0 AM in %s', async code => {
  await i18n.changeLanguage(code);
  expect(formatCrosshairLabel(midnight, DAY)).toMatch(/ (0?0:05|12:05\s\D+)$/);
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
