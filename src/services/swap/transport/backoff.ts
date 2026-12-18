/** Delay of retry number `attempt` (from 0): `baseMs` doubled per attempt, never above `maxMs`. */
export function exponentialDelayMs(baseMs: number, maxMs: number, attempt: number): number {
  return Math.min(baseMs * 2 ** attempt, maxMs);
}
