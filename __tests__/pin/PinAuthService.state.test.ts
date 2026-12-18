import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';

const mockSecureGet = jest.fn();

jest.mock('../../src/services/pin/NativeBiometric', () => ({
  BiometricAvailability: { Available: 'available' },
  getNativeBiometric: () => ({
    canAuthenticate: jest.fn(() => Promise.resolve({ status: 'available', type: 'Fingerprint' })),
    authenticate: jest.fn(() => Promise.resolve(true)),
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

// The settings barrel reaches the database, and the keychain module reaches native code.
jest.mock('../../src/services/settings', () => ({
  appSettingsService: { setValue: jest.fn() },
  AppSettingKeys: { autoLockDuration: 'autoLockDuration' },
  DEFAULT_APP_SETTINGS: { autoLockDuration: 30 },
}));

jest.mock('react-native-keychain', () => ({}));

jest.mock('../../src/i18n', () => ({ t: (key: string) => key }));

const STORED_PIN = '123456';
const PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const readFailure = () => Promise.reject(new Error('Keystore key invalidated'));

let pinReadable: boolean;
let storedPin: string | null;

type PinAuthModule = typeof import('../../src/services/pin/PinAuthService');

/** Fresh module instance per test — the service is a singleton. */
function loadModule(): PinAuthModule {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../../src/services/pin/PinAuthService');
}

describe('PinAuthService state read', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pinReadable = true;
    storedPin = STORED_PIN;
    mockSecureGet.mockImplementation((key: string) => {
      if (key === SecureStorageKeys.pin) {
        return pinReadable ? Promise.resolve(storedPin) : readFailure();
      }
      return Promise.resolve(null);
    });
  });

  it('requires the PIN before initialization has run', () => {
    const { pinAuthService, PinAuthState, isPinRequired } = loadModule();

    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.UNKNOWN);
    expect(isPinRequired(pinAuthService.getStatus().authState)).toBe(true);
  });

  it('reports DISABLED only when the PIN is confirmed absent', async () => {
    storedPin = null;
    const { pinAuthService, PinAuthState, isPinRequired } = loadModule();

    await pinAuthService.initialize();

    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.DISABLED);
    expect(isPinRequired(PinAuthState.DISABLED)).toBe(false);
  });

  it('fails closed when the PIN read throws', async () => {
    pinReadable = false;
    const { pinAuthService, PinAuthState, isPinRequired } = loadModule();

    await pinAuthService.initialize();

    const { authState } = pinAuthService.getStatus();
    expect(authState).toBe(PinAuthState.UNKNOWN);
    expect(isPinRequired(authState)).toBe(true);
  });

  it('fails closed when a lockout read throws after the PIN read succeeds', async () => {
    mockSecureGet.mockImplementation((key: string) => {
      if (key === SecureStorageKeys.pin) return Promise.resolve(STORED_PIN);
      if (key === SecureStorageKeys.pinFailedAttempts) return readFailure();
      return Promise.resolve(null);
    });
    const { pinAuthService, PinAuthState } = loadModule();

    await pinAuthService.initialize();

    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.UNKNOWN);
  });

  it('throws on verification while the state stays unreadable, never accepting the PIN', async () => {
    pinReadable = false;
    const { pinAuthService, PinAuthState } = loadModule();
    await pinAuthService.initialize();

    await expect(pinAuthService.verifyPin(STORED_PIN)).rejects.toThrow('PIN state is unreadable');
    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.UNKNOWN);
  });

  it('re-reads the state on verification and unlocks once it is readable', async () => {
    pinReadable = false;
    const { pinAuthService, PinAuthState } = loadModule();
    await pinAuthService.initialize();

    pinReadable = true;

    await expect(pinAuthService.verifyPin('000000')).resolves.toBe(false);
    expect(pinAuthService.getStatus()).toMatchObject({
      authState: PinAuthState.ENABLED,
      failedAttempts: 1,
    });
    await expect(pinAuthService.verifyPin(STORED_PIN)).resolves.toBe(true);
    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.ENABLED);
  });

  it('lets the user through when the re-read finds no PIN set', async () => {
    pinReadable = false;
    const { pinAuthService, PinAuthState } = loadModule();
    await pinAuthService.initialize();

    pinReadable = true;
    storedPin = null;

    await expect(pinAuthService.verifyPin('000000')).resolves.toBe(true);
    expect(pinAuthService.getStatus().authState).toBe(PinAuthState.DISABLED);
  });

  describe('resetUnreadablePin', () => {
    async function loadUnreadable() {
      pinReadable = false;
      const module = loadModule();
      await module.pinAuthService.initialize();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { mnemonicService } = require('../../src/services/mnemonic/MnemonicService');
      const walletId: string = await mnemonicService.generateWalletId(PHRASE);
      return { ...module, walletId };
    }

    it('removes the PIN when the phrase belongs to a stored wallet', async () => {
      const { pinAuthService, PinAuthState, walletId } = await loadUnreadable();

      await expect(pinAuthService.resetUnreadablePin(PHRASE, ['ffffffff', walletId])).resolves.toBe(
        true,
      );
      expect(pinAuthService.getStatus().authState).toBe(PinAuthState.DISABLED);
    });

    it('keeps the lock when the phrase belongs to no stored wallet', async () => {
      const { pinAuthService, PinAuthState } = await loadUnreadable();

      await expect(pinAuthService.resetUnreadablePin(PHRASE, ['ffffffff'])).resolves.toBe(false);
      expect(pinAuthService.getStatus().authState).toBe(PinAuthState.UNKNOWN);
    });

    it('keeps the lock when the phrase fails its checksum', async () => {
      const { pinAuthService, PinAuthState, walletId } = await loadUnreadable();
      const badChecksum = PHRASE.replace(/about$/, 'abandon');

      await expect(pinAuthService.resetUnreadablePin(badChecksum, [walletId])).resolves.toBe(false);
      expect(pinAuthService.getStatus().authState).toBe(PinAuthState.UNKNOWN);
    });

    it('refuses to act as a forgot-PIN path while the PIN state is readable', async () => {
      const { pinAuthService, PinAuthState } = loadModule();
      await pinAuthService.initialize();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { mnemonicService } = require('../../src/services/mnemonic/MnemonicService');
      const walletId: string = await mnemonicService.generateWalletId(PHRASE);

      await expect(pinAuthService.resetUnreadablePin(PHRASE, [walletId])).rejects.toThrow();
      expect(pinAuthService.getStatus().authState).toBe(PinAuthState.ENABLED);
    });
  });
});
