import { act, renderHook } from '@testing-library/react-native';
import { useSwapPriceSubscription } from '../../src/screens/home/useSwapPriceSubscription';
import { Asset, AssetId } from '../../src/services/wallet/types';

const mockSubscribe = jest.fn(() => Promise.resolve());
const mockSideSwap = {
  price: null,
  serverStatus: null,
  isConnected: true,
  error: null,
  priceLimit: null,
  priceError: null,
  acquire: () => Promise.resolve(),
  release: () => {},
  retry: () => {},
  subscribeToPriceStream: mockSubscribe,
  unsubscribe: () => {},
  getSwapLimits: () => null,
};

// The services barrel reaches native modules. Instant swaps are off on main; the stream only
// runs with the flag on, so the suite turns it on.
jest.mock('../../src/services', () => ({
  ...jest.requireActual('../../src/services/swap/types'),
  ...jest.requireActual('../../src/services/swap/receiveAmount'),
  USE_INSTANT_ATOMIC_SWAPS: true,
  useSideSwapPrice: () => mockSideSwap,
}));

const LBTC = Asset.fromId(AssetId.LBTC);
const USDT = Asset.fromId(AssetId.USDT_LIQUID);
const noop = () => {};

beforeEach(() => {
  jest.useFakeTimers();
  mockSubscribe.mockClear();
});
afterEach(() => jest.useRealTimers());

it('does not resubscribe the previous pair when the pair changes inside the debounce', async () => {
  const { rerender } = await renderHook(
    (props: { deliverAsset: Asset; receiveAsset: Asset; deliverAmount: number }) =>
      useSwapPriceSubscription({
        ...props,
        setReceiveAmount: noop,
        pegBtcFeeRate: 0,
        onConnected: noop,
      }),
    { initialProps: { deliverAsset: LBTC, receiveAsset: USDT, deliverAmount: 1000 } },
  );
  await act(() => jest.advanceTimersByTime(300));
  expect(mockSubscribe).toHaveBeenCalledTimes(1);

  await rerender({ deliverAsset: LBTC, receiveAsset: USDT, deliverAmount: 2000 });
  await act(() => jest.advanceTimersByTime(100));
  // A pair switch clears the amount, so the re-run stops at the amount guard.
  await rerender({ deliverAsset: USDT, receiveAsset: LBTC, deliverAmount: 0 });
  await act(() => jest.advanceTimersByTime(300));

  expect(mockSubscribe).toHaveBeenCalledTimes(1);
});
