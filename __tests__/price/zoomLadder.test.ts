import { ZOOM_LADDER, nextCoarserTimeframe, nextFinerTimeframe } from '../../src/services/price/utils';
import { PriceTimeframe } from '../../src/services/price/types';

describe('ZOOM_LADDER', () => {
  it('is ordered finest → coarsest and excludes the YTD pill', () => {
    expect(ZOOM_LADDER).toEqual([
      PriceTimeframe.DAY,
      PriceTimeframe.WEEK,
      PriceTimeframe.MONTH,
      PriceTimeframe.YEAR,
      PriceTimeframe.ALL,
    ]);
    expect(ZOOM_LADDER).not.toContain(PriceTimeframe.YTD);
  });
});

describe('nextCoarserTimeframe', () => {
  it('walks one rung down the ladder', () => {
    expect(nextCoarserTimeframe(PriceTimeframe.DAY)).toBe(PriceTimeframe.WEEK);
    expect(nextCoarserTimeframe(PriceTimeframe.WEEK)).toBe(PriceTimeframe.MONTH);
    expect(nextCoarserTimeframe(PriceTimeframe.MONTH)).toBe(PriceTimeframe.YEAR);
    expect(nextCoarserTimeframe(PriceTimeframe.YEAR)).toBe(PriceTimeframe.ALL);
  });

  it('returns null at the coarsest feed (genuine end of history)', () => {
    expect(nextCoarserTimeframe(PriceTimeframe.ALL)).toBeNull();
  });

  it('maps YTD to its YEAR position so scrolling past its start lands on ALL', () => {
    expect(nextCoarserTimeframe(PriceTimeframe.YTD)).toBe(PriceTimeframe.ALL);
  });

  it('chains rung-by-rung from DAY to ALL then stops', () => {
    const chain: PriceTimeframe[] = [];
    let tf: PriceTimeframe | null = PriceTimeframe.DAY;
    while (tf) {
      chain.push(tf);
      tf = nextCoarserTimeframe(tf);
    }
    expect(chain).toEqual([
      PriceTimeframe.DAY,
      PriceTimeframe.WEEK,
      PriceTimeframe.MONTH,
      PriceTimeframe.YEAR,
      PriceTimeframe.ALL,
    ]);
  });
});

describe('nextFinerTimeframe', () => {
  it('walks one rung up the ladder', () => {
    expect(nextFinerTimeframe(PriceTimeframe.ALL)).toBe(PriceTimeframe.YEAR);
    expect(nextFinerTimeframe(PriceTimeframe.YEAR)).toBe(PriceTimeframe.MONTH);
    expect(nextFinerTimeframe(PriceTimeframe.MONTH)).toBe(PriceTimeframe.WEEK);
    expect(nextFinerTimeframe(PriceTimeframe.WEEK)).toBe(PriceTimeframe.DAY);
  });

  it('returns null at the finest feed', () => {
    expect(nextFinerTimeframe(PriceTimeframe.DAY)).toBeNull();
  });

  it('maps YTD to its YEAR position so zooming in lands on MONTH', () => {
    expect(nextFinerTimeframe(PriceTimeframe.YTD)).toBe(PriceTimeframe.MONTH);
  });

  it('is the inverse of nextCoarserTimeframe on every rung below ALL', () => {
    for (const tf of ZOOM_LADDER.slice(0, -1)) {
      const coarser = nextCoarserTimeframe(tf);
      expect(coarser).not.toBeNull();
      expect(nextFinerTimeframe(coarser as PriceTimeframe)).toBe(tf);
    }
  });
});
