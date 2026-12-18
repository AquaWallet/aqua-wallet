export const SAME_VALUE_COOLDOWN_MS = 2000;

export interface ScanGate {
  tryAcquire(value: string, now: number): boolean;
  release(now: number): void;
  reset(): void;
}

export function createScanGate(): ScanGate {
  let isHeld = false;
  let lastValue: string | null = null;
  let releasedAt: number | null = null;

  return {
    tryAcquire(value, now) {
      if (isHeld) return false;

      const isCoolingDown =
        releasedAt !== null && value === lastValue && now - releasedAt < SAME_VALUE_COOLDOWN_MS;
      if (isCoolingDown) return false;

      isHeld = true;
      lastValue = value;
      releasedAt = null;
      return true;
    },
    release(now) {
      if (!isHeld) return;
      isHeld = false;
      releasedAt = now;
    },
    reset() {
      isHeld = false;
      lastValue = null;
      releasedAt = null;
    },
  };
}
