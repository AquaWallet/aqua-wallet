import { EventEmitter } from 'events';
import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockGetAvailableCurrencies = jest.fn();
const mockConnectivity = new EventEmitter();

jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { getAvailableCurrencies: mockGetAvailableCurrencies },
}));

// The real ConnectivityService wraps NetInfo, a native module.
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: mockConnectivity,
}));

// The real transform resolves display names through i18n; only the load lifecycle is under test.
jest.mock('../../src/services/price/utils', () => ({
  transformBstrCurrenciesToDisplayInfo: (data: { all: string[] }) =>
    data.all.map(code => ({ code })),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useAvailableCurrencies } = require('../../src/services/price/hooks/useAvailableCurrencies');

const CURRENCIES = { all: ['USD', 'EUR'], per_exchange: { BITSTAMP: ['USD', 'EUR'] } };
const offline = () => Promise.reject(new Error('Network request failed'));

async function renderFailedLoad() {
  mockGetAvailableCurrencies.mockImplementationOnce(offline);
  const hook = await renderHook(() => useAvailableCurrencies());
  await waitFor(() => expect(hook.result.current.loadFailed).toBe(true));
  return hook;
}

describe('useAvailableCurrencies', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnectivity.removeAllListeners();
    mockGetAvailableCurrencies.mockResolvedValue(CURRENCIES);
  });

  it('reports a failed load instead of an empty list', async () => {
    const { result } = await renderFailedLoad();

    expect(result.current.isLoading).toBe(false);
    expect(result.current.currencies).toEqual([]);
  });

  it('loads the list on retry', async () => {
    const { result } = await renderFailedLoad();

    await act(() => result.current.retry());

    await waitFor(() => expect(result.current.currencies).toHaveLength(2));
    expect(result.current.loadFailed).toBe(false);
    expect(mockGetAvailableCurrencies).toHaveBeenCalledTimes(2);
  });

  it('retries on its own when the network changes', async () => {
    const { result } = await renderFailedLoad();

    await act(() => {
      mockConnectivity.emit('networkStateChanged', { hasNetworkInterface: false });
    });
    expect(mockGetAvailableCurrencies).toHaveBeenCalledTimes(1);

    await act(() => {
      mockConnectivity.emit('networkStateChanged', { hasNetworkInterface: true });
    });

    await waitFor(() => expect(result.current.currencies).toHaveLength(2));
    expect(result.current.loadFailed).toBe(false);
  });

  it('keeps retrying on later network changes while loads still fail', async () => {
    const { result } = await renderFailedLoad();

    mockGetAvailableCurrencies.mockImplementationOnce(offline);
    await act(() => {
      mockConnectivity.emit('networkStateChanged', { hasNetworkInterface: true });
    });
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(mockGetAvailableCurrencies).toHaveBeenCalledTimes(2);

    await act(() => {
      mockConnectivity.emit('networkStateChanged', { hasNetworkInterface: true });
    });

    await waitFor(() => expect(result.current.currencies).toHaveLength(2));
    expect(mockGetAvailableCurrencies).toHaveBeenCalledTimes(3);
  });

  it('stops listening for reconnects once the list has loaded', async () => {
    const { result } = await renderHook(() => useAvailableCurrencies());
    await waitFor(() => expect(result.current.currencies).toHaveLength(2));

    expect(mockConnectivity.listenerCount('networkStateChanged')).toBe(0);
  });
});
