/**
 * `canSwitch` controls the provider chevron.
 * Receive renders `error` and `unavailable` with the same unavailable state.
 */

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useCrossChainProviderSelection } from '../../src/services/swap/hooks/useCrossChainProviderSelection';
import type { UseSwapResult } from '../../src/services/swap/hooks/useSwap';
import {
  combinedProviderRange,
  type CrossChainProviderOption,
} from '../../src/services/swap/crossChainProviderSelection';
import { ServiceType } from '../../src/services/swap/types';
import { AssetId } from '../../src/services/wallet/types';
import { NetworkUnavailableError } from '../../src/services/errors/NetworkUnavailableError';

const mockGetAvailableProviders = jest.fn();
const mockGetProviderLimits = jest.fn<
  Promise<unknown>,
  Parameters<UseSwapResult['getCrossChainProviderLimits']>
>();

jest.mock('../../src/services/swap/hooks/useSwap', () => ({
  useSwap: () => ({
    getAvailableCrossChainProviders: mockGetAvailableProviders,
    getCrossChainProviderLimits: mockGetProviderLimits,
  }),
}));

const mockIsConnected = jest.fn(() => false);
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: {
    getIsConnected: () => mockIsConnected(),
    isKnownOffline: () => !mockIsConnected(),
  },
}));

const CHANGELLY = { serviceType: ServiceType.CHANGELLY, name: 'Changelly', description: '' };
const SIDESHIFT = { serviceType: ServiceType.SIDESHIFT, name: 'SideShift', description: '' };

// Changelly $50–$10,000, SideShift $10–$5,000 (USDt has 8 decimals).
const USDT = 100_000_000;
const CHANGELLY_LIMITS = { minAmount: 50 * USDT, maxAmount: 10_000 * USDT, feePercent: 0.4 };
const SIDESHIFT_LIMITS = { minAmount: 10 * USDT, maxAmount: 5_000 * USDT, feePercent: 1 };

const bothProvidersOffered = () => {
  mockGetAvailableProviders.mockResolvedValue([SIDESHIFT, CHANGELLY]);
  mockGetProviderLimits.mockImplementation(async (serviceType: ServiceType) =>
    serviceType === ServiceType.CHANGELLY ? CHANGELLY_LIMITS : SIDESHIFT_LIMITS,
  );
};

const renderSelection = async (amount?: number) =>
  await renderHook(
    (current: { amount?: number }) =>
      useCrossChainProviderSelection({
        direction: 'receive',
        altAssetId: AssetId.USDT_ETH,
        amount: current.amount,
      }),
    { initialProps: { amount } },
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockGetProviderLimits.mockResolvedValue(CHANGELLY_LIMITS);
  // clearAllMocks leaves mockReturnValue in place, so state it per test.
  mockIsConnected.mockReturnValue(false);
});

describe('useCrossChainProviderSelection', () => {
  it('opens on Changelly with the picker enabled when both providers are available', async () => {
    bothProvidersOffered();

    const { result } = await renderSelection();

    await waitFor(() => expect(result.current.selectedServiceType).toBe(ServiceType.CHANGELLY));
    expect(result.current.canSwitch).toBe(true);
    expect(result.current.status).toBe('ready');
  });

  it('falls to SideShift for an amount below the Changelly minimum', async () => {
    bothProvidersOffered();

    const { result, rerender } = await renderSelection(30 * USDT);

    await waitFor(() =>
      expect(result.current.options.map(o => o.serviceType)).toEqual([ServiceType.SIDESHIFT]),
    );
    expect(result.current.selectedServiceType).toBe(ServiceType.SIDESHIFT);
    expect(result.current.canSwitch).toBe(false);
    expect(result.current.status).toBe('ready');

    expect(result.current.range).toEqual({ minAmount: 10 * USDT, maxAmount: 10_000 * USDT });

    // Back within Changelly's range, it takes over again.
    await rerender({ amount: 70 * USDT });
    expect(result.current.selectedServiceType).toBe(ServiceType.CHANGELLY);

    // A manual pick lasts only as long as the amount it was made for.
    await act(async () => result.current.selectProvider(ServiceType.SIDESHIFT));
    expect(result.current.selectedServiceType).toBe(ServiceType.SIDESHIFT);

    await rerender({ amount: 80 * USDT });
    expect(result.current.selectedServiceType).toBe(ServiceType.CHANGELLY);
  });

  it('reports unavailable when nothing is offered, or when no provider takes the amount', async () => {
    mockGetAvailableProviders.mockResolvedValue([]);

    const { result } = await renderSelection();

    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(result.current.selectedServiceType).toBeUndefined();

    bothProvidersOffered();
    const tooSmall = await renderSelection(5 * USDT);

    await waitFor(() => expect(tooSmall.result.current.status).toBe('unavailable'));
    expect(tooSmall.result.current.selectedServiceType).toBeUndefined();
  });

  it('reports loading, not "unavailable", until availability resolves', async () => {
    mockGetAvailableProviders.mockReturnValue(new Promise(() => {}));

    const { result } = await renderSelection();

    expect(result.current.status).toBe('loading');
  });

  // Unusable bounds arrive the same way as a network failure: the limits promise rejects.
  it('drops a provider whose limits fail to load, and reports failure when none survive', async () => {
    mockGetAvailableProviders.mockResolvedValue([CHANGELLY, SIDESHIFT]);
    mockGetProviderLimits.mockImplementation(async (serviceType: ServiceType) => {
      if (serviceType === ServiceType.SIDESHIFT) throw new Error('pair unavailable');
      return CHANGELLY_LIMITS;
    });

    const { result } = await renderSelection();

    await waitFor(() =>
      expect(result.current.options.map(o => o.serviceType)).toEqual([ServiceType.CHANGELLY]),
    );

    mockGetProviderLimits.mockRejectedValue(new Error('pair unavailable'));
    const allFail = await renderSelection();

    await waitFor(() => expect(allFail.result.current.status).toBe('error'));
  });

  it('reports "offline" only when every provider was unreachable and the device agrees', async () => {
    mockGetAvailableProviders.mockResolvedValue([CHANGELLY, SIDESHIFT]);
    mockGetProviderLimits.mockRejectedValue(new NetworkUnavailableError('no route to host'));

    mockIsConnected.mockReturnValue(false);
    const allUnreachable = await renderSelection();
    await waitFor(() => expect(allUnreachable.result.current.status).toBe('offline'));

    // Same errors, working connection: a dead provider host is not the user's network.
    mockIsConnected.mockReturnValue(true);
    const hostDown = await renderSelection();
    await waitFor(() => expect(hostDown.result.current.status).toBe('error'));

    // One provider merely answering badly is the service's fault either way.
    mockIsConnected.mockReturnValue(false);
    mockGetProviderLimits.mockImplementation(async (serviceType: ServiceType) => {
      throw serviceType === ServiceType.SIDESHIFT
        ? new NetworkUnavailableError('no route to host')
        : new Error('pair unavailable');
    });

    const mixed = await renderSelection();
    await waitFor(() => expect(mixed.result.current.status).toBe('error'));
  });

  it('queries limits in the route direction and rate mode, and skips non-cross-chain routes', async () => {
    mockGetAvailableProviders.mockResolvedValue([CHANGELLY]);

    await renderSelection();

    await waitFor(() => expect(mockGetProviderLimits).toHaveBeenCalled());
    const [, sendAsset, receiveAsset, mode] = mockGetProviderLimits.mock.calls[0];
    expect(sendAsset.id).toBe(AssetId.USDT_ETH);
    expect(receiveAsset.id).toBe(AssetId.USDT_LIQUID);
    // A receive order floats, so its fee percent must come from a floating quote.
    expect(mode).toBe('variable');

    jest.clearAllMocks();
    const offRoute = await renderHook(() =>
      useCrossChainProviderSelection({ direction: 'receive' }),
    );

    // A non alt-USDt asset is not a cross-chain route either: the hook decides, not the screen.
    const onChainAsset = await renderHook(() =>
      useCrossChainProviderSelection({ direction: 'receive', altAssetId: AssetId.LBTC }),
    );

    expect(mockGetAvailableProviders).not.toHaveBeenCalled();
    expect(offRoute.result.current.status).toBe('ready');
    expect(onChainAsset.result.current.status).toBe('ready');
  });
});

// This range reaches Set Amount as the RECEIVE_AMOUNT min/max params, so every amount
// inside it must have a provider.
describe('combinedProviderRange', () => {
  const option = (
    serviceType: ServiceType,
    min: number,
    max: number,
  ): CrossChainProviderOption => ({
    serviceType,
    name: serviceType,
    minAmount: min * USDT,
    maxAmount: max * USDT,
    feePercent: 0.4,
  });

  // Merging is covered through the hook; only the gap fallback is unique to this level.
  it('falls back to the preferred provider for disjoint ranges, whatever order they arrive in', () => {
    const disjoint = [
      option(ServiceType.CHANGELLY, 50, 100),
      option(ServiceType.SIDESHIFT, 200, 300),
    ];
    const changellyOnly = { minAmount: 50 * USDT, maxAmount: 100 * USDT };

    expect(combinedProviderRange(disjoint)).toEqual(changellyOnly);
    expect(combinedProviderRange([...disjoint].reverse())).toEqual(changellyOnly);
  });
});
