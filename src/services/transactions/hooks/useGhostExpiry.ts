/**
 * Returns a `now` timestamp that refreshes exactly when the earliest of the
 * given expiry timestamps passes, so a mounted screen re-renders and drops
 * expired ghost rows without waiting for an external event (GDK notification,
 * remount). No-op when nothing is due to expire.
 */

import { useEffect, useState } from 'react';

export function useGhostExpiry(expiries: number[]): number {
  const [now, setNow] = useState(() => Date.now());
  const next = expiries.filter(t => t > now).sort((a, b) => a - b)[0];

  useEffect(() => {
    if (next === undefined) return;
    const id = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(id);
  }, [next]);

  return now;
}
