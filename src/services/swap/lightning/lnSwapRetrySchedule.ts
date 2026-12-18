/**
 * How a pending Lightning swap is retried.
 *
 * Each poller runs a series of fetches whose delay doubles from 15 seconds to an hour. The
 * series lives in memory: a cold start begins a new one for every pending order, and the
 * provider starts it over when the order's status moves. The end of automatic retries follows
 * the order's `createdAt`, which no restart can rewind. Past the window no timer retries the
 * swap; it is left to the manual retry on the Swap Orders screen. Its keys and preimage stay,
 * so the funds remain claimable.
 */
import { MS_PER_DAY, MS_PER_HOUR } from '../../utils/date';
import { exponentialDelayMs } from '../transport/backoff';

/** After this age no timer retries the swap; a resume still fetches its status once. */
export const LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS = 28 * MS_PER_DAY;

/** First delay of a series. Also the poller's timer tick, so a due fetch is never later than this. */
export const LN_SWAP_POLL_BASE_MS = 15_000;

/** Longest delay of a series. */
export const LN_SWAP_POLL_MAX_MS = MS_PER_HOUR;

/** Whether automatic retries have ended for an order of this age. */
export function lnSwapRetriesEnded(ageMs: number): boolean {
  return ageMs >= LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS;
}

/**
 * Delay before the next fetch of an order of this age, `attempt` fetches into its series, or
 * undefined once automatic retries have ended.
 */
export function lnSwapPollDelay(ageMs: number, attempt: number): number | undefined {
  if (lnSwapRetriesEnded(ageMs)) return undefined;
  return exponentialDelayMs(LN_SWAP_POLL_BASE_MS, LN_SWAP_POLL_MAX_MS, attempt);
}
