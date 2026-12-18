/**
 * SideShift availability contract: `checkAvailability()` never throws, and separates the
 * provider refusing us (`blocked`) from us failing to ask it (`unknown`), so an unreachable
 * network is not reported as a region restriction.
 */

const mockCheckPermissions = jest.fn();
const mockGetPairInfo = jest.fn();
const mockRequestQuote = jest.fn();
const mockGetOrderStatus = jest.fn();

// Called through a wrapper, not passed directly: the swapService singleton builds its provider
// while this module is still initialising, before `mockCheckPermissions` has a value.
jest.mock('../../src/services/swap/sideshift', () => ({
  ...jest.requireActual('../../src/services/swap/sideshift'),
  getSideShiftClient: () => ({
    checkPermissions: () => mockCheckPermissions(),
    getPairInfo: () => mockGetPairInfo(),
    requestQuote: () => mockRequestQuote(),
    getOrderStatus: () => mockGetOrderStatus(),
  }),
}));

// Cross-chain availability involves only the SideShift and Changelly providers. The rest of
// SwapService's construction graph reaches native modules (GDK, LWK, netinfo), so it is stubbed.
jest.mock('../../src/services/appService', () => ({
  appService: { getCurrentWallet: () => null },
}));
jest.mock('../../src/services/swap/providers/SideSwapProvider', () => ({
  SideSwapProvider: class {},
}));
jest.mock('../../src/services/swap/providers/LightningSwapProvider', () => ({
  LightningSwapProvider: class {},
}));

const mockIsConnected = jest.fn(() => true);
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: {
    getIsConnected: () => mockIsConnected(),
    isKnownOffline: () => !mockIsConnected(),
  },
}));

import { SideShiftProvider } from '../../src/services/swap/providers/SideShiftProvider';
import { swapService } from '../../src/services/swap/SwapService';
import {
  OrderType,
  ServiceFeeType,
  ServiceType,
  SwapOrderStatus,
  SwapType,
  type CrossChainQuoteMode,
} from '../../src/services/swap/types';
import { swapOrderStorage } from '../../src/services/swap/SwapOrderStorage';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { NetworkUnavailableError } from '../../src/services/errors/NetworkUnavailableError';
import { SwapProviderErrorCode } from '../../src/services/swap/errors';
import { withRealDatabase } from '../kit/helpers';

// One clock for the file. Reinstalling fake timers per test resets it, which lets the
// swapService singleton's availability cache survive into the next test.
beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  mockCheckPermissions.mockReset();
  mockIsConnected.mockReturnValue(true);
});

describe('SideShiftProvider.checkAvailability', () => {
  it('reports a refusal as blocked, not as a failure to check', async () => {
    const provider = new SideShiftProvider();
    mockCheckPermissions.mockResolvedValue({ createShift: false });

    await expect(provider.checkAvailability()).resolves.toBe('blocked');
  });

  it('caches a failure only briefly, so it cannot outlive the connection coming back', async () => {
    const provider = new SideShiftProvider();
    mockCheckPermissions.mockRejectedValue(new Error('429 rate limited'));

    await expect(provider.checkAvailability()).resolves.toBe('unknown');
    // Cached, or every caller re-hits an API that is already rate-limiting us.
    await provider.checkAvailability();
    expect(mockCheckPermissions).toHaveBeenCalledTimes(1);

    // Past the error backoff but well inside the 5-minute success TTL.
    jest.advanceTimersByTime(30 * 1000);
    mockCheckPermissions.mockResolvedValue({ createShift: true });

    await expect(provider.checkAvailability()).resolves.toBe('allowed');
    expect(mockCheckPermissions).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    const provider = new SideShiftProvider();
    let release: (value: { createShift: boolean }) => void = () => {};
    mockCheckPermissions.mockReturnValue(
      new Promise(resolve => {
        release = resolve;
      }),
    );

    const first = provider.checkAvailability();
    const second = provider.checkAvailability();
    release({ createShift: true });

    await expect(Promise.all([first, second])).resolves.toEqual(['allowed', 'allowed']);
    expect(mockCheckPermissions).toHaveBeenCalledTimes(1);
  });
});

describe('SideShiftProvider.getQuote', () => {
  // The quote id is what makes executeSwap open a fixed shift instead of a variable one.
  it.each<[CrossChainQuoteMode, boolean]>([
    ['variable', false],
    ['fixed', true],
  ])('a %s quote with an amount locks a rate: %s', async (mode, locksRate) => {
    mockGetPairInfo.mockResolvedValue({ rate: '1', min: '5', max: '5000' });
    mockRequestQuote.mockReset().mockResolvedValue({
      id: 'quote-1',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      rate: '0.99',
      depositAmount: '10',
      settleAmount: '9.9',
    });

    const quote = await new SideShiftProvider().getQuote({
      sendAsset: Asset.fromId(AssetId.USDT_ETH),
      receiveAsset: Asset.fromId(AssetId.USDT_LIQUID),
      sendAmount: 10 * 100_000_000,
      mode,
    });

    expect(mockRequestQuote).toHaveBeenCalledTimes(locksRate ? 1 : 0);
    expect(quote.providerData?.sideShiftQuoteId !== undefined).toBe(locksRate);
  });

  it('rejects a variable quote below the minimum', async () => {
    mockGetPairInfo.mockResolvedValue({ rate: '1', min: '20', max: '5000' });

    await expect(
      new SideShiftProvider().getQuote({
        sendAsset: Asset.fromId(AssetId.USDT_ETH),
        receiveAsset: Asset.fromId(AssetId.USDT_LIQUID),
        sendAmount: 10 * 100_000_000,
        mode: 'variable',
      }),
    ).rejects.toMatchObject({ code: SwapProviderErrorCode.BELOW_MINIMUM });
  });
});

describe('SideShiftProvider status polling', () => {
  withRealDatabase();

  // A variable shift stores the requested deposit; what arrives can differ.
  it.each<[OrderType, string]>([
    [OrderType.VARIABLE, String(15 * 100_000_000)],
    [OrderType.FIXED, String(10 * 100_000_000)],
  ])('a %s order stores deposit amount %s after 15 arrive', async (orderType, expected) => {
    await swapOrderStorage.save({
      orderId: 'shift-1',
      walletId: 'wA',
      fromAsset: AssetId.USDT_ETH,
      toAsset: AssetId.USDT_LIQUID,
      depositAddress: 'dep',
      settleAddress: 'set',
      depositAmount: String(10 * 100_000_000),
      settleAmount: String(9.9 * 100_000_000),
      serviceFeeType: ServiceFeeType.PERCENTAGE,
      serviceFeeValue: '1',
      status: SwapOrderStatus.WAITING,
      serviceType: ServiceType.SIDESHIFT,
      swapType: SwapType.CROSS_CHAIN_SWAP,
      orderType,
    });
    mockGetOrderStatus.mockResolvedValue({
      status: 'settled',
      depositAmount: '15',
      settleAmount: '14.8',
    });

    await new SideShiftProvider().resumePollingForActiveOrders();
    await jest.advanceTimersByTimeAsync(0);

    expect((await swapOrderStorage.getByOrderId('shift-1'))?.depositAmount).toBe(expected);
  });
});

describe('SwapService cross-chain provider availability', () => {
  // These share the swapService singleton, so its provider's availability cache outlives each
  // test; wind past the longest TTL to keep them independent.
  beforeEach(() => jest.advanceTimersByTime(10 * 60 * 1000));

  it('keeps the flow on Changelly when the availability request fails', async () => {
    mockCheckPermissions.mockRejectedValue(new Error('network down'));

    const providers = await swapService.getAvailableCrossChainProviders();

    expect(providers.map(p => p.serviceType)).toEqual([ServiceType.CHANGELLY]);
    expect(mockCheckPermissions).toHaveBeenCalledTimes(1);
  });

  // The same unreachable SideShift means different things depending on the device: refuse to
  // resolve when we are offline, but never block a flow Changelly could still serve.
  it('refuses to auto-resolve only when the device is also offline', async () => {
    mockCheckPermissions.mockRejectedValue(new Error('network down'));

    mockIsConnected.mockReturnValue(false);
    await expect(swapService.resolveCrossChainProviderAuto()).rejects.toBeInstanceOf(
      NetworkUnavailableError,
    );

    jest.advanceTimersByTime(10 * 60 * 1000);
    mockIsConnected.mockReturnValue(true);
    await expect(swapService.resolveCrossChainProviderAuto()).resolves.toMatchObject({
      serviceType: ServiceType.CHANGELLY,
    });
  });
});
