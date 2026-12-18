import { useEffect } from 'react';
import { secureScreenService } from './secureScreenService';

/**
 * Blocks screenshots, screen recording and the recents thumbnail while the screen is mounted and
 * `enabled` holds.
 */
export function useSecureScreen(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    secureScreenService.acquire();
    return () => secureScreenService.release();
  }, [enabled]);
}
