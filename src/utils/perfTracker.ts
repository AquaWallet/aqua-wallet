import { logger } from './logger';

const LOG_TAG = 'Perf';

const marks = new Map<string, number>();
const oncePairs = new Set<string>();

const now = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

export const perfTracker = {
  mark(label: string): void {
    if (!__DEV__) return;
    marks.set(label, now());
    // Clear any "once" guards for this label so a fresh mark re-enables them
    for (const pair of oncePairs) {
      if (pair.startsWith(`${label}|`)) oncePairs.delete(pair);
    }
  },

  measure(label: string, checkpoint: string): void {
    if (!__DEV__) return;
    const start = marks.get(label);
    if (start == null) return;
    const elapsed = Math.round(now() - start);
    logger.log(LOG_TAG, `${label} checkpoint=${checkpoint} elapsed=${elapsed}ms`);
  },

  measureOnce(label: string, checkpoint: string): void {
    if (!__DEV__) return;
    const key = `${label}|${checkpoint}`;
    if (oncePairs.has(key)) return;
    oncePairs.add(key);
    this.measure(label, checkpoint);
  },

  reset(label: string): void {
    if (!__DEV__) return;
    marks.delete(label);
    for (const pair of oncePairs) {
      if (pair.startsWith(`${label}|`)) oncePairs.delete(pair);
    }
  },
};
