import { useState, useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import type { NetworkService } from '../network/NetworkService';
import { connectivityService, type ConnectivityService } from './ConnectivityService';
import { HealthStatus } from './types';

export const UNHEALTHY_GRACE_MS = 5_000;

/**
 * Unhealthy only once some network has been proven down for `UNHEALTHY_GRACE_MS` straight; a session
 * that has not reported yet, or recovers within the grace period, never shows as offline.
 */
export function useConnectionHealth(
  liquid: NetworkService | null,
  bitcoin: NetworkService | null,
): HealthStatus {
  const liquidDown = useIsDownPastGrace(liquid);
  const bitcoinDown = useIsDownPastGrace(bitcoin);
  const deviceDown = useIsDownPastGrace(Platform.OS === 'ios' ? connectivityService : null);

  return liquidDown || bitcoinDown || deviceDown ? HealthStatus.UNHEALTHY : HealthStatus.HEALTHY;
}

function useIsDownPastGrace(source: NetworkService | ConnectivityService | null): boolean {
  const [isDown, setIsDown] = useState(false);

  useEffect(() => {
    if (!source) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    // The OS cuts a backgrounded app's sockets, so the grace period restarts on return. `0` keeps an
    // outage that began before mount counting from the disconnect itself.
    let foregroundSince: number | null = AppState.currentState === 'background' ? null : 0;

    const apply = (disconnectedSince: number | null) => {
      clearTimeout(timer);
      if (disconnectedSince === null) {
        setIsDown(false);
        return;
      }
      if (foregroundSince === null) {
        return;
      }
      const graceStart = Math.max(disconnectedSince, foregroundSince);
      timer = setTimeout(
        () => setIsDown(true),
        Math.max(0, graceStart + UNHEALTHY_GRACE_MS - Date.now()),
      );
    };

    const appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        foregroundSince = null;
        clearTimeout(timer);
      } else if (foregroundSince === null) {
        foregroundSince = Date.now();
        apply(source.getDisconnectedSince());
      }
    });

    apply(source.getDisconnectedSince());
    source.on('disconnectedSinceChanged', apply);

    return () => {
      appStateSubscription.remove();
      source.off('disconnectedSinceChanged', apply);
      clearTimeout(timer);
    };
  }, [source]);

  return isDown;
}
