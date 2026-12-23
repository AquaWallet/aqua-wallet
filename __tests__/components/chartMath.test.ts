import {
  FULL_VIEWPORT,
  clamp01,
  clampViewport,
  clampViewportExtended,
  computeYRange,
  pathPointIndices,
  priceAtY,
  reanchorViewport,
  sliceViewport,
  touchXToChartFraction,
  touchXToChartFractionExtended,
  viewportBlankFractions,
  viewportToAbsoluteWindow,
  windowFitsFinerFeed,
} from '../../src/components/PriceChart/chartMath';

describe('computeYRange', () => {
  it('pads min down by 0.995 and max up by 1.01', () => {
    const { minY, maxY } = computeYRange([{ y: 100 }, { y: 200 }, { y: 150 }]);
    expect(minY).toBeCloseTo(100 * 0.995, 6);
    expect(maxY).toBeCloseTo(200 * 1.01, 6);
  });

  it('handles a single point (min === max before padding)', () => {
    const { minY, maxY } = computeYRange([{ y: 50 }]);
    expect(minY).toBeCloseTo(50 * 0.995, 6);
    expect(maxY).toBeCloseTo(50 * 1.01, 6);
  });

  it('returns Infinity/-Infinity for an empty series (caller gates on non-empty)', () => {
    const { minY, maxY } = computeYRange([]);
    expect(minY).toBe(Infinity);
    expect(maxY).toBe(-Infinity);
  });
});

describe('clamp01', () => {
  it('clamps into the 0..1 fraction space', () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0)).toBe(0);
    expect(clamp01(0.42)).toBeCloseTo(0.42, 6);
    expect(clamp01(1)).toBe(1);
    expect(clamp01(1.5)).toBe(1);
  });
});

describe('touchXToChartFraction', () => {
  const width = 300;
  const margin = 16;
  const effective = width - margin; // 284

  it('maps a touch to its fraction of the effective (gutter-excluded) width', () => {
    expect(touchXToChartFraction(effective / 2, width, margin)).toBeCloseTo(0.5, 6);
    expect(touchXToChartFraction(effective, width, margin)).toBeCloseTo(1, 6);
    expect(touchXToChartFraction(0, width, margin)).toBe(0);
  });

  it('clamps touches inside the right gutter to 1 (the latest point)', () => {
    expect(touchXToChartFraction(width, width, margin)).toBe(1);
    expect(touchXToChartFraction(width + 50, width, margin)).toBe(1);
  });

  it('clamps negative touches to 0', () => {
    expect(touchXToChartFraction(-40, width, margin)).toBe(0);
  });

  it('returns 0 (never inverts) when the effective width is non-positive', () => {
    // margin >= width must not divide by <=0 and flip the crosshair side.
    expect(touchXToChartFraction(10, 16, 16)).toBe(0);
    expect(touchXToChartFraction(10, 10, 16)).toBe(0);
  });
});

describe('touchXToChartFractionExtended', () => {
  const width = 300;
  const margin = 16;
  const effective = width - margin; // 284

  it('matches the clamped mapping inside the data area', () => {
    expect(touchXToChartFractionExtended(0, width, margin)).toBe(0);
    expect(touchXToChartFractionExtended(effective / 2, width, margin)).toBeCloseTo(0.5, 6);
    expect(touchXToChartFractionExtended(effective, width, margin)).toBeCloseTo(1, 6);
  });

  it('maps gutter touches past 1 instead of clamping', () => {
    const f = touchXToChartFractionExtended(effective + 8, width, margin);
    expect(f).toBeGreaterThan(1);
    expect(f).toBeCloseTo((effective + 8) / effective, 6);
  });

  it("caps at the chart's right edge (chartWidth / effectiveWidth)", () => {
    const cap = width / effective;
    expect(touchXToChartFractionExtended(width, width, margin)).toBeCloseTo(cap, 6);
    expect(touchXToChartFractionExtended(width + 50, width, margin)).toBeCloseTo(cap, 6);
  });

  it('clamps negative touches to 0', () => {
    expect(touchXToChartFractionExtended(-40, width, margin)).toBe(0);
  });

  it('returns 0 (never inverts) when the effective width is non-positive', () => {
    expect(touchXToChartFractionExtended(10, 16, 16)).toBe(0);
    expect(touchXToChartFractionExtended(10, 10, 16)).toBe(0);
  });
});

describe('priceAtY', () => {
  const height = 200;
  const minY = 50;
  const maxY = 150;
  const priceToPixel = (price: number) => height - ((price - minY) * height) / (maxY - minY);

  it('inverts the price→pixel mapping at top, middle, and bottom', () => {
    expect(priceAtY(0, height, minY, maxY)).toBeCloseTo(maxY, 6);
    expect(priceAtY(height / 2, height, minY, maxY)).toBeCloseTo((minY + maxY) / 2, 6);
    expect(priceAtY(height, height, minY, maxY)).toBeCloseTo(minY, 6);
  });

  it('round-trips arbitrary prices through the forward mapping', () => {
    for (const price of [50, 72.5, 100, 149.99]) {
      expect(priceAtY(priceToPixel(price), height, minY, maxY)).toBeCloseTo(price, 6);
    }
  });

  it('returns minY on a degenerate (non-positive) height', () => {
    expect(priceAtY(10, 0, minY, maxY)).toBe(minY);
    expect(priceAtY(10, -5, minY, maxY)).toBe(minY);
  });
});

describe('viewportBlankFractions', () => {
  it('is all 0 when parked inside the data', () => {
    expect(viewportBlankFractions({ start: 0, end: 1 })).toEqual({ left: 0, right: 0 });
    expect(viewportBlankFractions({ start: 0.3, end: 0.8 })).toEqual({ left: 0, right: 0 });
  });

  it('reports the blank fraction of the span when overscrolled left', () => {
    // start -0.2, span 1.0 -> 0.2 of the viewport is blank on the left.
    expect(viewportBlankFractions({ start: -0.2, end: 0.8 }).left).toBeCloseTo(0.2, 6);
    // start -0.1, span 0.5 -> 0.1 / 0.5 = 0.2.
    expect(viewportBlankFractions({ start: -0.1, end: 0.4 }).left).toBeCloseTo(0.2, 6);
  });

  it('reports the blank fraction of the span when overscrolled right', () => {
    // end 1.2, span 1.0 -> 0.2 of the viewport is blank on the right.
    expect(viewportBlankFractions({ start: 0.2, end: 1.2 }).right).toBeCloseTo(0.2, 6);
    // end 1.1, span 0.5 -> 0.1 / 0.5 = 0.2.
    expect(viewportBlankFractions({ start: 0.6, end: 1.1 }).right).toBeCloseTo(0.2, 6);
  });

  it('reports both sides when the viewport is wider than the data', () => {
    const { left, right } = viewportBlankFractions({ start: -0.5, end: 1.5 });
    expect(left).toBeCloseTo(0.25, 6);
    expect(right).toBeCloseTo(0.25, 6);
  });

  it('is all 0 for a degenerate (non-positive span) viewport', () => {
    expect(viewportBlankFractions({ start: 0.5, end: 0.5 })).toEqual({ left: 0, right: 0 });
    expect(viewportBlankFractions({ start: 0.5, end: 0.2 })).toEqual({ left: 0, right: 0 });
  });
});

describe('viewportToAbsoluteWindow', () => {
  it('maps a fractional viewport to absolute timestamps', () => {
    const w = viewportToAbsoluteWindow({ start: 0.25, end: 0.75 }, 1000, 5000);
    // span = 4000: start 1000 + 0.25*4000 = 2000, end 1000 + 0.75*4000 = 4000.
    expect(w.startTs).toBe(2000);
    expect(w.endTs).toBe(4000);
  });

  it('round-trips through reanchorViewport on the same feed', () => {
    const dataStart = 0;
    const dataEnd = 1000;
    const vp = { start: 0.4, end: 0.6 };
    const win = viewportToAbsoluteWindow(vp, dataStart, dataEnd);
    // Same feed, wide window, well right of the runway -> unchanged.
    const back = reanchorViewport(win, dataStart, dataEnd, 1000);
    expect(back.start).toBeCloseTo(vp.start, 6);
    expect(back.end).toBeCloseTo(vp.end, 6);
  });
});

describe('reanchorViewport', () => {
  const dataStart = 0;
  const dataEnd = 1000;

  it('falls back to the full feed when the window is entirely left of coverage', () => {
    const next = reanchorViewport({ startTs: -500, endTs: -10 }, dataStart, dataEnd, 1000);
    expect(next).toEqual(FULL_VIEWPORT);
  });

  it('falls back to the full feed when the window is entirely right of coverage', () => {
    const next = reanchorViewport({ startTs: 1000, endTs: 1200 }, dataStart, dataEnd, 1000);
    expect(next).toEqual(FULL_VIEWPORT);
  });

  it('expands a too-narrow window to MIN_POINTS_ON_SWAP around its center', () => {
    // dataLength 101 -> minSpan = 20/100 = 0.2. Raw window 0.50..0.52 (span 0.02).
    const next = reanchorViewport({ startTs: 500, endTs: 520 }, dataStart, dataEnd, 101);
    // center 0.51, expanded to span 0.2 -> 0.41..0.61.
    expect(next.start).toBeCloseTo(0.41, 6);
    expect(next.end).toBeCloseTo(0.61, 6);
  });

  it('shifts a near-left-edge landing right to preserve the runway (span kept)', () => {
    // Raw window 0.10..0.20 (span 0.1); start 0.1 < 0.25 runway.
    const next = reanchorViewport({ startTs: 100, endTs: 200 }, dataStart, dataEnd, 1000);
    expect(next.start).toBeCloseTo(0.25, 6);
    expect(next.end).toBeCloseTo(0.35, 6);
  });

  it('caps the runway shift at the right edge when the feed is too short', () => {
    // Raw window 0.10..0.95 (span 0.85); shifting to start 0.25 would push
    // end to 1.10, so clamp end to 1 and start to 1 - span.
    const next = reanchorViewport({ startTs: 100, endTs: 950 }, dataStart, dataEnd, 1000);
    expect(next.end).toBeCloseTo(1, 6);
    expect(next.start).toBeCloseTo(0.15, 6);
  });

  it('skips the min-points expansion when the feed has <= 1 sample', () => {
    const next = reanchorViewport({ startTs: 500, endTs: 510 }, dataStart, dataEnd, 1);
    // No expansion; start 0.5 is right of the runway so no shift either.
    expect(next.start).toBeCloseTo(0.5, 6);
    expect(next.end).toBeCloseTo(0.51, 6);
  });

  it('clamps a window that overhangs the left edge before applying corrections', () => {
    // startTs -100 -> rawStart -0.1 clamps to 0; endTs 300 -> 0.3. span 0.3,
    // wide enough on a dense feed, but start 0 < runway -> shift to 0.25.
    const next = reanchorViewport({ startTs: -100, endTs: 300 }, dataStart, dataEnd, 1000);
    expect(next.start).toBeCloseTo(0.25, 6);
    expect(next.end).toBeCloseTo(0.55, 6);
  });

  it('is a pure translation for a window that passes windowFitsFinerFeed', () => {
    // Fine-swap: the trigger already guaranteed the runway, so nothing may move.
    const window = { startTs: 300, endTs: 500 };
    expect(windowFitsFinerFeed(window, dataStart, dataEnd)).toBe(true);
    const next = reanchorViewport(window, dataStart, dataEnd, 1000);
    expect(next.start).toBeCloseTo(0.3, 6);
    expect(next.end).toBeCloseTo(0.5, 6);
  });
});

describe('windowFitsFinerFeed', () => {
  const finerStart = 0;
  const finerEnd = 1000;

  it('accepts a window inside coverage that starts past the 0.25 runway', () => {
    expect(windowFitsFinerFeed({ startTs: 250, endTs: 1000 }, finerStart, finerEnd)).toBe(true);
    expect(windowFitsFinerFeed({ startTs: 600, endTs: 900 }, finerStart, finerEnd)).toBe(true);
  });

  it('rejects a window that overhangs the finer feed on the right', () => {
    expect(windowFitsFinerFeed({ startTs: 600, endTs: 1001 }, finerStart, finerEnd)).toBe(false);
  });

  it('rejects a window that starts inside the runway (or before coverage)', () => {
    expect(windowFitsFinerFeed({ startTs: 249, endTs: 900 }, finerStart, finerEnd)).toBe(false);
    expect(windowFitsFinerFeed({ startTs: -100, endTs: 900 }, finerStart, finerEnd)).toBe(false);
  });

  it('is false on a degenerate finer feed', () => {
    expect(windowFitsFinerFeed({ startTs: 500, endTs: 500 }, 500, 500)).toBe(false);
    expect(windowFitsFinerFeed({ startTs: 500, endTs: 600 }, 1000, 0)).toBe(false);
  });
});

describe('clampViewport (pinch, anchored to [0,1])', () => {
  it('leaves an in-bounds viewport untouched', () => {
    expect(clampViewport(0.2, 0.5)).toEqual({ start: 0.2, end: 0.7 });
  });

  it('shifts a left overflow to start at 0, preserving span', () => {
    expect(clampViewport(-0.1, 0.5)).toEqual({ start: 0, end: 0.5 });
  });

  it('shifts a right overflow to end at 1, preserving span', () => {
    const next = clampViewport(0.8, 0.5);
    expect(next.start).toBeCloseTo(0.5, 6);
    expect(next.end).toBeCloseTo(1, 6);
  });

  it('collapses a span wider than the dataset to the full [0,1]', () => {
    expect(clampViewport(-0.2, 1.5)).toEqual({ start: 0, end: 1 });
  });
});

describe('clampViewportExtended (pan / X-scale, allows overscroll)', () => {
  const minSpan = 0.05;

  it('allows overscroll into the blank margin up to VIEWPORT_EXTENSION', () => {
    expect(clampViewportExtended(0.2, 0.5, minSpan)).toEqual({ start: 0.2, end: 0.7 });
    // Overscroll left is bounded at -0.5.
    expect(clampViewportExtended(-0.8, 0.5, minSpan)).toEqual({ start: -0.5, end: 0 });
  });

  it('raises a sub-floor span up to minSpan', () => {
    const next = clampViewportExtended(0.3, 0.01, 0.1);
    expect(next.end - next.start).toBeCloseTo(0.1, 6);
    expect(next.start).toBeCloseTo(0.3, 6);
  });

  it('caps span at 1 + 2*VIEWPORT_EXTENSION and collapses to the full extended range', () => {
    // span 3 -> capped at 2; maxStart (-0.5) === minStart -> start -0.5.
    const next = clampViewportExtended(0, 3, minSpan);
    expect(next.start).toBeCloseTo(-0.5, 6);
    expect(next.end).toBeCloseTo(1.5, 6);
  });

  it('bounds a right overscroll by the extension window', () => {
    // start 1.4 with span 0.5 -> maxStart = 1 + 0.5 - 0.5 = 1.0.
    const next = clampViewportExtended(1.4, 0.5, minSpan);
    expect(next.start).toBeCloseTo(1, 6);
    expect(next.end).toBeCloseTo(1.5, 6);
  });
});

describe('sliceViewport', () => {
  it('covers the full series with zero overshoot at the full viewport', () => {
    expect(sliceViewport(FULL_VIEWPORT, 144)).toEqual({ i0: 0, i1: 143, left: 0, right: 0 });
  });

  it('widens to whole samples and reports the overshoot as negative fractions', () => {
    // n=144: start*(n-1)=10.725 -> i0=10, end*(n-1)=15.015 -> i1=16.
    const slice = sliceViewport({ start: 0.075, end: 0.105 }, 144);
    expect(slice).not.toBeNull();
    expect(slice!.i0).toBe(10);
    expect(slice!.i1).toBe(16);
    expect(slice!.left).toBeCloseTo((10 / 143 - 0.075) / 0.03, 6);
    expect(slice!.right).toBeCloseTo((0.105 - 16 / 143) / 0.03, 6);
    expect(slice!.left).toBeLessThan(0);
    expect(slice!.right).toBeLessThan(0);
  });

  it('matches viewportBlankFractions when the viewport extends past the data', () => {
    const vp = { start: -0.2, end: 1.2 };
    const slice = sliceViewport(vp, 50);
    const blank = viewportBlankFractions(vp);
    expect(slice!.i0).toBe(0);
    expect(slice!.i1).toBe(49);
    expect(slice!.left).toBeCloseTo(blank.left, 6);
    expect(slice!.right).toBeCloseTo(blank.right, 6);
  });

  it('is null when there is nothing to slice', () => {
    expect(sliceViewport(FULL_VIEWPORT, 1)).toBeNull();
    expect(sliceViewport({ start: 0.5, end: 0.5 }, 10)).toBeNull();
    // Fully panned past the data on the right.
    expect(sliceViewport({ start: 1.2, end: 1.6 }, 10)).toBeNull();
  });
});

describe('pathPointIndices', () => {
  it('returns every index when points are at least 1 dp apart', () => {
    const points = [{ y: 5 }, { y: 9 }, { y: 7 }, { y: 1 }, { y: 6 }];
    expect(pathPointIndices(points, 0, 1)).toEqual([0, 1, 2, 3, 4]);
  });

  it('keeps first, lowest, highest and last of a shared column and drops the rest', () => {
    const points = [{ y: 5 }, { y: 9 }, { y: 7 }, { y: 1 }, { y: 6 }, { y: 3 }];
    expect(pathPointIndices(points, 0, 0.1)).toEqual([0, 1, 3, 5]);
  });
});
