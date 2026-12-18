jest.mock('../../src/services/fee/FeeEstimateService', () => ({
  feeEstimateService: { getBitcoinFeeRates: jest.fn(), subscribe: jest.fn() },
}));

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { feeEstimateService } from '../../src/services/fee/FeeEstimateService';
import type { FeeRates } from '../../src/services/fee/types';
import { TransactionPriority } from '../../src/services/fee/types';
import { useBitcoinSweepFee } from '../../src/services/pokerchip/hooks/useBitcoinSweepFee';
import { chip, rates } from './chip.helper';

// The fee on screen once signing starts is the fee signed: nothing that lands later may change it.

const mocked = feeEstimateService as jest.Mocked<typeof feeEstimateService>;
const refreshed: FeeRates = {
  [TransactionPriority.ECONOMY]: 3,
  [TransactionPriority.STANDARD]: 3,
  [TransactionPriority.PRIORITY]: 6,
  minimum: 1,
};
const unsubscribe = jest.fn();
let emit: ((rates: FeeRates) => void) | undefined;

beforeEach(() => {
  jest.clearAllMocks();
  mocked.getBitcoinFeeRates.mockResolvedValue(rates);
  mocked.subscribe.mockImplementation(observer => {
    emit = observer;
    return unsubscribe;
  });
});

const renderFee = async ({ enabled = true }: { enabled?: boolean } = {}) =>
  await renderHook(
    ({ frozen }: { frozen: boolean }) =>
      useBitcoinSweepFee({ chip: chip(10_000), frozen, enabled }),
    { initialProps: { frozen: false } },
  );

it('ignores a refresh once frozen', async () => {
  const { result, rerender } = await renderFee();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const before = result.current.quote;

  await rerender({ frozen: true });
  await act(() => emit?.(refreshed));

  expect(result.current.quote).toBe(before);
  expect(unsubscribe).toHaveBeenCalled();
});

it('ignores an estimate that lands after signing started', async () => {
  // The real service seeds a new subscriber with its cached rates, so a quote exists while the
  // first fetch is still out; signing can start in that window.
  let settle: (rates: FeeRates) => void = () => undefined;
  mocked.getBitcoinFeeRates.mockReturnValueOnce(
    new Promise<FeeRates>(resolve => {
      settle = resolve;
    }),
  );
  mocked.subscribe.mockImplementationOnce(observer => {
    emit = observer;
    observer(rates);
    return unsubscribe;
  });
  const { result, rerender } = await renderFee();
  expect(result.current.selectedFee?.feeAmount).toBe(220);
  const seeded = result.current.quote;

  await rerender({ frozen: true });
  await act(async () => settle(refreshed));

  expect(result.current.quote).toBe(seeded);
  expect(result.current.selectedFee?.feeAmount).toBe(220);
});

it('fetches and watches no rates while disabled', async () => {
  const { result } = await renderFee({ enabled: false });

  expect(result.current.status).toBe('idle');
  expect(mocked.getBitcoinFeeRates).not.toHaveBeenCalled();
  expect(mocked.subscribe).not.toHaveBeenCalled();
});
