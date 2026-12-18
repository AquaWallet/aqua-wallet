import { NativeModules } from 'react-native';
import { logger } from '../../utils/logger';

const LOG_TAG = 'BootClock';

interface INativeClock {
  elapsedSinceBootMs(): number;
}

let failureReported = false;

function reportFailure(message: string, error?: unknown): void {
  if (failureReported) return;
  failureReported = true;
  logger.error(LOG_TAG, message, error);
}

/**
 * Milliseconds since device boot, counting through sleep, or null when the native clock is
 * unavailable. Security timers read this instead of `Date.now()`, which the user can set back or
 * forward. Survives app restarts, not reboots.
 */
export function bootClockNow(): number | null {
  const module = NativeModules.AquaClock as INativeClock | undefined;
  if (!module) {
    reportFailure('AquaClock not linked');
    return null;
  }
  try {
    const value = module.elapsedSinceBootMs();
    // 0 is the native clock's error return; uptime is never 0 while JS runs.
    if (Number.isFinite(value) && value > 0) return value;
    reportFailure(`AquaClock returned an invalid value: ${String(value)}`);
  } catch (error) {
    reportFailure('AquaClock threw', error);
  }
  return null;
}

/**
 * Time since `startedAt` for an auth window (auto-lock, biometric debounce). Anything unknown
 * counts as forever, so the window closes rather than stays open.
 */
export function windowElapsedSince(startedAt: number | null): number {
  const now = bootClockNow();
  if (startedAt === null || now === null || now < startedAt) return Infinity;
  return now - startedAt;
}
