// No React or service imports so this stays unit-testable in isolation.

export interface Viewport {
  start: number;
  end: number;
}

export const FULL_VIEWPORT: Viewport = { start: 0, end: 1 };

const PADDING_RATIO = 0.995;

// Fraction of the dataset the user may pan past either data edge.
const VIEWPORT_EXTENSION = 0.5;

// A coarser feed renders the preserved window with fewer samples; expand below this.
const MIN_POINTS_ON_SWAP = 20;

// A re-anchor landing flush against the feed start lets a still-moving finger
// chain-coarsen; keep this much history to the left. Shared with `windowFitsFinerFeed`.
const MIN_LEFT_RUNWAY_ON_SWAP = 0.25;

export const Y_LABEL_MIN_DECIMALS = 1;
const Y_LABEL_MAX_DECIMALS = 3;

// Abbreviated prices round to a fixed quantum (100 currency units at one decimal in the
// "K" band, 100,000 in "M"), so a range narrower than a few of those quanta - a deep Y
// zoom, or a large-denomination currency at rest - prints the same string on several
// pills. Widen the mantissa until the labels differ.
export const pickYLabelDecimals = (
  prices: readonly number[],
  label: (price: number, decimalPlaces: number) => string,
): number => {
  for (let decimals = Y_LABEL_MIN_DECIMALS; decimals < Y_LABEL_MAX_DECIMALS; decimals++) {
    const labels = prices.map(price => label(price, decimals));
    if (new Set(labels).size === labels.length) return decimals;
  }
  return Y_LABEL_MAX_DECIMALS;
};

// The modal derives its Y-axis overlays from this same fit, so it must be the
// single source. Empty input yields `{ Infinity, -Infinity }`.
export const computeYRange = (points: readonly { y: number }[]): { minY: number; maxY: number } => {
  // Spread-args Math.min/max blow the stack on long timeframes (ALL ≈ 365+ pts).
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.y < min) min = p.y;
    if (p.y > max) max = p.y;
  }
  return { minY: min * PADDING_RATIO, maxY: max * 1.01 };
};

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

// Every consumer treats an x fraction as a position along `length - 1` samples.
export const snapIndex = (fraction: number, length: number): number =>
  Math.round(clamp01(fraction) * (length - 1));

// The chart draws inside `chartWidth - rightMargin`; normalizing over the full
// width would place the crosshair up to `rightMargin` px left of the finger.
export const touchXToChartFraction = (
  x: number,
  chartWidth: number,
  rightMargin: number,
): number => {
  const effectiveWidth = chartWidth - rightMargin;
  if (effectiveWidth <= 0) return 0;
  return clamp01(x / effectiveWidth);
};

// Touches in the right gutter map to fractions > 1 (future time) instead of
// clamping, bounded so the crosshair never leaves the SVG.
export const touchXToChartFractionExtended = (
  x: number,
  chartWidth: number,
  rightMargin: number,
): number => {
  const effectiveWidth = chartWidth - rightMargin;
  if (effectiveWidth <= 0) return 0;
  const maxFraction = chartWidth / effectiveWidth;
  return Math.max(0, Math.min(maxFraction, x / effectiveWidth));
};

/** Touch Y (in the gesture surface's space) to a Y inside the plotted area. */
export const touchYToChartY = (touchY: number, chartHeight: number, chartTop = 0): number =>
  Math.max(0, Math.min(touchY - chartTop, chartHeight));

// Past the newest sample there is no point to snap to, so the crosshair free-floats
// at the finger: `x` bounded by the SVG width, `y` by the plotted height.
export const futureCrosshairPoint = (
  xFraction: number,
  touchY: number,
  chartWidth: number,
  rightMargin: number,
  chartHeight: number,
  chartTop = 0,
): { x: number; y: number } => ({
  x: Math.min(xFraction * (chartWidth - rightMargin), chartWidth),
  y: touchYToChartY(touchY, chartHeight, chartTop),
});

export const yScaleFor = (height: number, minY: number, maxY: number): number =>
  height / (maxY - minY || 1);

// Takes the scale rather than the range: the curve builder maps every sampled point
// per frame, so the division stays hoisted out of that loop.
export const priceToY = (price: number, height: number, minY: number, scaleY: number): number =>
  height - (price - minY) * scaleY;

// Inverse of the chart's price→pixel mapping.
export const priceAtY = (y: number, height: number, minY: number, maxY: number): number => {
  if (height <= 0) return minY;
  return maxY - (y / height) * (maxY - minY);
};

// Jitter floor for a resting finger; one definition so every chart tracks a drag identically.
export const CROSSHAIR_FRACTION_THRESHOLD = 0.002;
export const CROSSHAIR_TOUCH_Y_THRESHOLD_PX = 2;

// Shared by the modal's data sub-rectangle and the coarsen-swap trigger so
// the two can't drift onto different formulas.
export const viewportBlankFractions = (viewport: Viewport): { left: number; right: number } => {
  const span = viewport.end - viewport.start;
  if (span <= 0) return { left: 0, right: 0 };
  return {
    left: Math.max(0, -viewport.start) / span,
    right: Math.max(0, viewport.end - 1) / span,
  };
};

// `left`/`right` may overshoot the data by one sample on purpose: drawing that
// overshoot keeps the curve time-aligned with ticks instead of jumping at sample boundaries.
export const sliceViewport = (
  viewport: Viewport,
  n: number,
): { i0: number; i1: number; left: number; right: number } | null => {
  const span = viewport.end - viewport.start;
  if (n < 2 || span <= 0) return null;
  const start = clamp01(viewport.start);
  const end = clamp01(viewport.end);
  if (end <= start) return null;
  const i0 = Math.floor(start * (n - 1));
  const i1 = Math.ceil(end * (n - 1));
  return {
    i0,
    i1,
    left: (i0 / (n - 1) - viewport.start) / span,
    right: (viewport.end - i1 / (n - 1)) / span,
  };
};

export const viewportToAbsoluteWindow = (
  viewport: Viewport,
  dataStart: number,
  dataEnd: number,
): { startTs: number; endTs: number } => {
  const dataSpan = dataEnd - dataStart;
  return {
    startTs: dataStart + viewport.start * dataSpan,
    endTs: dataStart + viewport.end * dataSpan,
  };
};

export const absoluteWindowToViewport = (
  window: { startTs: number; endTs: number },
  dataStart: number,
  dataEnd: number,
): Viewport => {
  const dataSpan = dataEnd - dataStart;
  return {
    start: (window.startTs - dataStart) / dataSpan,
    end: (window.endTs - dataStart) / dataSpan,
  };
};

// Requiring the runway keeps a fine-swap a pure translation and adds hysteresis:
// a just-coarsened window starts before the finer feed, so it can't swap straight back.
export const windowFitsFinerFeed = (
  window: { startTs: number; endTs: number },
  finerStart: number,
  finerEnd: number,
): boolean => {
  const finerSpan = finerEnd - finerStart;
  if (finerSpan <= 0) return false;
  return (
    window.endTs <= finerEnd && window.startTs >= finerStart + MIN_LEFT_RUNWAY_ON_SWAP * finerSpan
  );
};

// Callers gate on `dataEnd > dataStart` first.
export const reanchorViewport = (
  pending: { startTs: number; endTs: number },
  dataStart: number,
  dataEnd: number,
  dataLength: number,
): Viewport => {
  const { start: rawStart, end: rawEnd } = absoluteWindowToViewport(pending, dataStart, dataEnd);

  if (rawEnd <= 0 || rawStart >= 1) return FULL_VIEWPORT;

  let start = Math.max(0, rawStart);
  let end = Math.min(1, rawEnd);
  let span = end - start;

  if (dataLength > 1) {
    const minSpan = Math.min(1, MIN_POINTS_ON_SWAP / (dataLength - 1));
    if (span < minSpan) {
      const center = (start + end) / 2;
      span = minSpan;
      start = center - span / 2;
      end = center + span / 2;
      if (start < 0) {
        start = 0;
        end = span;
      } else if (end > 1) {
        end = 1;
        start = 1 - span;
      }
    }
  }

  // Shift right rather than zoom so the scale the user was looking at is preserved.
  if (start < MIN_LEFT_RUNWAY_ON_SWAP) {
    span = end - start;
    start = MIN_LEFT_RUNWAY_ON_SWAP;
    end = start + span;
    if (end > 1) {
      end = 1;
      start = Math.max(0, 1 - span);
    }
  }

  return { start, end };
};

export const clampViewport = (start: number, span: number): Viewport => {
  let s = start;
  let e = start + span;
  if (s < 0) {
    s = 0;
    e = Math.min(1, span);
  }
  if (e > 1) {
    e = 1;
    s = Math.max(0, 1 - span);
  }
  return { start: s, end: e };
};

// Pan may push past the data edges (no rubber-band); the active-pill reset is the way back.
export const clampViewportExtended = (start: number, span: number, minSpan: number): Viewport => {
  const maxSpan = 1 + 2 * VIEWPORT_EXTENSION;
  const finalSpan = Math.max(minSpan, Math.min(maxSpan, span));
  const minStart = -VIEWPORT_EXTENSION;
  const maxStart = 1 + VIEWPORT_EXTENSION - finalSpan;
  const s = Math.max(minStart, Math.min(maxStart < minStart ? minStart : maxStart, start));
  return { start: s, end: s + finalSpan };
};

// 0.1 dp is below one physical pixel at any density. The path string is rebuilt in JS and
// re-parsed natively on every pan frame, so every digit dropped is work saved twice.
export const roundPathCoord = (v: number): number => Math.round(v * 10) / 10;

// Indices worth drawing when several points share one 1-dp column: the column's first,
// lowest, highest and last point, in data order. Keeps every spike, and returns every
// index when points are at least 1 dp apart.
export const pathPointIndices = (
  points: readonly { y: number }[],
  startX: number,
  scaleX: number,
): number[] => {
  const kept: number[] = [];
  let column = Number.NaN;
  let first = 0;
  let low = 0;
  let high = 0;
  let last = 0;
  const flush = () => {
    const picks = [first, low, high, last].sort((a, b) => a - b);
    for (let k = 0; k < picks.length; k++) {
      if (k === 0 || picks[k] !== picks[k - 1]) kept.push(picks[k]);
    }
  };
  for (let i = 0; i < points.length; i++) {
    const c = Math.floor(startX + i * scaleX);
    if (c !== column) {
      if (i > 0) flush();
      column = c;
      first = low = high = last = i;
      continue;
    }
    if (points[i].y < points[low].y) low = i;
    if (points[i].y > points[high].y) high = i;
    last = i;
  }
  if (points.length > 0) flush();
  return kept;
};
