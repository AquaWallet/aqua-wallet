import React from 'react';
import { render, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { Routes } from '../../src/navigation/types';
import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';

const WALLET = { id: 'abcd1234', name: 'Main' };
const SPARE = { id: 'beef5678', name: 'Spare' };
const GONE = { id: 'dead0000', name: 'Deleted' };
const mockReplace = jest.fn();
let mockRouteParams: { deleteWalletId?: string } | undefined;
const mockDbInit = jest.fn();
const mockGdkInit = jest.fn();
const mockFlagsPreload = jest.fn();
const mockMigrate = jest.fn();
const mockRetrySecure = jest.fn();
const mockPurgeWalletData = jest.fn();
const mockKeychain = new Map<string, string>();
const mockUnreadable = new Set<string>();

// One keychain behind both appService and the real PIN service, with the read-error semantics of
// SecureStorageService: get() throws, getMultiple() and has() turn an error into "absent".
const mockRead = async (key: string): Promise<string | null> => {
  if (mockUnreadable.has(key)) throw new Error('android.security.KeyStoreException');
  return mockKeychain.get(key) ?? null;
};
const mockSecureStorage = {
  get: jest.fn(mockRead),
  has: jest.fn((key: string) =>
    mockRead(key).then(
      value => value !== null,
      () => false,
    ),
  ),
  getMultiple: jest.fn(async (keys: string[]) => {
    const values = await Promise.all(keys.map(key => mockRead(key).catch(() => null)));
    return Object.fromEntries(keys.map((key, i) => [key, values[i]]));
  }),
  save: jest.fn(),
  delete: jest.fn(),
  deleteMultiple: jest.fn(),
};

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => ({ replace: mockReplace, reset: jest.fn() }),
  useRoute: () => ({ params: mockRouteParams }),
}));
// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({}));
jest.mock('../../src/services', () => ({
  useApp: jest.requireActual('../../src/services/useApp').useApp,
  useTranslation: () => ({ t: (key: string) => key }),
  useErrorMessage: () => ({ formatError: (error: Error) => error.message }),
}));
jest.mock('../../src/components', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const stub = new Proxy({}, { get: () => () => createElement(View) });
  return { AquaIcon: stub, AquaText: stub };
});
jest.mock('../../src/hooks', () => ({ useNavigationBarIconStyle: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  useSafeAreaFrame: () => ({ x: 0, y: 0, width: 390, height: 844 }),
}));
jest.mock('../../src/screens/shared/WalletProcessingScreen', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    WalletProcessType: { DELETE: 'delete' },
    WalletProcessingScreen: () => createElement(View, { testID: 'wallet-processing' }),
  };
});
jest.mock('../../src/screens/splash/OnboardingCtas', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { OnboardingCtas: () => createElement(View, { testID: 'onboarding-ctas' }) };
});

// The real PIN service, so routing follows the passcode state it actually loaded.
jest.mock('../../src/services/pin', () =>
  jest.requireActual('../../src/services/pin/PinAuthService'),
);
jest.mock('../../src/services/pin/NativeBiometric', () => ({
  BiometricAvailability: { Available: 'available' },
  getNativeBiometric: () => ({
    canAuthenticate: jest.fn(() => Promise.resolve({ status: 'none' })),
    authenticate: jest.fn(() => Promise.resolve(false)),
  }),
}));
jest.mock('react-native-keychain', () => ({}));
jest.mock('../../src/services/storage/SecureStorageService', () => ({
  secureStorage: mockSecureStorage,
}));
jest.mock('../../src/services/storage', () => ({
  SecureStorageKeys: jest.requireActual('../../src/services/storage/StorageKeys').SecureStorageKeys,
  secureStorage: mockSecureStorage,
}));

jest.mock('../../src/services/database', () => ({
  databaseService: { initialize: mockDbInit, isReady: () => false },
}));
jest.mock('../../src/services/gdk/GdkService', () => ({
  __esModule: true,
  default: { initialize: mockGdkInit },
}));
jest.mock('../../src/services/gdk/errors', () => ({ GdkError: class extends Error {} }));
jest.mock('../../src/services/gdk/models/GdkConfig', () => ({
  GdkNetworkName: { LIQUID_MAINNET: 'liquid', BITCOIN_MAINNET: 'bitcoin' },
}));
jest.mock('../../src/services/lwk', () => ({
  lwkService: { initialize: jest.fn() },
  LwkNetworkType: { MAINNET: 'mainnet' },
  LWK_DATABASE_DIR: 'lwk',
  LwkServiceError: class extends Error {},
}));
jest.mock('../../src/services/network/NetworkService', () => ({
  NetworkService: jest.fn().mockImplementation(() => ({ on: jest.fn(), hasSession: () => false })),
}));
jest.mock('../../src/services/settings', () => ({
  AppSettingKeys: { autoLockDuration: 'autoLockDuration' },
  DEFAULT_APP_SETTINGS: { autoLockDuration: 30 },
  appSettingsService: {
    getSettings: jest.fn(() => Promise.resolve({ languageCode: 'en', autoLockDuration: 30 })),
    setValue: jest.fn(),
    clearValue: jest.fn(),
  },
  walletSettingsService: {
    setCurrentWallet: jest.fn(),
    getCurrentSettings: () => ({}),
  },
  featureFlagsService: {
    preload: mockFlagsPreload,
    fetchRemoteSetup: jest.fn(() => Promise.resolve()),
  },
}));
jest.mock('../../src/services/settings/keys', () => ({
  AppSettingKeys: { autoLockDuration: 'autoLockDuration' },
  WalletSettingKeys: {},
}));
jest.mock('../../src/services/settings/electrumServerSettings', () => ({}));
jest.mock('../../src/services/mnemonic/MnemonicService', () => ({ mnemonicService: {} }));
jest.mock('../../src/services/wallet/WalletService', () => ({
  walletService: { initialize: jest.fn(), clearCurrentWalletState: jest.fn() },
}));
jest.mock('../../src/services/wallet/walletDataPurge', () => ({
  purgeWalletData: mockPurgeWalletData,
}));
jest.mock('../../src/services/wallet/types', () => ({ Asset: class {} }));
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { start: jest.fn(), on: jest.fn() },
}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: {
    applyPreferences: jest.fn(),
    startPolling: jest.fn(),
    shutdown: jest.fn(),
  },
}));
jest.mock('../../src/services/fee', () => ({ feeEstimateService: { startPolling: jest.fn() } }));
jest.mock('../../src/services/swap', () => ({
  swapService: { initialize: jest.fn(), stopTrackingWallet: jest.fn(), shutdown: jest.fn() },
}));
jest.mock('../../src/services/migration', () => ({
  flutterMigrationService: { migrateIfNeeded: mockMigrate, retrySecure: mockRetrySecure },
}));
jest.mock('../../src/services/account', () => ({
  accountService: { setLnAddressRegistration: jest.fn(), initialize: jest.fn() },
}));
jest.mock('../../src/services/lightning-address/LnAddressRegistrationService', () => ({
  lnAddressRegistrationService: {},
}));
jest.mock('../../src/services/samrock/samRockLinkRecords', () => ({ mergeSamRockLink: jest.fn() }));
jest.mock('../../src/plugins/PluginRegistry', () => ({
  pluginRegistry: {
    notifyWalletChange: jest.fn(() => Promise.resolve()),
    notifyWalletDelete: jest.fn(() => Promise.resolve()),
    configure: jest.fn(),
    initializeAll: jest.fn(() => Promise.resolve()),
  },
}));
jest.mock('../../src/plugins/PluginContextFactory', () => ({ createPluginContext: jest.fn() }));
jest.mock('../../src/i18n', () => ({
  applyLanguage: jest.fn(() => Promise.resolve()),
  deviceLanguageCode: () => 'en',
  resources: {},
  t: (key: string) => key,
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { SplashScreen } = require('../../src/screens/splash/SplashScreen');
const { routeIntoWallet } = require('../../src/screens/shared/routeIntoWallet');
const { appService } = require('../../src/services/appService');
const { appSettingsService } = require('../../src/services/settings');
const { pinAuthService } = require('../../src/services/pin/PinAuthService');
const { walletService } = require('../../src/services/wallet/WalletService');
const { swapService } = require('../../src/services/swap');
const { pluginRegistry } = require('../../src/plugins/PluginRegistry');
/* eslint-enable @typescript-eslint/no-require-imports */

// The first case pays the cold transform of react-native, Animated and appService; 5 s is not
// enough for it on a cold cache (CI, or a full run alongside other suites).
jest.setTimeout(20_000);

// A funded wallet behind a passcode, as an aqua-neo install leaves it in the keychain.
function storeWallet() {
  mockKeychain.set(SecureStorageKeys.storedWalletsList, JSON.stringify([WALLET]));
  mockKeychain.set(SecureStorageKeys.currentWalletId, WALLET.id);
  mockKeychain.set(SecureStorageKeys.walletMnemonic(WALLET.id), 'abandon '.repeat(11) + 'about');
  mockKeychain.set(SecureStorageKeys.pin, '123456');
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

async function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 250) {
    await act(async () => {
      jest.advanceTimersByTime(250);
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
  }
}

const routes = () => [...new Set(mockReplace.mock.calls.map(([route]) => route as string))];

let screen: Awaited<ReturnType<typeof render>>;

// Runs the splash with its real timers (minimum delay, 7 s safety timeout) on a fake clock and
// returns the distinct routes it replaced itself with; the stub navigator never unmounts it.
async function runSplash(ms = 12_000): Promise<string[]> {
  screen = await render(<SplashScreen />);
  await advance(ms);
  return routes();
}

describe('SplashScreen when a startup step fails', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockKeychain.clear();
    mockUnreadable.clear();
    mockRouteParams = undefined;
    mockDbInit.mockResolvedValue(undefined);
    mockGdkInit.mockResolvedValue(undefined);
    mockFlagsPreload.mockResolvedValue(undefined);
    mockMigrate.mockResolvedValue(undefined);
    mockRetrySecure.mockResolvedValue(undefined);
    // Both are singletons; each test starts them from scratch.
    appService.reset();
    pinAuthService.shutdown();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await settle();
  });

  it('opens the passcode, not Create/Restore, when the database cannot open', async () => {
    storeWallet();
    mockDbInit.mockRejectedValue(new Error('file is not a database'));

    expect(await runSplash()).toEqual([Routes.CHECK_PIN]);
    expect(appService.getInitStatus().degraded).toEqual(['database']);
  });

  it('opens the passcode when GDK fails to initialize', async () => {
    storeWallet();
    mockGdkInit.mockRejectedValue(new Error('GDK_INIT_ERROR'));

    expect(await runSplash()).toEqual([Routes.CHECK_PIN]);
    expect(appService.getInitStatus().degraded).toEqual(['gdk']);
  });

  it('does not route on the safety timeout before the passcode state is loaded', async () => {
    storeWallet();
    // A long migration chain on the first launch after an update.
    mockDbInit.mockImplementation(() => new Promise(resolve => setTimeout(resolve, 8_000)));

    expect(await runSplash()).toEqual([Routes.CHECK_PIN]);
  });

  it('still finds the wallet and the passcode when an unexpected step throws first', async () => {
    storeWallet();
    mockFlagsPreload.mockRejectedValue(new Error('unexpected'));

    expect(await runSplash()).toEqual([Routes.CHECK_PIN]);
    expect(appService.getInitStatus().error?.message).toBe('unexpected');
  });

  it('shows Create/Restore to a device without a wallet when the database cannot open', async () => {
    mockDbInit.mockRejectedValue(new Error('file is not a database'));

    expect(await runSplash()).toEqual([]);
    expect(screen.getByTestId('onboarding-ctas')).toBeTruthy();
  });

  // The import runs before the passcode and wallet checks read the keychain: a wallet it brings
  // over opens behind the passcode it brings over, never on Create/Restore and never unlocked.
  it('routes a wallet the Flutter import brought over to its passcode', async () => {
    mockMigrate.mockImplementation(async () => storeWallet());

    expect(await runSplash()).toEqual([Routes.CHECK_PIN]);
  });

  it('Try Again on the onboarding page opens the moved wallet behind its passcode', async () => {
    expect(await runSplash()).toEqual([]);
    expect(screen.getByTestId('onboarding-ctas')).toBeTruthy();
    mockRetrySecure.mockImplementation(async () => storeWallet());
    const navigation = { replace: jest.fn(), reset: jest.fn() };

    expect(await appService.retryFlutterMigration()).toBe(WALLET.id);
    routeIntoWallet(navigation);

    expect(navigation.replace).toHaveBeenCalledWith(Routes.CHECK_PIN, expect.anything());
  });

  // A row written here would be kept over the duration the settings import brings from Flutter.
  it('Try Again drops an orphan passcode without pinning an auto-lock duration', async () => {
    mockKeychain.set(SecureStorageKeys.pin, '999999');
    expect(await runSplash()).toEqual([]);
    mockRetrySecure.mockImplementation(async (options: { dropOrphanPin?: () => Promise<void> }) => {
      await options.dropOrphanPin?.();
      storeWallet();
    });

    expect(await appService.retryFlutterMigration()).toBe(WALLET.id);

    expect(appSettingsService.clearValue).toHaveBeenCalledWith('autoLockDuration');
    const autoLockWrites = (appSettingsService.setValue as jest.Mock).mock.calls
      .filter(([key]) => key === 'autoLockDuration')
      .map(([, value]) => value as string);
    expect(autoLockWrites).toEqual(['0']);
  });

  // A delete or a first add killed between its keychain writes.
  it.each([
    {
      state: 'a delete saved the list but not the next id',
      listed: [WALLET, SPARE],
      currentId: GONE.id,
      seeded: [WALLET, SPARE],
    },
    {
      state: 'a delete removed the seed but not the list entry',
      listed: [GONE, WALLET],
      currentId: GONE.id,
      seeded: [WALLET],
    },
    {
      state: 'the first wallet was listed before its id was saved',
      listed: [WALLET],
      currentId: null,
      seeded: [WALLET],
    },
  ])(
    'opens the first listed wallet with a seed when $state',
    async ({ listed, currentId, seeded }) => {
      mockKeychain.set(SecureStorageKeys.storedWalletsList, JSON.stringify(listed));
      if (currentId) mockKeychain.set(SecureStorageKeys.currentWalletId, currentId);
      seeded.forEach(({ id }) =>
        mockKeychain.set(SecureStorageKeys.walletMnemonic(id), 'abandon '.repeat(11) + 'about'),
      );
      mockKeychain.set(SecureStorageKeys.pin, '123456');

      await runSplash();

      expect(appService.getCurrentWallet()?.id).toBe(WALLET.id);
      expect((walletService.initialize as jest.Mock).mock.calls.map(([, , id]) => id)).toEqual([
        WALLET.id,
      ]);
    },
  );
});

describe('SplashScreen deleting the last wallet', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockKeychain.clear();
    mockUnreadable.clear();
    mockDbInit.mockResolvedValue(undefined);
    mockGdkInit.mockResolvedValue(undefined);
    mockFlagsPreload.mockResolvedValue(undefined);
    appService.reset();
    pinAuthService.shutdown();
    mockMigrate.mockResolvedValue(undefined);
    mockRetrySecure.mockResolvedValue(undefined);
    storeWallet();
    mockSecureStorage.save.mockImplementation(async (key: string, value: string) => {
      mockKeychain.set(key, value);
    });
    // Slower than startup, so the splash would route into the wallet before it is gone.
    mockPurgeWalletData.mockImplementation(
      async (_walletId: string, beforeDeleteRows?: () => Promise<void>) => {
        await beforeDeleteRows?.();
        await new Promise(resolve => setTimeout(resolve, 1_000));
      },
    );
    mockRouteParams = { deleteWalletId: WALLET.id };
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(async () => {
    alertSpy.mockRestore();
    mockSecureStorage.save.mockReset();
    mockPurgeWalletData.mockReset();
    jest.useRealTimers();
    await settle();
  });

  it('keeps swap tracking and wallet data when the plugin cleanup hook rejects deletion', async () => {
    pluginRegistry.notifyWalletDelete.mockRejectedValueOnce(new Error('plugin cleanup failed'));
    await runSplash();
    expect(swapService.stopTrackingWallet).not.toHaveBeenCalled();
    expect(mockPurgeWalletData).not.toHaveBeenCalled();
    expect(mockKeychain.has(SecureStorageKeys.walletMnemonic(WALLET.id))).toBe(true);
    expect(JSON.parse(mockKeychain.get(SecureStorageKeys.storedWalletsList)!)).toEqual([WALLET]);
    expect(screen.queryByTestId('onboarding-ctas')).toBeNull();
  });

  it('deletes the wallet before showing Create/Restore, never routing into it', async () => {
    expect(await runSplash()).toEqual([]);
    expect(appService.getWallets()).toEqual([]);
    expect(swapService.stopTrackingWallet).toHaveBeenCalledWith(WALLET.id);
    expect(screen.getByTestId('onboarding-ctas')).toBeTruthy();
  });

  it('stays on the splash with an error, never routing into a partly deleted wallet', async () => {
    mockSecureStorage.save.mockRejectedValueOnce(new Error('keystore unavailable'));

    expect(await runSplash()).toEqual([]);
    expect(alertSpy).toHaveBeenCalledWith(
      'error',
      'keystore unavailable',
      [{ text: 'tryAgain', onPress: expect.any(Function) }],
      { cancelable: false },
    );
    expect(screen.queryByTestId('onboarding-ctas')).toBeNull();
  });

  it('shows Create/Restore once a retried delete succeeds', async () => {
    mockSecureStorage.save.mockRejectedValueOnce(new Error('keystore unavailable'));
    await runSplash();
    const [{ onPress: retry }] = alertSpy.mock.calls[0][2];

    await act(() => retry());
    await advance(3_000);

    expect(routes()).toEqual([]);
    expect(appService.getWallets()).toEqual([]);
    expect(screen.getByTestId('onboarding-ctas')).toBeTruthy();
  });
});
