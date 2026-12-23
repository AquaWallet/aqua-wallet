import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { logger } from '../utils/logger';

export interface RetryableLoadOptions<T> {
  /** Value before the first load lands and whenever the load is switched off. */
  empty: T;
  /** False switches the load off: no request runs and the state goes back to idle. */
  enabled?: boolean;
  /** Data already at hand skips the first fetch; `retry()` still fetches. */
  seed?: T | null;
  logTag: string;
}

export interface RetryableLoad<T> {
  data: T;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
}

/** Runs `load` whenever `deps` change; a result from a superseded run is dropped. */
export function useRetryableLoad<T>(
  load: () => Promise<T>,
  deps: DependencyList,
  { empty, enabled = true, seed = null, logTag }: RetryableLoadOptions<T>,
): RetryableLoad<T> {
  const [data, setData] = useState<T>(seed ?? empty);
  const [isLoading, setIsLoading] = useState(enabled && seed == null);
  const [error, setError] = useState<Error | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const retry = useCallback(() => setRetryKey(key => key + 1), []);

  useEffect(() => {
    if (!enabled) {
      setData(empty);
      setIsLoading(false);
      setError(null);
      return;
    }
    // The seed can come back after `deps` moved away and returned, with other data on screen
    // by then, so it only skips the load while it is what is shown.
    if (seed != null && retryKey === 0 && data === seed) {
      // A load for other `deps` can still be running; its result is dropped, so it never clears this.
      setIsLoading(false);
      return;
    }

    let active = true;
    setIsLoading(true);
    setError(null);

    load()
      .then(loaded => {
        if (active) setData(loaded);
      })
      .catch((e: unknown) => {
        logger.error(logTag, 'Load failed', e);
        if (active) setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [...deps, enabled, retryKey]);

  return { data, isLoading, error, retry };
}
