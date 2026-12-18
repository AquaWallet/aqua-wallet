/**
 * LightningSwapProvider and the setup config
 *
 * A setup config that was never received is not the provider declining a
 * direction: the probe asks for the config before answering, and reads "still
 * no config" as not having been able to ask. Foregrounding asks too, since the
 * socket and the pollers can only follow a config that exists.
 */

jest.mock('../../src/services/appService', () => ({
  appService: { getCurrentWallet: () => null },
}));
jest.mock('../../src/services/swap/SwapOrderStorage', () => ({
  swapOrderStorage: {
    getActiveOrders: async () => [],
    getTerminalOrdersAwaitingSettlement: async () => [],
  },
}));
jest.mock('../../src/services/lwk/LwkService', () => ({
  lwkService: { getNetworkType: () => 'mainnet' },
}));
jest.mock('../../src/services/swap/lightning/LnSwapNativeService', () => ({ lnSwapNativeService: {} }));
jest.mock('../../src/services/swap/lightning/LnSwapKeyStorage', () => ({ lnSwapKeyStorage: {} }));
jest.mock('../../src/services/swap/lightning/LnSwapTransaction', () => ({ lnSwapTransaction: {} }));
jest.mock('../../src/services/swap/lightning/magicRouting', () => ({}));
jest.mock('../../src/services/swap/lightning/NativeBoltzUniffi', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../src/services/swap/lightning/LnSwapSocket', () => ({
  LnSwapSocket: class {},
  getLnSwapSocket: () => ({
    on: jest.fn(),
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(),
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
    isConnected: false,
  }),
  resetLnSwapSocket: jest.fn(),
}));

const mockGetPairInfo = jest.fn();
const mockResetLnSwapClient = jest.fn();
jest.mock('../../src/services/swap/lightning/LnSwapClient', () => ({
  LnSwapClient: class {},
  getLnSwapClient: () => ({ getPairInfo: mockGetPairInfo }),
  getLnSwapClientForHost: () => ({ getPairInfo: mockGetPairInfo }),
  resetLnSwapClient: () => mockResetLnSwapClient(),
}));

let mockApiUrl: string | undefined;
jest.mock('../../src/services/swap/lightning/lnSwapHosts', () => ({
  getLnSwapApiUrl: () => mockApiUrl,
  getLnSwapWsUrl: () => undefined,
  deriveLnSwapWsUrl: (apiUrl: string) => apiUrl,
  getLnProviderName: () => 'Indra',
}));

const mockEnsureRemoteSetup = jest.fn(async () => undefined);
const mockHasRemoteSetup = jest.fn(() => true);
// Stands in for the setup-config observable the provider follows.
const mockConfigObservers = new Set<() => void>();
jest.mock('../../src/services/settings/FeatureFlagsService', () => ({
  featureFlagsService: {
    subscribeRemoteSetup: (observer: () => void) => {
      mockConfigObservers.add(observer);
      return () => mockConfigObservers.delete(observer);
    },
    ensureRemoteSetup: () => mockEnsureRemoteSetup(),
    hasRemoteSetup: () => mockHasRemoteSetup(),
    getRemoteBaseUrl: () => undefined,
  },
}));

let mockOnline = true;
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => mockOnline },
}));

import { GdkError, gdkErrorMessageKey } from '../../src/services/gdk/errors';
import { LightningSwapProvider } from '../../src/services/swap/providers/LightningSwapProvider';
import { LnSwapKind } from '../../src/services/swap/lightning/LnSwapTypes';

const PAIR = { limits: { minimal: 1000, maximal: 25_000_000 }, fees: { percentage: 0.1 } };

beforeEach(() => {
  mockApiUrl = undefined;
  mockOnline = true;
  mockGetPairInfo.mockReset();
  mockResetLnSwapClient.mockReset();
  mockConfigObservers.clear();
  mockEnsureRemoteSetup.mockReset();
  mockEnsureRemoteSetup.mockResolvedValue(undefined);
  mockHasRemoteSetup.mockReset();
  mockHasRemoteSetup.mockReturnValue(true);
});

/** A setup config was (re)fetched. */
const configChanged = (): void => {
  mockConfigObservers.forEach(observer => observer());
};

describe('LightningSwapProvider.checkDirectionAvailability without a config', () => {
  it('asks for the config first and uses the host it brings', async () => {
    mockHasRemoteSetup.mockReturnValue(false);
    mockEnsureRemoteSetup.mockImplementation(async () => {
      mockApiUrl = 'https://indra.test/v2';
      mockHasRemoteSetup.mockReturnValue(true);
    });
    mockGetPairInfo.mockResolvedValue(PAIR);

    const verdict = await new LightningSwapProvider().checkDirectionAvailability(LnSwapKind.SUBMARINE);

    expect(mockEnsureRemoteSetup).toHaveBeenCalledTimes(1);
    expect(verdict).toBe('allowed');
  });

  it.each([true, false])(
    'reads a config that still cannot be fetched as not having been able to ask (online: %s)',
    async online => {
      mockHasRemoteSetup.mockReturnValue(false);
      mockOnline = online;

      const verdict = await new LightningSwapProvider().checkDirectionAvailability(
        LnSwapKind.REVERSE,
      );

      expect(verdict).toBe('unknown');
      expect(mockGetPairInfo).not.toHaveBeenCalled();
    },
  );

  it('still reads a loaded config that omits the direction as unconfigured', async () => {
    mockHasRemoteSetup.mockReturnValue(true);
    mockOnline = false;

    const verdict = await new LightningSwapProvider().checkDirectionAvailability(LnSwapKind.REVERSE);

    expect(verdict).toBe('blocked');
  });
});

describe('LightningSwapProvider.checkDirectionAvailability across a config change', () => {
  it('asks the host again soon after it failed to answer', async () => {
    jest.useFakeTimers();
    try {
      mockApiUrl = 'https://indra.test/v2';
      mockGetPairInfo.mockRejectedValueOnce(new Error('502')).mockResolvedValueOnce(PAIR);
      const provider = new LightningSwapProvider();

      expect(await provider.checkDirectionAvailability(LnSwapKind.SUBMARINE)).toBe('blocked');
      jest.advanceTimersByTime(16_000);
      expect(await provider.checkDirectionAvailability(LnSwapKind.SUBMARINE)).toBe('allowed');
    } finally {
      jest.useRealTimers();
    }
  });

  it('forgets its verdicts and the clients pair caches when the config changes', async () => {
    mockApiUrl = 'https://indra.test/v2';
    mockGetPairInfo.mockResolvedValueOnce(PAIR).mockResolvedValueOnce(null);
    const provider = new LightningSwapProvider();
    expect(await provider.checkDirectionAvailability(LnSwapKind.SUBMARINE)).toBe('allowed');

    configChanged();

    expect(mockResetLnSwapClient).toHaveBeenCalledTimes(1);
    expect(await provider.checkDirectionAvailability(LnSwapKind.SUBMARINE)).toBe('blocked');
  });
});

describe('LightningSwapProvider.resumeMonitoring', () => {
  it('asks for the config, so a startup without one is not the whole session without one', async () => {
    await new LightningSwapProvider().resumeMonitoring();

    expect(mockEnsureRemoteSetup).toHaveBeenCalledTimes(1);
  });
});

describe('LightningSwapProvider before the wallet services start', () => {
  it('answers a fee estimate with the wallet-connection error', async () => {
    const failure = await new LightningSwapProvider()
      .estimateSubmarinePayment(10_000)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(GdkError);
    expect(gdkErrorMessageKey((failure as GdkError).code)).toBe('errorWalletConnectionLost');
  });
});
