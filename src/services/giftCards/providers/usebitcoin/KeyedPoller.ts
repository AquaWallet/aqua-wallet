import { logger } from '../../../../utils/logger';

export interface KeyedPollerOptions {
  intervalMs: number;
  /** Polling for a key gives up after this long, leaving it to whatever resumes it later. */
  maxDurationMs: number;
  logTag: string;
}

/**
 * Runs one async check per key until it reports done or the key times out. The next check is
 * scheduled only once the previous one settles, so a slow request never overlaps the next one.
 * A check that throws is logged and retried on the next tick.
 */
export class KeyedPoller {
  private readonly active = new Set<string>();

  constructor(
    private readonly options: KeyedPollerOptions,
    private readonly now: () => number = Date.now,
  ) {}

  /** No-op while `key` is already polling. `check` resolves true once there is nothing left to wait for. */
  start(key: string, check: () => Promise<boolean>, logLabel: string = key): void {
    if (this.active.has(key)) {
      return;
    }
    this.active.add(key);
    const { intervalMs, maxDurationMs, logTag } = this.options;
    const startedAt = this.now();
    const tick = async () => {
      let done = false;
      try {
        done = await check();
      } catch (error) {
        logger.error(logTag, `Poll check failed for ${logLabel}`, error);
      }
      if (done) {
        this.active.delete(key);
        return;
      }
      if (this.now() - startedAt >= maxDurationMs) {
        logger.warn(logTag, `Gave up polling ${logLabel} after ${maxDurationMs}ms`);
        this.active.delete(key);
        return;
      }
      setTimeout(tick, intervalMs);
    };
    setTimeout(tick, intervalMs);
  }

  isPolling(key: string): boolean {
    return this.active.has(key);
  }
}
