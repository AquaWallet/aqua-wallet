import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { render, act } from '@testing-library/react-native';
import { Routes } from '../../src/navigation/types';
import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';

const mockReplace = jest.fn();
const mockSecureGet = jest.fn();
const mockAuthenticate = jest.fn();
let mockInitialization: Promise<void> = Promise.resolve();

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => ({ replace: mockReplace, reset: jest.fn() }),
  useRoute: () => ({ params: undefined }),
}));

// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({}));

// The real service runs against a stubbed keychain, so the routing below follows from an
// actual read failure rather than from a hand-picked auth state.
jest.mock('../../src/services/pin', () =>
  jest.requireActual('../../src/services/pin/PinAuthService'),
);

jest.mock('../../src/services', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { pinAuthService } = require('../../src/services/pin/PinAuthService');
  return {
    useTranslation: () => ({ t: (key: string) => key }),
    useErrorMessage: () => ({ formatError: (error: Error) => error.message }),
    useApp: () => ({
      initialize: () => {
        mockInitialization = pinAuthService.initialize();
        return mockInitialization;
      },
      initStatus: { isComplete: true, walletCheckComplete: true, error: null },
      currentWallet: { id: 'abcd1234' },
      wallets: [],
    }),
  };
});

jest.mock('../../src/services/pin/NativeBiometric', () => ({
  BiometricAvailability: { Available: 'available' },
  getNativeBiometric: () => ({
    canAuthenticate: jest.fn(() => Promise.resolve({ status: 'available', type: 'Fingerprint' })),
    authenticate: () => mockAuthenticate(),
  }),
}));

jest.mock('../../src/services/storage/SecureStorageService', () => ({
  secureStorage: {
    get: mockSecureGet,
    save: jest.fn(),
    delete: jest.fn(),
    deleteMultiple: jest.fn(),
  },
}));

jest.mock('../../src/services/settings', () => ({
  appSettingsService: { setValue: jest.fn() },
  AppSettingKeys: { autoLockDuration: 'autoLockDuration' },
  DEFAULT_APP_SETTINGS: { autoLockDuration: 30 },
}));

jest.mock('react-native-keychain', () => ({}));
jest.mock('../../src/services/backup', () => ({
  backupReminderService: { takeLoadDecision: () => Promise.resolve(false) },
}));
jest.mock('../../src/i18n', () => ({ t: (key: string) => key }));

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
  return { OnboardingCtas: () => createElement(View) };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SplashScreen } = require('../../src/screens/splash/SplashScreen');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pinAuthService } = require('../../src/services/pin/PinAuthService');

type StoredValues = Partial<Record<string, string | null | 'THROW'>>;

function stubKeychain(values: StoredValues) {
  mockSecureGet.mockImplementation((key: string) => {
    const value = values[key];
    if (value === 'THROW') return Promise.reject(new Error('Keystore key invalidated'));
    return Promise.resolve(value ?? null);
  });
}

async function renderSplash() {
  // React's act drains work queued after an await on a real setImmediate.
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  await render(<SplashScreen />);
  // The stubbed initStatus already reads complete, so routing must wait for the real PIN read.
  await act(async () => {
    await mockInitialization;
    jest.advanceTimersByTime(1000);
  });
  // The biometric prompt resolves after the routing effect, and its fallback animates the logo.
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    jest.advanceTimersByTime(1000);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
  jest.useRealTimers();
}

const lastRoute = () => mockReplace.mock.calls.at(-1)?.[0];

describe('SplashScreen PIN gate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthenticate.mockResolvedValue(true);
    // The preset's AppState mock leaves currentState unset, which the biometric prompt waits on.
    (AppState as { currentState: AppStateStatus }).currentState = 'active';
    // The service is a singleton; this lets each test initialize it again.
    pinAuthService.shutdown();
    // shutdown() keeps the last unlock, which would skip the next test's prompt as a repeat.
    (pinAuthService as unknown as { lastAuthTime: number }).lastAuthTime = 0;
  });

  it('asks for the PIN when the PIN read fails', async () => {
    stubKeychain({ [SecureStorageKeys.pin]: 'THROW' });

    await renderSplash();

    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(lastRoute()).toBe(Routes.CHECK_PIN);
  });

  it('still offers biometrics when the PIN read fails', async () => {
    stubKeychain({
      [SecureStorageKeys.pin]: 'THROW',
      [SecureStorageKeys.biometricEnabled]: 'true',
    });

    await renderSplash();

    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(lastRoute()).toBe(Routes.HOME);
  });

  it('opens the wallet only when the PIN is confirmed absent', async () => {
    stubKeychain({});

    await renderSplash();

    expect(lastRoute()).toBe(Routes.HOME);
  });

  it('asks for the PIN when one is stored', async () => {
    stubKeychain({ [SecureStorageKeys.pin]: '123456' });

    await renderSplash();

    expect(lastRoute()).toBe(Routes.CHECK_PIN);
  });
});
