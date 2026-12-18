// Output comes from Intl and depends on the runtime locale/TZ, so these assert
// TZ-independent properties (branch selection, tick counts, ordering), not exact strings.

import {
  formatCrosshairLabel,
  generateXTicksWithStep,
} from '../../src/components/PriceChart/PriceChartLabels';

const generateXTicks = (startTs: number, endTs: number) =>
  generateXTicksWithStep(startTs, endTs).ticks;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;

// Mid-year, midday UTC — far from day/year boundaries so no reasonable TZ
// shift changes which day or year a label reports.
const NOW = Date.UTC(2021, 5, 15, 12, 0, 0);

// A time component rendered as HH:MM (24h). Present only for short spans.
const HAS_TIME = /\d{1,2}:\d{2}/;
const HAS_YEAR = /\d{4}/;
// A day number and a non-numeric month name, in whichever order the language uses ("Aug 22", "22 août").
const DAY_MONTH = /^(\d{1,2} \D+|\D+ \d{1,2})$/;

describe('formatCrosshairLabel', () => {
  it('shows a time and the year for spans up to 14 days', () => {
    for (const span of [1 * HOUR, 24 * HOUR, 5 * DAY]) {
      const label = formatCrosshairLabel(NOW, span);
      expect(label).toMatch(HAS_TIME);
      expect(label).toMatch(HAS_YEAR);
    }
  });

  it('drops the time but keeps the year for longer spans', () => {
    for (const span of [30 * DAY, 3 * YEAR]) {
      const label = formatCrosshairLabel(NOW, span);
      expect(label).not.toMatch(HAS_TIME);
      expect(label).toMatch(HAS_YEAR);
    }
  });
});

describe('generateXTicksWithStep', () => {
  const expectValidTickSet = (ticks: { ts: number }[], start: number, end: number) => {
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.length).toBeLessThanOrEqual(6); // MAX_TICKS
    for (const tick of ticks) {
      expect(tick.ts).toBeGreaterThanOrEqual(start);
      expect(tick.ts).toBeLessThanOrEqual(end);
    }
    // Strictly increasing.
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i].ts).toBeGreaterThan(ticks[i - 1].ts);
    }
  };

  it('returns no ticks and a null step for an empty or inverted window', () => {
    expect(generateXTicksWithStep(NOW, NOW)).toEqual({ ticks: [], stepKind: null });
    expect(generateXTicksWithStep(NOW, NOW - DAY)).toEqual({ ticks: [], stepKind: null });
  });

  // The 100-year row only finds ticks through the multi-decade fallback.
  it.each([
    ['6-hour', 6 * HOUR, 'hour'],
    ['6-day', 6 * DAY, 'day'],
    ['60-day', 60 * DAY, 'semimonth'],
    ['180-day', 180 * DAY, 'month'],
    ['4-year', 4 * YEAR, 'year'],
    ['100-year', 100 * YEAR, 'year'],
  ])('a %s window picks a bounded, ordered, in-range step', (_name, span, expectedKind) => {
    const start = NOW - span;
    const { ticks, stepKind } = generateXTicksWithStep(start, NOW);
    expect(stepKind).toBe(expectedKind);
    expectValidTickSet(ticks, start, NOW);
  });

  it('never emits an hour tick before the window start', () => {
    // 06:20 local on a stride that snaps to 06:00 when truncated — the tick
    // must step to the next boundary, not fall left of the axis.
    const start = new Date(2024, 5, 10, 6, 20).getTime();
    for (const spanHours of [3, 8, 20]) {
      const ticks = generateXTicks(start, start + spanHours * HOUR);
      expect(ticks.length).toBeGreaterThan(0);
      expect(ticks[0].ts).toBeGreaterThanOrEqual(start);
    }
  });

  it('keeps a tick that lands exactly on the window start', () => {
    const start = new Date(2024, 5, 10, 6, 0).getTime();
    const ticks = generateXTicks(start, start + 3 * HOUR);
    expect(ticks[0].ts).toBe(start);
  });

  // Labels are one line: a time on hour steps, a "day month" date otherwise, never a year.
  it('hour ticks show only a time', () => {
    const ticks = generateXTicks(NOW - 6 * HOUR, NOW);
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) {
      expect(tick.label).toMatch(HAS_TIME);
      expect(tick.label).not.toMatch(HAS_YEAR);
    }
  });

  it('day ticks show a day-month date without time or year', () => {
    for (const [start, end] of [
      [NOW - 6 * DAY, NOW],
      [NOW - 40 * DAY, NOW - 35 * DAY],
    ]) {
      const ticks = generateXTicks(start, end);
      expect(ticks.length).toBeGreaterThan(0);
      for (const tick of ticks) {
        expect(tick.label).toMatch(DAY_MONTH);
        expect(tick.label).not.toMatch(HAS_TIME);
        expect(tick.label).not.toMatch(HAS_YEAR);
      }
    }
  });

  it('uses an every-other-day stride for a one-week window', () => {
    const start = NOW - 7 * DAY;
    const { ticks, stepKind } = generateXTicksWithStep(start, NOW);
    expect(stepKind).toBe('day');
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(ticks.length).toBeLessThanOrEqual(4);
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i].ts - ticks[i - 1].ts).toBe(2 * DAY);
    }
  });

  it('keeps the same 2-day ticks while the window pans', () => {
    const a = generateXTicks(NOW - 7 * DAY, NOW);
    const b = generateXTicks(NOW - 7 * DAY + 12 * HOUR, NOW + 12 * HOUR);
    const shared = a.filter(t => b.some(u => u.ts === t.ts));
    expect(shared.length).toBeGreaterThanOrEqual(a.length - 1);
  });

  // TradingView cadence for the 1-month zoom: 1st / 7th / 13th / 19th / 25th,
  // restarting on every 1st.
  it('uses month-anchored six-day ticks for a one-month window', () => {
    const { ticks, stepKind } = generateXTicksWithStep(NOW - 30 * DAY, NOW);
    expect(stepKind).toBe('sixday');
    expect(ticks.length).toBeGreaterThanOrEqual(5);
    expect(ticks.length).toBeLessThanOrEqual(6);
    for (const tick of ticks) {
      const day = new Date(tick.ts).getDate();
      expect([1, 7, 13, 19, 25]).toContain(day);
      expect(tick.label).toMatch(DAY_MONTH);
      expect(tick.label).toMatch(new RegExp(`(^|\\D)${day}(\\D|$)`));
    }
  });

  it('restarts the six-day cadence on the 1st across a month boundary', () => {
    // May 20 → Jun 10 (local): expect May 25, Jun 1, Jun 7.
    const start = new Date(2021, 4, 20).getTime();
    const end = new Date(2021, 5, 10).getTime();
    const { ticks, stepKind } = generateXTicksWithStep(start, end);
    expect(stepKind).toBe('sixday');
    expect(ticks.map(t => new Date(t.ts).getDate())).toEqual([25, 1, 7]);
  });
});
