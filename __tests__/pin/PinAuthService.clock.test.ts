import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';
import { PIN_CONFIG } from '../../src/services/storage/types';

const mockAuthenticate = jest.fn<Promise<boolean>, unknown[]>();
const mockStore = new Map<string, string>();

jest.mock('../../src/services/pin/NativeBiometric', () => ({
  BiometricAvailability: { Available: 'available' },
  getNativeBiometric: () => ({
    canAuthenticate: jest.fn(() => Promise.resolve({ status: 'available', type: 'Fingerprint' })),
    authenticate: mockAuthenticate,
  }),
}));

jest.mock('../../src/services/storage/SecureStorageService', () => ({
  secureStorage: {
    get: jest.fn((key: string) => Promise.resolve(mockStore.get(key) ?? null)),
    save: jest.fn((key: string, value: string) => {
      mockStore.set(key, value);
      return Promise.resolve();
    }),
    delete: jest.fn((key: string) => {
      mockStore.delete(key);
      return Promise.resolve();
    }),
    deleteMultiple: jest.fn((keys: string[]) => {
      keys.forEach(key => mockStore.delete(key));
      return Promise.resolve();
    }),
  },
}));

// The settings barrel reaches the database, and the keychain module reaches native code.
jest.mock('../../src/services/settings', () => ({
  appSettingsService: { setValue: jest.fn() },
  AppSettingKeys: { autoLockDuration: 'autoLockDuration' },
  DEFAULT_APP_SETTINGS: { autoLockDuration: 30 },
}));

jest.mock('react-native-keychain', () => ({}));

jest.mock('../../src/i18n', () => ({ t: (key: string) => key }));

const STORED_PIN = '123456';
const WRONG_PIN = '000000';
const WALL_START = 1_700_000_000_000;
const HOUR = 3_600_000;

let bootNow: number;

// Fake timers move `new Date()` with `Date.now()`, and keep the lockout's interval from running.
const moveWallClock = (deltaMs: number) => jest.setSystemTime(Date.now() + deltaMs);

type PinAuthModule = typeof import('../../src/services/pin/PinAuthService');

/** Fresh module instance per test — the service is a singleton. */
async function initService(): Promise<PinAuthModule> {
  jest.resetModules();
  // resetModules hands the service a fresh react-native, so the clock goes on that instance.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native').NativeModules.AquaClock = { elapsedSinceBootMs: () => bootNow };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const module: PinAuthModule = require('../../src/services/pin/PinAuthService');
  await module.pinAuthService.initialize();
  return module;
}

async function lockOut(module: PinAuthModule): Promise<void> {
  for (let i = 0; i < PIN_CONFIG.MAX_FAILED_ATTEMPTS; i++) {
    await module.pinAuthService.verifyPin(WRONG_PIN);
  }
  expect(module.pinAuthService.getStatus().authState).toBe(module.PinAuthState.LOCKED);
}

describe('PinAuthService against a user-set wall clock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStore.clear();
    mockStore.set(SecureStorageKeys.pin, STORED_PIN);
    mockStore.set(SecureStorageKeys.biometricEnabled, 'true');
    mockAuthenticate.mockResolvedValue(true);
    bootNow = 10 * HOUR;
    jest.useFakeTimers({ now: WALL_START });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('still shows the biometric prompt after the clock is moved back', async () => {
    const { pinAuthService } = await initService();
    await pinAuthService.verifyPin(STORED_PIN);

    bootNow += 10_000;
    moveWallClock(-HOUR);

    await expect(pinAuthService.authenticateWithBiometric()).resolves.toBe(true);
    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  });

  it('keeps the lockout when the clock is moved forward and the app restarts', async () => {
    const module = await initService();
    await lockOut(module);

    bootNow += 10_000;
    moveWallClock(HOUR);
    await module.pinAuthService.reload();

    expect(module.pinAuthService.getStatus().authState).toBe(module.PinAuthState.LOCKED);
  });

  it('keeps the lockout across a reboot', async () => {
    const module = await initService();
    await lockOut(module);

    bootNow = 10_000;
    moveWallClock(HOUR);
    await module.pinAuthService.reload();

    expect(module.pinAuthService.getStatus().authState).toBe(module.PinAuthState.LOCKED);
  });

  it('lengthens each lockout instead of resetting the counter when one ends', async () => {
    const MINUTE = 60_000;
    const module = await initService();

    for (const minutes of [3, 15, 60, 60]) {
      await lockOut(module);
      expect(module.pinAuthService.getStatus().remainingLockSeconds).toBe(minutes * 60);

      bootNow += minutes * MINUTE;
      await module.pinAuthService.reload();
      expect(module.pinAuthService.getStatus().authState).toBe(module.PinAuthState.ENABLED);
    }
  });

  it('restarts a lockout saved with only its wall-clock start, however long the wall clock says it ran', async () => {
    mockStore.set(SecureStorageKeys.pinFailedAttempts, String(PIN_CONFIG.MAX_FAILED_ATTEMPTS));
    mockStore.set(SecureStorageKeys.pinLockedAt, new Date(WALL_START - HOUR).toISOString());

    const module = await initService();

    expect(module.pinAuthService.getStatus()).toMatchObject({
      authState: module.PinAuthState.LOCKED,
      remainingLockSeconds: PIN_CONFIG.LOCKOUT_DURATIONS_MS[0] / 1000,
    });
    expect(mockStore.get(SecureStorageKeys.pinLockedAtBootMs)).toBe(String(bootNow));
  });
});
