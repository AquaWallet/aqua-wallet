import { useMemo, useRef } from 'react';
import { useTranslation } from '../../services';
import { epochDayIndex } from '../../services/utils/date';
import { generateXTicksWithStep, type XTick, type XTickStepKind } from './PriceChartLabels';
import { viewportToAbsoluteWindow, type Viewport } from './chartMath';

// Coarser tick steps draw no background bands.
const X_BAND_PERIOD: Partial<Record<XTickStepKind, 'day' | 'week'>> = {
  hour: 'day',
  day: 'week',
};

const MAX_BANDS = 64;
const EMPTY_BANDS: ChartBand[] = [];
const EMPTY_FRACTIONS: number[] = [];

/** Fractions of the visible span. */
export interface ChartBand {
  x0: number;
  x1: number;
}

export interface UseChartXAxisParams {
  /** May extend past [0,1]; the window then extrapolates into the blank pan zones. */
  viewport: Viewport;
  startTimestamp: number;
  endTimestamp: number;
}

export function useChartXAxis({ viewport, startTimestamp, endTimestamp }: UseChartXAxisParams) {
  const { i18n } = useTranslation();
  const { startTs: visibleStartTs, endTs: visibleEndTs } = useMemo(
    () => viewportToAbsoluteWindow(viewport, startTimestamp, endTimestamp),
    [viewport, startTimestamp, endTimestamp],
  );
  const visibleSpanMs = visibleEndTs - visibleStartTs;

  // Ticks are calendar-anchored at a span-derived stride, so during a pan an unchanged
  // (count, firstTs, lastTs) means an unchanged set: reuse the previous array identity.
  const cacheRef = useRef<{ ticks: XTick[]; stepKind: XTickStepKind | null; language: string }>({
    ticks: [],
    stepKind: null,
    language: i18n.language,
  });
  const { ticks, stepKind } = useMemo(() => {
    const next = generateXTicksWithStep(visibleStartTs, visibleEndTs);
    const prev = cacheRef.current;
    if (
      prev.language === i18n.language &&
      prev.ticks.length === next.ticks.length &&
      (next.ticks.length === 0 ||
        (prev.ticks[0].ts === next.ticks[0].ts &&
          prev.ticks[prev.ticks.length - 1].ts === next.ticks[next.ticks.length - 1].ts))
    ) {
      return prev;
    }
    cacheRef.current = { ...next, language: i18n.language };
    return cacheRef.current;
  }, [visibleStartTs, visibleEndTs, i18n.language]);

  const tickFractions = useMemo(() => {
    if (visibleSpanMs <= 0) return [] as number[];
    return ticks.map(t => (t.ts - visibleStartTs) / visibleSpanMs);
  }, [ticks, visibleStartTs, visibleSpanMs]);

  const gridFractions = useMemo(
    () => tickFractions.filter(f => f > 0.001 && f < 0.999),
    [tickFractions],
  );

  // Band parity keys to absolute calendar indices so bands never flip while panning.
  // Weeks start Monday (fixed ISO 8601); a locale-derived start would shift parity per device.
  // Every period boundary also becomes a separator, shaded or not.
  const { bands, separatorFractions } = useMemo(() => {
    const period = stepKind ? X_BAND_PERIOD[stepKind] : undefined;
    if (!period || visibleSpanMs <= 0) {
      return { bands: EMPTY_BANDS, separatorFractions: EMPTY_FRACTIONS };
    }
    const out: ChartBand[] = [];
    const separators: number[] = [];
    const d = new Date(visibleStartTs);
    d.setHours(0, 0, 0, 0);
    if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    for (let i = 0; i < MAX_BANDS && d.getTime() < visibleEndTs; i++) {
      const bandStartTs = d.getTime();
      const x0 = Math.max(0, (bandStartTs - visibleStartTs) / visibleSpanMs);
      if (x0 > 0) separators.push(x0);
      const dayIdx = epochDayIndex(d);
      const shaded = period === 'day' ? dayIdx % 2 === 0 : Math.floor((dayIdx - 4) / 7) % 2 === 0; // epoch day 4 = Mon 1970-01-05
      d.setDate(d.getDate() + (period === 'day' ? 1 : 7));
      if (!shaded) continue;
      const x1 = Math.min(1, (d.getTime() - visibleStartTs) / visibleSpanMs);
      if (x1 > x0) out.push({ x0, x1 });
    }
    return { bands: out, separatorFractions: separators };
  }, [stepKind, visibleStartTs, visibleEndTs, visibleSpanMs]);

  return {
    visibleStartTs,
    visibleEndTs,
    visibleSpanMs,
    ticks,
    tickFractions,
    gridFractions,
    bands,
    separatorFractions,
  };
}
