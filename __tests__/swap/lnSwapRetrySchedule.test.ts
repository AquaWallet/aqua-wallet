import {
  lnSwapPollDelay,
  lnSwapRetriesEnded,
  LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS,
} from '../../src/services/swap/lightning/lnSwapRetrySchedule';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

describe('lnSwapPollDelay', () => {
  it('doubles from 15 seconds to an hour within a series', () => {
    expect(lnSwapPollDelay(0, 0)).toBe(15_000);
    expect(lnSwapPollDelay(0, 1)).toBe(30_000);
    expect(lnSwapPollDelay(0, 2)).toBe(MINUTE_MS);
    expect(lnSwapPollDelay(0, 7)).toBe(32 * MINUTE_MS);
    expect(lnSwapPollDelay(0, 8)).toBe(HOUR_MS);
    expect(lnSwapPollDelay(0, 50)).toBe(HOUR_MS);
    // 2 ** 2000 overflows to Infinity; the cap still holds.
    expect(lnSwapPollDelay(0, 2000)).toBe(HOUR_MS);
  });

  it('does not slow with the order age inside the window', () => {
    expect(lnSwapPollDelay(DAY_MS, 0)).toBe(15_000);
    expect(lnSwapPollDelay(LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS - 1, 0)).toBe(15_000);
  });

  it('ends automatic retries after four weeks', () => {
    expect(LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS).toBe(28 * DAY_MS);
    expect(lnSwapPollDelay(LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS, 0)).toBeUndefined();
    expect(lnSwapPollDelay(365 * DAY_MS, 3)).toBeUndefined();
    expect(lnSwapRetriesEnded(LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS - 1)).toBe(false);
    expect(lnSwapRetriesEnded(LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS)).toBe(true);
  });

  it('treats an order stamped ahead of the clock as fresh', () => {
    expect(lnSwapPollDelay(-HOUR_MS, 0)).toBe(15_000);
  });
});
