import { useRef, useState } from 'react';
import { logger } from '../../utils/logger';

const LOG_TAG = 'useThrottledRefresh';

const MIN_REFRESH_INTERVAL_MS = 30_000;

export function useThrottledRefresh(refresh: () => Promise<void>) {
  const lastStartedAt = useRef(0);
  // A count, not a flag: a refresh started 30 s later can overlap one that is still running.
  const [running, setRunning] = useState(0);

  const refreshIfDue = () => {
    // A clock set back gives a negative elapsed time; treat it as expired.
    const elapsed = Date.now() - lastStartedAt.current;
    if (elapsed >= 0 && elapsed < MIN_REFRESH_INTERVAL_MS) return;
    lastStartedAt.current = Date.now();
    setRunning(count => count + 1);
    refresh()
      .catch(error => logger.error(LOG_TAG, 'Refresh failed', error))
      .finally(() => setRunning(count => count - 1));
  };

  return { isRefreshing: running > 0, refreshIfDue };
}
