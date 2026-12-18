/**
 * SECURITY RULES:
 * - Never log PIN values
 * - Validate PIN format before storing
 * - Delete all related keys on removePin
 * - Use biometric challenge pattern for biometric auth
 */

import * as Keychain from 'react-native-keychain';
import { secureStorage } from '../storage/SecureStorageService';
import { SecureStorageKeys } from '../storage/StorageKeys';
import { PIN_CONFIG, BiometricType } from '../storage/types';
import type { BiometricState } from '../storage/types';
import { appSettingsService, AppSettingKeys, DEFAULT_APP_SETTINGS } from '../settings';
import { mnemonicService } from '../mnemonic/MnemonicService';
import { getNativeBiometric, BiometricAvailability } from './NativeBiometric';
import { bootClockNow, windowElapsedSince } from './bootClock';
import { logger } from '../../utils/logger';
import { t } from '../../i18n';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';

const LOG_TAG = 'PinAuth';

/**
 * Biometric authentication via dummy keychain challenge (deliberate workaround) — iOS only.
 *
 * Android uses AquaBiometricModule to support Class 2 Face Unlock.
 *
 * `react-native-keychain` has no standalone "show biometric prompt" API.
 * The only way to trigger the OS biometric dialog is by reading a keychain item
 * stored with `ACCESS_CONTROL.BIOMETRY_ANY`. So we store a dummy value ('authorized')
 * at key `biometric_challenge` — reading it triggers the prompt, and we discard the value.
 *
 * This is architecturally sound because `ACCESS_CONTROL.BIOMETRY_ANY` maps to:
 * - iOS: `kSecAccessControlTouchIDAny` (standard Keychain + biometric gate)
 * - Android: Keystore with `UserAuthenticationRequired` + `BiometricPrompt`
 *
 * These are the proper native biometric APIs — the "dummy" part is only that we
 * don't need the stored value itself, just the side effect of the OS biometric prompt.
 * A dedicated library like `react-native-biometrics` would expose a direct
 * prompt-only API, but adds a dependency when `react-native-keychain` already
 * covers this via the pattern above.
 */
const BIOMETRIC_CHALLENGE_KEY = 'biometric_challenge';
const BIOMETRIC_CHALLENGE_VALUE = 'authorized';

const BIOMETRIC_DEBOUNCE_MS = 5000;

const ANDROID_BIOMETRIC_TYPES: Partial<Record<string, BiometricType>> = {
  Fingerprint: BiometricType.FINGERPRINT,
  Face: BiometricType.FACE,
  Iris: BiometricType.IRIS,
};

export enum PinAuthState {
  DISABLED = 'DISABLED',
  ENABLED = 'ENABLED',
  LOCKED = 'LOCKED',
  // The stored PIN state could not be read. Gated like ENABLED until a re-read succeeds.
  UNKNOWN = 'UNKNOWN',
}

// Only a confirmed absence of a PIN opens the wallet without one.
export function isPinRequired(authState: PinAuthState): boolean {
  return authState !== PinAuthState.DISABLED;
}

export interface PinAuthStatus {
  authState: PinAuthState;
  failedAttempts: number;
  remainingLockSeconds: number;
}

/**
 * Where a PIN lockout is measured from. `boot` is immune to clock changes; `wall` is the fallback
 * when the boot clock is unreadable, and only a clock set forward can shorten it.
 */
type LockoutStart = { clock: 'boot' | 'wall'; ms: number };

// Never more than really passed: an unreadable clock or a clock set back counts as no time.
function lockoutElapsed(start: LockoutStart): number {
  const now = start.clock === 'boot' ? bootClockNow() : Date.now();
  return now === null ? 0 : Math.max(0, now - start.ms);
}

const LOCKOUT_KEYS = [SecureStorageKeys.pinLockedAt, SecureStorageKeys.pinLockedAtBootMs];

function lockoutDurationMs(failedAttempts: number): number {
  const steps = PIN_CONFIG.LOCKOUT_DURATIONS_MS;
  const lockouts = Math.floor(failedAttempts / PIN_CONFIG.MAX_FAILED_ATTEMPTS);
  return steps[Math.min(Math.max(lockouts, 1), steps.length) - 1];
}

/** What `restoreBiometricFlag` did: switched it on, or why not. */
export type BiometricRestoreOutcome = 'restored' | 'kept' | 'noPin' | 'unavailable';

class PinAuthService implements IObservable<PinAuthStatus> {
  private readonly observable = new ObservableManager<PinAuthStatus>(LOG_TAG);

  subscribe(observer: Observer<PinAuthStatus>): () => void {
    return this.observable.subscribe(observer);
  }

  private status: PinAuthStatus = {
    authState: PinAuthState.UNKNOWN,
    failedAttempts: 0,
    remainingLockSeconds: 0,
  };

  private biometricState: BiometricState = {
    type: BiometricType.NONE,
    isDeviceSupported: false,
    isAvailable: false,
    isEnrolled: false,
    isEnabled: false,
  };

  private lockTimerId: ReturnType<typeof setInterval> | null = null;
  private lockoutStart: LockoutStart | null = null;
  // On the boot clock: the wall clock is user-settable and would hold the window open.
  private lastAuthTime: number | null = null;
  private initialized = false;
  private pendingPrompt: Promise<boolean> | null = null;

  /**
   * Initialize service — load state from secure storage.
   * Called during app init, after database init.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    logger.log(LOG_TAG, 'Initializing PIN auth service...');

    // Always load biometric device capability (independent of PIN state)
    await this.loadBiometricState();
    await this.loadAuthStatus();

    this.initialized = true;
    logger.log(LOG_TAG, 'PIN auth service initialized');
    this.notifyListeners();
  }

  // Never throws: a failed read becomes UNKNOWN so the lock fails closed rather than off.
  private async loadAuthStatus(): Promise<void> {
    try {
      const pin = await secureStorage.get(SecureStorageKeys.pin);

      if (pin === null) {
        this.status = {
          authState: PinAuthState.DISABLED,
          failedAttempts: 0,
          remainingLockSeconds: 0,
        };
        logger.log(LOG_TAG, 'PIN not set, auth disabled');
        return;
      }

      const failedStr = await secureStorage.get(SecureStorageKeys.pinFailedAttempts);
      const failedAttempts = failedStr ? parseInt(failedStr, 10) : 0;

      const lockedAtStr = await secureStorage.get(SecureStorageKeys.pinLockedAt);

      if (lockedAtStr && failedAttempts >= PIN_CONFIG.MAX_FAILED_ATTEMPTS) {
        const lockoutStart = await this.readLockoutStart(lockedAtStr);
        const remaining = lockoutDurationMs(failedAttempts) - lockoutElapsed(lockoutStart);

        if (remaining > 0) {
          this.lockoutStart = lockoutStart;
          await this.saveLockoutBootStart(lockoutStart);
          this.status = {
            authState: PinAuthState.LOCKED,
            failedAttempts,
            remainingLockSeconds: Math.ceil(remaining / 1000),
          };
          this.startLockTimer();
          logger.log(LOG_TAG, `PIN locked, ${Math.ceil(remaining / 1000)}s remaining`);
        } else {
          await this.clearLockoutState();
          this.status = {
            authState: PinAuthState.ENABLED,
            failedAttempts,
            remainingLockSeconds: 0,
          };
          logger.log(LOG_TAG, 'PIN lockout expired, cleared');
        }
      } else {
        this.status = {
          authState: PinAuthState.ENABLED,
          failedAttempts,
          remainingLockSeconds: 0,
        };
        logger.log(LOG_TAG, `PIN enabled, ${failedAttempts} failed attempts`);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to read PIN state, requiring the PIN', error);
      this.stopLockTimer();
      this.lockoutStart = null;
      this.status = {
        authState: PinAuthState.UNKNOWN,
        failedAttempts: 0,
        remainingLockSeconds: 0,
      };
    }
  }

  /** Re-reads the PIN keys after something outside this service wrote them (the Flutter import's Try Again). */
  async reload(): Promise<void> {
    this.stopLockTimer();
    this.lockoutStart = null;
    this.initialized = false;
    await this.initialize();
  }

  getStatus(): PinAuthStatus {
    return { ...this.status };
  }

  getBiometricState(): BiometricState {
    return { ...this.biometricState };
  }

  /**
   * Setup a new PIN
   *
   * @param pin - 6-digit PIN string
   * @throws Error if PIN format is invalid
   */
  async setupPin(pin: string): Promise<void> {
    if (!PIN_CONFIG.PIN_REGEX.test(pin)) {
      throw new Error('Invalid PIN format: must be exactly 6 digits');
    }

    logger.log(LOG_TAG, 'Setting up PIN');

    await secureStorage.save(SecureStorageKeys.pin, pin);
    await secureStorage.save(SecureStorageKeys.pinFailedAttempts, '0');

    // removePin() leaves the duration at 0, which means "lock immediately" — restore the default.
    try {
      await appSettingsService.setValue(
        AppSettingKeys.autoLockDuration,
        String(DEFAULT_APP_SETTINGS.autoLockDuration),
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to restore auto-lock duration', error);
    }

    this.status = {
      authState: PinAuthState.ENABLED,
      failedAttempts: 0,
      remainingLockSeconds: 0,
    };

    this.notifyListeners();
    logger.log(LOG_TAG, 'PIN set up successfully');
  }

  /**
   * @throws Error if the PIN state is still unreadable, so the caller can say so instead of
   *   reporting a wrong PIN.
   */
  async verifyPin(pin: string): Promise<boolean> {
    if (this.status.authState === PinAuthState.UNKNOWN) {
      await this.loadAuthStatus();
      this.notifyListeners();
      if (this.status.authState === PinAuthState.UNKNOWN) {
        throw new Error('PIN state is unreadable');
      }
      // The re-read confirmed no PIN is set, so there is nothing left to protect.
      if (this.status.authState === PinAuthState.DISABLED) {
        logger.log(LOG_TAG, 'PIN state re-read: no PIN set, letting the user through');
        return true;
      }
    }

    if (this.status.authState === PinAuthState.LOCKED) {
      logger.log(LOG_TAG, 'PIN verification rejected — locked');
      return false;
    }

    const storedPin = await secureStorage.get(SecureStorageKeys.pin);
    if (storedPin === null) {
      logger.error(LOG_TAG, 'No PIN stored but verification requested');
      return false;
    }

    if (pin === storedPin) {
      await secureStorage.deleteMultiple([SecureStorageKeys.pinFailedAttempts, ...LOCKOUT_KEYS]);

      this.status = {
        authState: PinAuthState.ENABLED,
        failedAttempts: 0,
        remainingLockSeconds: 0,
      };

      // Track auth time for biometric debounce
      this.recordAuthentication();

      this.notifyListeners();
      logger.log(LOG_TAG, 'PIN verified successfully');
      return true;
    }

    const newFailedAttempts = this.status.failedAttempts + 1;
    await secureStorage.save(SecureStorageKeys.pinFailedAttempts, newFailedAttempts.toString());

    if (newFailedAttempts % PIN_CONFIG.MAX_FAILED_ATTEMPTS === 0) {
      const bootNow = bootClockNow();
      const lockoutStart: LockoutStart =
        bootNow === null ? { clock: 'wall', ms: Date.now() } : { clock: 'boot', ms: bootNow };
      await secureStorage.save(SecureStorageKeys.pinLockedAt, new Date().toISOString());
      await this.saveLockoutBootStart(lockoutStart);

      this.lockoutStart = lockoutStart;
      this.status = {
        authState: PinAuthState.LOCKED,
        failedAttempts: newFailedAttempts,
        remainingLockSeconds: Math.ceil(lockoutDurationMs(newFailedAttempts) / 1000),
      };

      this.startLockTimer();
      logger.log(LOG_TAG, `PIN locked after ${newFailedAttempts} failed attempts`);
    } else {
      this.status = {
        ...this.status,
        failedAttempts: newFailedAttempts,
      };
      logger.log(LOG_TAG, `PIN verification failed (${newFailedAttempts} in a row)`);
    }

    this.notifyListeners();
    return false;
  }

  /**
   * Remove PIN and all related data.
   * Also disables biometric and clears auto-lock setting.
   */
  async removePin(): Promise<void> {
    logger.log(LOG_TAG, 'Removing PIN');

    this.stopLockTimer();

    await secureStorage.deleteMultiple([
      SecureStorageKeys.pin,
      SecureStorageKeys.pinFailedAttempts,
      ...LOCKOUT_KEYS,
      SecureStorageKeys.biometricEnabled,
    ]);

    await this.deleteChallenge();

    // Irrelevant while the PIN is off; setupPin() restores the default when it comes back.
    try {
      await appSettingsService.setValue(AppSettingKeys.autoLockDuration, '0');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to reset auto-lock duration', error);
    }

    this.lockoutStart = null;
    this.status = {
      authState: PinAuthState.DISABLED,
      failedAttempts: 0,
      remainingLockSeconds: 0,
    };
    this.biometricState = {
      ...this.biometricState,
      isEnabled: false,
    };

    this.notifyListeners();
    logger.log(LOG_TAG, 'PIN removed');
  }

  /**
   * Removes an unreadable PIN once the user proves ownership of a stored wallet with its
   * recovery phrase. Only allowed while the PIN state is UNKNOWN — it is not a "forgot PIN" path.
   *
   * @returns false if the phrase does not belong to any of `walletIds`.
   * @throws Error if the PIN state is readable.
   */
  async resetUnreadablePin(mnemonic: string, walletIds: readonly string[]): Promise<boolean> {
    if (this.status.authState !== PinAuthState.UNKNOWN) {
      throw new Error('PIN reset by recovery phrase requires an unreadable PIN state');
    }
    if (!mnemonicService.validatePhrase(mnemonic)) {
      logger.log(LOG_TAG, 'PIN reset rejected — invalid recovery phrase');
      return false;
    }

    const walletId = await mnemonicService.generateWalletId(mnemonic);
    if (!walletIds.includes(walletId)) {
      logger.log(LOG_TAG, 'PIN reset rejected — recovery phrase matches no stored wallet');
      return false;
    }

    await this.removePin();
    this.recordAuthentication();
    logger.log(LOG_TAG, 'Unreadable PIN removed after recovery phrase check');
    return true;
  }

  async changePin(newPin: string): Promise<void> {
    if (!PIN_CONFIG.PIN_REGEX.test(newPin)) {
      throw new Error('Invalid PIN format: must be exactly 6 digits');
    }

    logger.log(LOG_TAG, 'Changing PIN');
    await secureStorage.save(SecureStorageKeys.pin, newPin);
    await secureStorage.save(SecureStorageKeys.pinFailedAttempts, '0');

    this.status = {
      ...this.status,
      failedAttempts: 0,
    };

    this.notifyListeners();
    logger.log(LOG_TAG, 'PIN changed successfully');
  }

  /**
   * Check if a recent authentication occurred (prevents duplicate biometric prompts)
   */
  wasRecentlyAuthenticated(): boolean {
    return windowElapsedSince(this.lastAuthTime) < BIOMETRIC_DEBOUNCE_MS;
  }

  recordAuthentication(): void {
    this.lastAuthTime = bootClockNow();
  }

  // ──────────────────────────────────────────────
  // Biometric Methods
  // ──────────────────────────────────────────────

  // Keychain checks BIOMETRIC_STRONG, so use WEAK to include Class 2 face.
  private async probeCapability(): Promise<{ type: BiometricType; isAvailable: boolean }> {
    const nativeBiometric = getNativeBiometric();

    if (nativeBiometric) {
      const capability = await nativeBiometric.canAuthenticate();
      const isAvailable = capability.status === BiometricAvailability.Available;
      const type = ANDROID_BIOMETRIC_TYPES[capability.type] ?? BiometricType.FINGERPRINT;
      return { type: isAvailable ? type : BiometricType.NONE, isAvailable };
    }

    const supported = await Keychain.getSupportedBiometryType();
    logger.log(LOG_TAG, `Raw biometry type from device: ${String(supported)}`);

    let biometricType = BiometricType.NONE;
    let isAvailable = false;

    if (supported) {
      isAvailable = true;
      switch (supported) {
        case Keychain.BIOMETRY_TYPE.FACE_ID:
          biometricType = BiometricType.FACE_ID;
          break;
        case Keychain.BIOMETRY_TYPE.TOUCH_ID:
          biometricType = BiometricType.TOUCH_ID;
          break;
        case Keychain.BIOMETRY_TYPE.FINGERPRINT:
          biometricType = BiometricType.FINGERPRINT;
          break;
        case Keychain.BIOMETRY_TYPE.FACE:
          biometricType = BiometricType.FACE;
          break;
        case Keychain.BIOMETRY_TYPE.IRIS:
          biometricType = BiometricType.IRIS;
          break;
        case Keychain.BIOMETRY_TYPE.OPTIC_ID:
          biometricType = BiometricType.OPTIC_ID;
          break;
        default:
          logger.warn(LOG_TAG, `Unrecognized biometry type: ${String(supported)}`);
          biometricType = BiometricType.NONE;
          isAvailable = false;
      }
    } else {
      logger.log(LOG_TAG, 'No biometrics available (getSupportedBiometryType returned null)');
    }

    return { type: biometricType, isAvailable };
  }

  private async loadBiometricState(): Promise<void> {
    try {
      const { type: biometricType, isAvailable } = await this.probeCapability();

      const enabledStr = await secureStorage.get(SecureStorageKeys.biometricEnabled);
      const isEnabled = enabledStr === 'true';

      this.biometricState = {
        type: biometricType,
        isDeviceSupported: true, // Mobile-only app — all modern phones have biometric hardware
        isAvailable,
        isEnrolled: isAvailable, // If available, we assume enrolled
        isEnabled: isEnabled && isAvailable,
      };

      logger.log(
        LOG_TAG,
        `Biometric: type=${biometricType}, available=${isAvailable}, enabled=${isEnabled}`,
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to load biometric state', error);
      this.biometricState = {
        type: BiometricType.NONE,
        isDeviceSupported: true, // Still on a phone even if the check errored
        isAvailable: false,
        isEnrolled: false,
        isEnabled: false,
      };
    }
  }

  async toggleBiometric(): Promise<boolean> {
    if (!this.biometricState.isAvailable) {
      logger.warn(LOG_TAG, 'Biometric not available on this device');
      return false;
    }

    if (this.status.authState !== PinAuthState.ENABLED) {
      logger.warn(LOG_TAG, 'PIN must be enabled before biometric');
      return false;
    }

    const newEnabled = !this.biometricState.isEnabled;

    try {
      if (newEnabled) {
        const usesChallenge = getNativeBiometric() === null;
        if (usesChallenge) {
          await secureStorage.save(BIOMETRIC_CHALLENGE_KEY, BIOMETRIC_CHALLENGE_VALUE, {
            requireBiometric: true,
            biometricPrompt: t('biometricAuthenticationDescription'),
          });
        }
        // Trigger Face ID now so biometrics are verified before enabling the setting.
        const authenticated = await this.promptBiometric();
        if (!authenticated) {
          if (usesChallenge) await this.deleteChallenge();
          logger.log(LOG_TAG, 'Biometric enable cancelled — leaving it off');
          return false;
        }
        this.recordAuthentication();
        await secureStorage.save(SecureStorageKeys.biometricEnabled, 'true');
      } else {
        await this.deleteChallenge();
        await secureStorage.save(SecureStorageKeys.biometricEnabled, 'false');
      }

      this.biometricState = {
        ...this.biometricState,
        isEnabled: newEnabled,
      };

      this.notifyListeners();
      logger.log(LOG_TAG, `Biometric ${newEnabled ? 'enabled' : 'disabled'}`);
      return true;
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to toggle biometric', error);
      return false;
    }
  }

  /**
   * Switches biometrics on for a passcode that came over from the previous app, without a prompt.
   * The challenge flow (iOS) also needs the item its prompt reads. A flag aqua-neo already holds is
   * never replaced.
   */
  async restoreBiometricFlag(): Promise<BiometricRestoreOutcome> {
    if ((await secureStorage.get(SecureStorageKeys.biometricEnabled)) !== null) return 'kept';
    if ((await secureStorage.get(SecureStorageKeys.pin)) === null) return 'noPin';
    if (!(await this.probeCapability()).isAvailable) return 'unavailable';

    try {
      if (!getNativeBiometric()) {
        await secureStorage.save(BIOMETRIC_CHALLENGE_KEY, BIOMETRIC_CHALLENGE_VALUE, {
          requireBiometric: true,
          biometricPrompt: t('biometricAuthenticationDescription'),
        });
      }
      await secureStorage.save(SecureStorageKeys.biometricEnabled, 'true');
      logger.log(LOG_TAG, 'Biometric flag restored from the previous app');
      // On a first launch this runs before initialize(); a later run (a diagnostics rerun) must
      // refresh the state initialize() already loaded.
      if (this.initialized) {
        await this.loadBiometricState();
        this.notifyListeners();
      }
      return 'restored';
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to restore the biometric flag', error);
      throw error;
    }
  }

  async authenticateWithBiometric(): Promise<boolean> {
    if (!this.biometricState.isEnabled || !this.biometricState.isAvailable) {
      return false;
    }

    if (this.wasRecentlyAuthenticated()) {
      logger.log(LOG_TAG, 'Biometric skipped — recently authenticated');
      return true;
    }

    const authenticated = await this.promptBiometric();
    if (authenticated) {
      this.recordAuthentication();
      logger.log(LOG_TAG, 'Biometric authentication successful');
    }
    return authenticated;
  }

  // Share the in-flight prompt to avoid replacing the active one.
  private promptBiometric(): Promise<boolean> {
    if (this.pendingPrompt) {
      return this.pendingPrompt;
    }

    const request = this.runPrompt().finally(() => {
      this.pendingPrompt = null;
    });
    this.pendingPrompt = request;
    return request;
  }

  private async runPrompt(): Promise<boolean> {
    const nativeBiometric = getNativeBiometric();

    if (nativeBiometric) {
      try {
        return await nativeBiometric.authenticate(
          t('authenticationMessage'),
          t('biometricAuthenticationDescription'),
          t('cancel'),
        );
      } catch (error) {
        // Cancel resolves false; a rejection indicates a native fault.
        logger.error(LOG_TAG, 'Biometric prompt failed', error);
        return false;
      }
    }

    try {
      const result = await secureStorage.get(BIOMETRIC_CHALLENGE_KEY, {
        requireBiometric: true,
        biometricPrompt: t('biometricAuthenticationDescription'),
      });

      if (result === BIOMETRIC_CHALLENGE_VALUE) {
        return true;
      }

      if (result === null) {
        // A missing challenge reads back as null without ever showing the biometric prompt.
        logger.warn(
          LOG_TAG,
          'Biometric challenge missing — no prompt shown; biometrics must be re-enabled',
        );
        return false;
      }

      logger.warn(LOG_TAG, 'Biometric challenge value mismatch');
      return false;
    } catch (_error) {
      // Reading the challenge throws on cancel too, so this stays an expected outcome.
      logger.log(LOG_TAG, 'Biometric authentication failed or cancelled');
      return false;
    }
  }

  // ──────────────────────────────────────────────
  // Private Methods
  // ──────────────────────────────────────────────

  private async deleteChallenge(): Promise<void> {
    try {
      await secureStorage.delete(BIOMETRIC_CHALLENGE_KEY);
    } catch {
      // Ignore — may not exist
    }
  }

  private startLockTimer(): void {
    this.stopLockTimer();

    this.lockTimerId = setInterval(() => {
      if (this.lockoutStart === null) {
        this.stopLockTimer();
        return;
      }

      const remaining =
        lockoutDurationMs(this.status.failedAttempts) - lockoutElapsed(this.lockoutStart);

      if (remaining <= 0) {
        this.stopLockTimer();
        this.lockoutStart = null;

        this.clearLockoutState().catch(error => {
          logger.error(LOG_TAG, 'Failed to clear lockout state', error);
        });

        this.status = {
          ...this.status,
          authState: PinAuthState.ENABLED,
          remainingLockSeconds: 0,
        };

        this.notifyListeners();
        logger.log(LOG_TAG, 'Lockout expired, PIN unlocked');
      } else {
        this.status = {
          ...this.status,
          remainingLockSeconds: Math.ceil(remaining / 1000),
        };
        this.notifyListeners();
      }
    }, 1000);
  }

  private stopLockTimer(): void {
    if (this.lockTimerId) {
      clearInterval(this.lockTimerId);
      this.lockTimerId = null;
    }
  }

  // Keeps the attempt count: it sets the next lockout's length.
  private async clearLockoutState(): Promise<void> {
    await secureStorage.deleteMultiple(LOCKOUT_KEYS);
  }

  /**
   * A lockout with no boot-clock start (written before it was stored, imported from Flutter, or
   * left by a failed write) restarts now: its wall-clock start can be moved by setting the clock
   * forward. Only an unreadable boot clock falls back to the wall clock.
   */
  private async readLockoutStart(lockedAtIso: string): Promise<LockoutStart> {
    const bootNow = bootClockNow();
    if (bootNow === null) {
      const lockedAtWallMs = new Date(lockedAtIso).getTime();
      // An unreadable start restarts the lockout rather than ending it.
      const wallElapsed = Number.isFinite(lockedAtWallMs)
        ? Math.max(0, Date.now() - lockedAtWallMs)
        : 0;
      return { clock: 'wall', ms: Date.now() - wallElapsed };
    }

    const storedStr = await secureStorage.get(SecureStorageKeys.pinLockedAtBootMs);
    const stored = storedStr === null ? NaN : Number(storedStr);
    if (Number.isFinite(stored) && stored >= 0) {
      // Below the stored start the device has rebooted. Counting from boot never overstates what
      // passed, and pinning the start there keeps the countdown from jumping once uptime passes it.
      return { clock: 'boot', ms: stored <= bootNow ? stored : 0 };
    }

    return { clock: 'boot', ms: bootNow };
  }

  // Best effort: a failed write must not turn a readable lockout into an unreadable PIN state.
  private async saveLockoutBootStart(start: LockoutStart): Promise<void> {
    if (start.clock !== 'boot') return;
    try {
      await secureStorage.save(SecureStorageKeys.pinLockedAtBootMs, String(start.ms));
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to save the lockout start', error);
    }
  }

  private notifyListeners(): void {
    this.observable.notify(this.getStatus());
  }

  /**
   * Cleanup (for testing or app shutdown)
   */
  shutdown(): void {
    this.stopLockTimer();
    this.pendingPrompt = null;
    this.observable.clearListeners();
    this.initialized = false;
  }
}

export const pinAuthService = new PinAuthService();
