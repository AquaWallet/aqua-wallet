import { useState, useEffect, useRef, useCallback } from 'react';

export interface UseCountdownOptions {
  onExpire?: () => void;
}

export interface UseCountdownResult {
  secondsRemaining: number | null; // null = idle (not running)
  start: (durationSeconds: number) => void;
  stop: () => void;
}

export function useCountdown(options?: UseCountdownOptions): UseCountdownResult {
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  // Incremented on every start()/stop() call to retrigger the interval effect
  const [runKey, setRunKey] = useState(0);

  // Always-current ref so the interval effect never needs onExpire in its deps
  const onExpireRef = useRef(options?.onExpire);
  onExpireRef.current = options?.onExpire;

  // Snapshot ref read by the interval effect without adding secondsRemaining to its deps
  const secondsRef = useRef(secondsRemaining);
  secondsRef.current = secondsRemaining;

  const start = useCallback((durationSeconds: number) => {
    setSecondsRemaining(durationSeconds);
    setRunKey(k => k + 1);
  }, []);

  const stop = useCallback(() => {
    setSecondsRemaining(null);
    setRunKey(k => k + 1);
  }, []);

  // Tick interval — only restarts when start() or stop() is called (via runKey), not on every tick
  useEffect(() => {
    if (secondsRef.current === null) return;
    const id = setInterval(() => {
      setSecondsRemaining(prev => {
        if (prev === null) return null;
        if (prev <= 1) return 0;
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [runKey]);

  // Expiry — fires callback and resets to idle when countdown reaches zero
  useEffect(() => {
    if (secondsRemaining !== 0) return;
    onExpireRef.current?.();
    stop();
  }, [secondsRemaining, stop]);

  return { secondsRemaining, start, stop };
}
