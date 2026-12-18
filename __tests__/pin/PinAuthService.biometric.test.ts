import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';

const CHALLENGE_KEY = 'biometric_challenge';

const mockAuthenticate = jest.fn<Promise<boolean>, unknown[]>();
const mockCanAuthenticate = jest.fn();
const mockSecureGet = jest.fn();
const mockSecureSave = jest.fn();

/** Flipped per test to stand in for Android (native module present) vs iOS (absent). */
let mockNativeAvailable = true;

jest.mock('../../src/services/pin/NativeBiometric', () => ({
  BiometricAvailability: {
    Available: 'available',
    NoneEnrolled: 'noneEnrolled',
    NoHardware: 'noHardware',
    Unavailable: 'unavailable',
  },
  getNativeBiometric: () =>
    mockNativeAvailable
      ? { canAuthenticate: mockCanAuthenticate, authenticate: mockAuthenticate }
      : null,
}));

jest.mock('../../src/services/storage/SecureStorageService', () => ({
  secureStorage: {
    get: mockSecureGet,
    save: mockSecureSave,
    delete: jest.fn(),
    deleteMultiple: jest.fn(),
  },
}));

// The settings barrel reaches the database, and the keychain module reaches native code.
jest.mock('../../src/services/settings', () => ({
  appSettingsService: { setValue: jest.fn() },
  AppSettingKeys: { autoLockDuration: 'autoLockDuration' },
  DEFAULT_APP_SETTINGS: { autoLockDuration: 30 },
}));

jest.mock('react-native-keychain', () => ({
  getSupportedBiometryType: jest.fn(() => Promise.resolve('FaceID')),
  BIOMETRY_TYPE: {
    FACE_ID: 'FaceID',
    TOUCH_ID: 'TouchID',
    FINGERPRINT: 'Fingerprint',
    FACE: 'Face',
    IRIS: 'Iris',
    OPTIC_ID: 'OpticID',
  },
}));

jest.mock('../../src/i18n', () => ({ t: (key: string) => key }));

interface BiometricAuthService {
  initialize(): Promise<void>;
  authenticateWithBiometric(): Promise<boolean>;
  toggleBiometric(): Promise<boolean>;
  getBiometricState(): { isEnabled: boolean };
}

/** Fresh module instance per test — the singleton caches `lastAuthTime` across calls. */
async function initService(): Promise<BiometricAuthService> {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { pinAuthService } = require('../../src/services/pin/PinAuthService');
  await pinAuthService.initialize();
  return pinAuthService as BiometricAuthService;
}

const readChallengeCalls = () => mockSecureGet.mock.calls.filter(([key]) => key === CHALLENGE_KEY);
const savedFlags = () =>
  mockSecureSave.mock.calls
    .filter(([key]) => key === SecureStorageKeys.biometricEnabled)
    .map(([, value]) => value);

describe('PinAuthService biometric flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNativeAvailable = true;
    mockCanAuthenticate.mockResolvedValue({ status: 'available', type: 'Fingerprint' });
    mockSecureGet.mockImplementation((key: string) => {
      if (key === SecureStorageKeys.pin) return Promise.resolve('123456');
      if (key === SecureStorageKeys.biometricEnabled) return Promise.resolve('true');
      if (key === CHALLENGE_KEY) return Promise.resolve('authorized');
      return Promise.resolve(null);
    });
  });

  describe('Android (prompt-only)', () => {
    it('shares one prompt between overlapping callers, without touching the challenge', async () => {
      let resolvePrompt: ((authenticated: boolean) => void) | undefined;
      mockAuthenticate.mockImplementation(
        () =>
          new Promise<boolean>(resolve => {
            resolvePrompt = resolve;
          }),
      );
      const service = await initService();

      const first = service.authenticateWithBiometric();
      const second = service.authenticateWithBiometric();
      resolvePrompt?.(true);

      await expect(Promise.all([first, second])).resolves.toStrictEqual([true, true]);
      expect(mockAuthenticate).toHaveBeenCalledTimes(1);
      // Reading it is what a Class 2 face fails: the prompt succeeds, Keystore refuses.
      expect(readChallengeCalls()).toStrictEqual([]);
    });
  });

  describe('enabling on iOS', () => {
    // Starts with biometrics off; the challenge read is what shows Face ID.
    function enableWith(challengeRead: () => Promise<string | null>) {
      mockNativeAvailable = false;
      mockSecureGet.mockImplementation((key: string) => {
        if (key === SecureStorageKeys.pin) return Promise.resolve('123456');
        if (key === SecureStorageKeys.biometricEnabled) return Promise.resolve('false');
        if (key === CHALLENGE_KEY) return challengeRead();
        return Promise.resolve(null);
      });
      return initService();
    }

    it('asks for Face ID while enabling, not on a later launch', async () => {
      const service = await enableWith(() => Promise.resolve('authorized'));

      await expect(service.toggleBiometric()).resolves.toBe(true);

      expect(readChallengeCalls()).toHaveLength(1);
      expect(savedFlags()).toStrictEqual(['true']);
    });

    it('stays off when Face ID is cancelled', async () => {
      const service = await enableWith(() => Promise.reject(new Error('cancelled')));

      await expect(service.toggleBiometric()).resolves.toBe(false);

      expect(savedFlags()).toStrictEqual([]);
      expect(service.getBiometricState().isEnabled).toBe(false);
    });
  });

  describe('iOS (keychain challenge)', () => {
    it('still authenticates by reading the challenge', async () => {
      mockNativeAvailable = false;
      const service = await initService();

      await expect(service.authenticateWithBiometric()).resolves.toBe(true);

      expect(mockAuthenticate).not.toHaveBeenCalled();
      expect(readChallengeCalls()).toHaveLength(1);
    });
  });
});

describe('PinAuthService reload', () => {
  it('picks up a passcode written after the first load, keeping its subscribers', async () => {
    let storedPin: string | null = null;
    mockSecureGet.mockImplementation((key: string) =>
      Promise.resolve(key === SecureStorageKeys.pin ? storedPin : null),
    );
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { pinAuthService, PinAuthState } = require('../../src/services/pin/PinAuthService');
    await pinAuthService.initialize();
    const observer = jest.fn();
    pinAuthService.subscribe(observer);

    storedPin = '123456';
    await pinAuthService.initialize();
    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.DISABLED);

    await pinAuthService.reload();

    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.ENABLED);
    expect(observer).toHaveBeenLastCalledWith(
      expect.objectContaining({ authState: PinAuthState.ENABLED }),
    );
  });
});

describe('PinAuthService restoreBiometricFlag', () => {
  interface RestoringService {
    restoreBiometricFlag(): Promise<string>;
  }

  const loadService = (): RestoringService => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { pinAuthService } = require('../../src/services/pin/PinAuthService');
    return pinAuthService as RestoringService;
  };

  const storedKeys = (values: Record<string, string>): void => {
    mockSecureGet.mockImplementation((key: string) => Promise.resolve(values[key] ?? null));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCanAuthenticate.mockResolvedValue({ status: 'available', type: 'Fingerprint' });
  });

  it('Android: switches the flag on without a prompt and without a challenge item', async () => {
    mockNativeAvailable = true;
    storedKeys({ [SecureStorageKeys.pin]: '123456' });

    await expect(loadService().restoreBiometricFlag()).resolves.toBe('restored');

    expect(mockSecureSave.mock.calls).toEqual([[SecureStorageKeys.biometricEnabled, 'true']]);
    expect(mockAuthenticate).not.toHaveBeenCalled();
  });

  it('iOS: saves the challenge the prompt reads, then the flag, and never reads the challenge', async () => {
    mockNativeAvailable = false;
    storedKeys({ [SecureStorageKeys.pin]: '123456' });

    await expect(loadService().restoreBiometricFlag()).resolves.toBe('restored');

    expect(mockSecureSave.mock.calls.map(([key]) => key)).toEqual([
      CHALLENGE_KEY,
      SecureStorageKeys.biometricEnabled,
    ]);
    expect(mockSecureSave).toHaveBeenCalledWith(
      CHALLENGE_KEY,
      'authorized',
      expect.objectContaining({ requireBiometric: true }),
    );
    expect(readChallengeCalls()).toEqual([]);
  });

  it('keeps a flag aqua-neo holds, and needs a passcode and usable biometrics', async () => {
    mockNativeAvailable = true;
    storedKeys({
      [SecureStorageKeys.pin]: '123456',
      [SecureStorageKeys.biometricEnabled]: 'false',
    });
    await expect(loadService().restoreBiometricFlag()).resolves.toBe('kept');

    storedKeys({});
    await expect(loadService().restoreBiometricFlag()).resolves.toBe('noPin');

    storedKeys({ [SecureStorageKeys.pin]: '123456' });
    mockCanAuthenticate.mockResolvedValue({ status: 'noneEnrolled', type: 'Fingerprint' });
    await expect(loadService().restoreBiometricFlag()).resolves.toBe('unavailable');

    expect(mockSecureSave).not.toHaveBeenCalled();
  });

  it('passes a keychain write failure on to the caller', async () => {
    mockNativeAvailable = true;
    storedKeys({ [SecureStorageKeys.pin]: '123456' });
    mockSecureSave.mockRejectedValueOnce(new Error('keychain busy'));

    await expect(loadService().restoreBiometricFlag()).rejects.toThrow('keychain busy');
  });
});
