import {
  MS_PER_HOUR,
  MS_PER_DAY,
  MS_PER_YEAR,
  formatTimeHHmm,
  formatDayMonth,
  formatMonthShort,
  formatYear,
  epochDayIndex,
  formatLocalized,
} from '../../services/utils/date';
import i18n from '../../i18n';

// The axis never prints the year, so the readout always does.
export function formatCrosshairLabel(ts: number, spanMs: number): string {
  const d = new Date(ts);
  const time = formatTimeHHmm(d);
  if (spanMs <= 36 * MS_PER_HOUR) {
    return `${formatLocalized(
      d,
      { month: 'short', day: 'numeric', year: 'numeric' },
      'toLocaleDateString',
    )} ${time}`;
  }
  if (spanMs <= 14 * MS_PER_DAY) {
    return `${formatLocalized(
      d,
      { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
      'toLocaleDateString',
    )} ${time}`;
  }
  if (spanMs <= 2 * MS_PER_YEAR) {
    return formatLocalized(
      d,
      { month: 'short', day: 'numeric', year: 'numeric' },
      'toLocaleDateString',
    );
  }
  return formatLocalized(d, { month: 'short', year: 'numeric' }, 'toLocaleDateString');
}

/** One line: a time for hour steps, a date otherwise. The readout carries the year. */
export interface XTick {
  ts: number;
  label: string;
}

export type XTickStepKind =
  | 'hour'
  | 'day'
  /** 1st and 15th of each month. */
  | 'semimonth'
  /** 1st/7th/13th/19th/25th, restarting each month so the same day numbers always appear. */
  | 'sixday'
  | 'month'
  | 'year';

interface TickStep {
  kind: XTickStepKind;
  /** Stride in `kind` units; the fixed-calendar steps (semimonth, sixday) ignore it. */
  n: number;
  fmt: (d: Date) => string;
}

const SIXDAY_ANCHORS = [1, 7, 13, 19, 25];

// Coarsest → finest. Sub-hour steps are deliberately absent: "14:30" ticks read as
// random. Every step is calendar-anchored so a tick set never shifts while panning.
const TICK_LADDER: TickStep[] = [
  { kind: 'year', n: 1, fmt: formatYear },
  { kind: 'month', n: 3, fmt: formatMonthShort },
  { kind: 'month', n: 1, fmt: formatMonthShort },
  { kind: 'semimonth', n: 1, fmt: formatDayMonth },
  { kind: 'sixday', n: 1, fmt: formatDayMonth },
  { kind: 'day', n: 2, fmt: formatDayMonth },
  { kind: 'day', n: 1, fmt: formatDayMonth },
  { kind: 'hour', n: 6, fmt: formatTimeHHmm },
  { kind: 'hour', n: 4, fmt: formatTimeHHmm },
  { kind: 'hour', n: 3, fmt: formatTimeHHmm },
  { kind: 'hour', n: 1, fmt: formatTimeHHmm },
];

function snapUp(ts: number, step: TickStep): number {
  const d = new Date(ts);
  switch (step.kind) {
    case 'hour': {
      d.setMinutes(0, 0, 0);
      const h = d.getHours();
      const rem = h % step.n;
      // Truncation may land below `ts` (06:20 -> 06:00); the first tick must not precede the window.
      if (rem !== 0 || d.getTime() < ts) d.setHours(h + (step.n - rem));
      return d.getTime();
    }
    case 'day': {
      d.setHours(0, 0, 0, 0);
      // Multi-day strides key to the absolute day index, not the window start.
      const rem = epochDayIndex(d) % step.n;
      if (rem !== 0) d.setDate(d.getDate() + (step.n - rem));
      if (d.getTime() < ts) d.setDate(d.getDate() + step.n);
      return d.getTime();
    }
    case 'semimonth': {
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() < 15 ? 1 : 15);
      if (d.getTime() < ts) {
        if (d.getDate() === 1) {
          d.setDate(15);
        } else {
          d.setDate(1);
          d.setMonth(d.getMonth() + 1);
        }
      }
      return d.getTime();
    }
    case 'sixday': {
      d.setHours(0, 0, 0, 0);
      const day = d.getDate();
      const anchor = SIXDAY_ANCHORS.filter(a => a <= day).pop() as number;
      d.setDate(anchor);
      if (d.getTime() < ts) return advance(d.getTime(), step);
      return d.getTime();
    }
    case 'month': {
      d.setDate(1);
      d.setHours(0, 0, 0, 0);
      const m = d.getMonth();
      const rem = m % step.n;
      if (rem !== 0) d.setMonth(m + (step.n - rem));
      if (d.getTime() < ts) d.setMonth(d.getMonth() + step.n);
      return d.getTime();
    }
    case 'year': {
      d.setMonth(0, 1);
      d.setHours(0, 0, 0, 0);
      if (d.getTime() < ts) d.setFullYear(d.getFullYear() + 1);
      return d.getTime();
    }
  }
}

function advance(ts: number, step: TickStep): number {
  const d = new Date(ts);
  switch (step.kind) {
    case 'hour':
      d.setHours(d.getHours() + step.n);
      return d.getTime();
    case 'day':
      d.setDate(d.getDate() + step.n);
      return d.getTime();
    case 'semimonth':
      if (d.getDate() === 1) {
        d.setDate(15);
      } else {
        d.setDate(1);
        d.setMonth(d.getMonth() + 1);
      }
      return d.getTime();
    case 'sixday': {
      const day = d.getDate();
      if (day < 25) {
        d.setDate(day + 6);
      } else {
        d.setDate(1);
        d.setMonth(d.getMonth() + 1);
      }
      return d.getTime();
    }
    case 'month':
      d.setMonth(d.getMonth() + step.n);
      return d.getTime();
    case 'year':
      d.setFullYear(d.getFullYear() + step.n);
      return d.getTime();
  }
}

const MAX_TICKS = 6;

// toLocale* is Intl-backed (expensive on Hermes) and calendar-anchored ticks
// recur across pan frames. Keyed by language so a language switch never serves stale names.
const LABEL_CACHE_MAX = 2000;
const labelCache = new Map<string, XTick>();

function makeTick(ts: number, step: TickStep): XTick {
  const key = `${i18n.language}:${step.kind}:${ts}`;
  const cached = labelCache.get(key);
  if (cached) return cached;
  const tick: XTick = { ts, label: step.fmt(new Date(ts)) };
  if (labelCache.size >= LABEL_CACHE_MAX) labelCache.clear();
  labelCache.set(key, tick);
  return tick;
}

// Keeps the finest step whose tick count fits MAX_TICKS. A window with no
// calendar boundary at any step renders no labels rather than an arbitrary midpoint.
export function generateXTicksWithStep(
  viewStartTs: number,
  viewEndTs: number,
): { ticks: XTick[]; stepKind: XTickStepKind | null } {
  if (!(viewEndTs > viewStartTs)) return { ticks: [], stepKind: null };

  let best: XTick[] = [];
  let bestKind: XTickStepKind | null = null;

  for (const step of TICK_LADDER) {
    const ticks: XTick[] = [];
    let t = snapUp(viewStartTs, step);
    while (t <= viewEndTs && ticks.length <= MAX_TICKS) {
      ticks.push(makeTick(t, step));
      t = advance(t, step);
    }
    if (ticks.length === 0) continue;
    // Never truncate an overflowing step: that would bunch 7 ticks on the left edge.
    if (ticks.length > MAX_TICKS) break;
    best = ticks;
    bestKind = step.kind;
  }

  // Multi-decade fallback when even the 1-year stride overflows.
  if (best.length === 0) {
    for (const years of [2, 5, 10, 25, 100]) {
      const step: TickStep = { kind: 'year', n: years, fmt: formatYear };
      const ticks: XTick[] = [];
      let t = snapUp(viewStartTs, step);
      while (t <= viewEndTs && ticks.length <= MAX_TICKS) {
        ticks.push(makeTick(t, step));
        t = advance(t, step);
      }
      if (ticks.length > 0 && ticks.length <= MAX_TICKS) {
        best = ticks;
        bestKind = 'year';
        break;
      }
    }
  }

  return { ticks: best, stepKind: best.length > 0 ? bestKind : null };
}
