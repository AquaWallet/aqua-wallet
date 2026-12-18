import {
  isChangellyFinalStatus,
  mapChangellyStatus,
  type ChangellyOrderStatusValue,
} from '../../src/services/swap/changelly/ChangellyTypes';
import { SwapOrderStatus } from '../../src/services/swap/types';

describe('Changelly order status', () => {
  it.each<[ChangellyOrderStatusValue, SwapOrderStatus, boolean]>([
    ['waiting', SwapOrderStatus.WAITING, false],
    ['hold', SwapOrderStatus.PROCESSING, false],
    ['expired', SwapOrderStatus.EXPIRED, true],
    ['overdue', SwapOrderStatus.EXPIRED, true],
  ])('%s maps to %s, final: %s', (status, expected, final) => {
    expect(mapChangellyStatus(status)).toBe(expected);
    expect(isChangellyFinalStatus(status)).toBe(final);
  });
});
