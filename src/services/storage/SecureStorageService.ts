/**
 * Secure Storage Service
 *
 * Platform-native secure storage for sensitive cryptographic data using:
 * - iOS: Keychain with WHEN_UNLOCKED_THIS_DEVICE_ONLY accessibility
 * - Android: Android Keystore with AES encryption
 *
 * CRITICAL SECURITY RULES:
 * - ONLY store sensitive data (mnemonics, PIN, keys) here
 * - NEVER log stored values (even in debug mode)
 * - Clear sensitive data from memory after use
 * - Handle all errors gracefully (storage can fail)
 * - Validate all inputs before storing
 *
 * @module SecureStorageService
 */

import * as Keychain from 'react-native-keychain';
import { Platform } from 'react-native';
import { SecureStorageKeys } from './StorageKeys';
import {
  StorageError,
  StorageErrorType,
  SecureStorageOptions,
  DEFAULT_SECURE_STORAGE_OPTIONS,
  KeychainAccessibility,
} from './types';
import { errorForLog, logger } from '../../utils/logger';
import { t } from '../../i18n';

const LOG_TAG = 'SecureStorage';

const KEYCHAIN_SERVICE = 'com.aquawallet.app';

function mapAccessibility(accessibility: KeychainAccessibility): Keychain.ACCESSIBLE {
  switch (accessibility) {
    case KeychainAccessibility.WHEN_UNLOCKED:
      return Keychain.ACCESSIBLE.WHEN_UNLOCKED;
    case KeychainAccessibility.WHEN_UNLOCKED_THIS_DEVICE_ONLY:
      return Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY;
    case KeychainAccessibility.AFTER_FIRST_UNLOCK:
      return Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK;
    case KeychainAccessibility.ALWAYS:
      return Keychain.ACCESSIBLE.ALWAYS;
    default:
      return Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY;
  }
}

function getKeychainOptions(
  key: string,
  options: SecureStorageOptions = DEFAULT_SECURE_STORAGE_OPTIONS,
  namespace = KEYCHAIN_SERVICE,
): Keychain.SetOptions & Keychain.AuthenticationTypeOption {
  const baseOptions: Keychain.SetOptions & Keychain.AuthenticationTypeOption = {
    service: `${namespace}.${key}`,
    accessible: mapAccessibility(
      options.accessibility ?? KeychainAccessibility.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    ),
  };

  // Biometric authentication — must be checked BEFORE setting storage type
  // AES_GCM_NO_AUTH disables authentication, which conflicts with biometric protection
  if (options.requireBiometric) {
    baseOptions.accessControl = Keychain.ACCESS_CONTROL.BIOMETRY_ANY;
    baseOptions.authenticationType = Keychain.AUTHENTICATION_TYPE.BIOMETRICS;
  } else if (Platform.OS === 'android') {
    baseOptions.storage = Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH;
  }

  return baseOptions;
}

function getReadOptions(
  key: string,
  options: SecureStorageOptions = DEFAULT_SECURE_STORAGE_OPTIONS,
  namespace = KEYCHAIN_SERVICE,
): Keychain.GetOptions & Keychain.AuthenticationTypeOption {
  const baseOptions = getKeychainOptions(key, options, namespace);

  if (options.requireBiometric && options.biometricPrompt) {
    return {
      ...baseOptions,
      authenticationPrompt: {
        title: t('authenticationMessage'),
        subtitle: options.biometricPrompt,
        cancel: t('cancel'),
      },
    };
  }

  return baseOptions;
}

export class SecureStorageService {
  private static instance: SecureStorageService;

  private constructor(private readonly namespace = KEYCHAIN_SERVICE) {
    this.log('SecureStorageService initialized');
  }

  public static getInstance(): SecureStorageService {
    if (!SecureStorageService.instance) {
      SecureStorageService.instance = new SecureStorageService();
    }
    return SecureStorageService.instance;
  }

  /**
   * Safe logging (never logs sensitive data)
   */
  private log(message: string, ...args: unknown[]): void {
    if (this.namespace === KEYCHAIN_SERVICE && (__DEV__ ?? false)) {
      logger.log(LOG_TAG, message, ...args);
    }
  }

  private logError(message: string, error: unknown): void {
    if (this.namespace === KEYCHAIN_SERVICE)
      logger.error(LOG_TAG, `${message}: ${errorForLog(error)}`);
  }

  private validateKey(key: string): void {
    if (!key || typeof key !== 'string' || key.trim().length === 0) {
      throw new StorageError(
        StorageErrorType.INVALID_DATA,
        'Storage key must be a non-empty string',
      );
    }
  }

  private validateValue(value: string): void {
    if (typeof value !== 'string') {
      throw new StorageError(StorageErrorType.INVALID_DATA, 'Storage value must be a string');
    }
  }

  /**
   * Save a value to secure storage
   *
   * @throws {StorageError} If save fails
   *
   * @example
   * await secureStorage.save(SecureStorageKeys.pin, '123456');
   */
  async save(key: string, value: string, options?: SecureStorageOptions): Promise<void> {
    this.validateKey(key);
    this.validateValue(value);

    try {
      const keychainOptions = getKeychainOptions(key, options, this.namespace);

      const saved = await Keychain.setGenericPassword(key, value, keychainOptions);
      if (!saved) throw new Error('Secure storage write was not confirmed');

      this.log(`Saved key: ${key}`);
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes('authentication')) {
          throw new StorageError(
            StorageErrorType.BIOMETRIC_FAILED,
            'Biometric authentication failed',
            error,
          );
        }
        if (error.message.includes('cancel')) {
          throw new StorageError(
            StorageErrorType.USER_CANCELLED,
            'User cancelled operation',
            error,
          );
        }
      }

      this.logError(`Failed to save key: ${key}`, error);
      throw new StorageError(StorageErrorType.WRITE_ERROR, `Failed to save key: ${key}`, error);
    }
  }

  /**
   * Get a value from secure storage
   *
   * @returns The stored value, or null if not found
   * @throws {StorageError} If read fails (but not if key doesn't exist)
   *
   * @example
   * const pin = await secureStorage.get(SecureStorageKeys.pin);
   * if (pin === null) {
   *   console.log('No PIN set');
   * }
   */
  async get(key: string, options?: SecureStorageOptions): Promise<string | null> {
    this.validateKey(key);

    try {
      const keychainOptions = getReadOptions(key, options, this.namespace);
      const credentials = await Keychain.getGenericPassword(keychainOptions);

      if (!credentials) {
        this.log(`Key not found: ${key}`);
        return null;
      }

      this.log(`Retrieved key: ${key}`);
      return credentials.password;
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes('authentication')) {
          throw new StorageError(
            StorageErrorType.BIOMETRIC_FAILED,
            'Biometric authentication failed',
            error,
          );
        }
        if (error.message.includes('cancel')) {
          throw new StorageError(
            StorageErrorType.USER_CANCELLED,
            'User cancelled operation',
            error,
          );
        }
        if (error.message.includes('not found')) {
          // Key doesn't exist - this is expected, return null
          return null;
        }
      }

      this.logError(`Failed to read key: ${key}`, error);
      throw new StorageError(StorageErrorType.READ_ERROR, `Failed to read key: ${key}`, error);
    }
  }

  async delete(key: string): Promise<void> {
    this.validateKey(key);

    try {
      const keychainOptions = getKeychainOptions(key, undefined, this.namespace);
      const deleted = await Keychain.resetGenericPassword(keychainOptions);
      if (!deleted && (await Keychain.hasGenericPassword(keychainOptions)))
        throw new Error('Secure storage deletion was not confirmed');

      this.log(`Deleted key: ${key}`);
    } catch (error) {
      this.logError(`Failed to delete key: ${key}`, error);
      throw new StorageError(StorageErrorType.DELETE_ERROR, `Failed to delete key: ${key}`, error);
    }
  }

  forPlugin(pluginId: string) {
    if (!/^[a-z0-9]+$/.test(pluginId) || pluginId === 'app')
      throw new StorageError(StorageErrorType.INVALID_DATA, 'Invalid plugin storage scope');
    const scope = (walletId: string) => {
      this.validateKey(walletId);
      // Retain the existing v2 namespace so issued order credentials stay readable.
      return new SecureStorageService(
        `com.aquawallet.${pluginId}.v2.${encodeURIComponent(walletId).replaceAll('.', '%2E')}`,
      );
    };
    const scopedKey = (key: string) => {
      this.validateKey(key);
      return encodeURIComponent(key);
    };
    return {
      get: async (walletId: string, key: string): Promise<string | null> =>
        scope(walletId).get(scopedKey(key)),
      save: async (walletId: string, key: string, value: string): Promise<void> =>
        scope(walletId).save(scopedKey(key), value),
      delete: async (walletId: string, key: string): Promise<void> =>
        scope(walletId).delete(scopedKey(key)),
    };
  }

  async deletePluginWalletData(walletId: string): Promise<void> {
    this.validateKey(walletId);
    const walletScope = encodeURIComponent(walletId).replaceAll('.', '%2E');
    try {
      const services = await Keychain.getAllGenericPasswordServices({ skipUIAuth: true });
      for (const service of services) {
        const parts = service.split('.');
        if (
          parts.length < 6 ||
          parts[0] !== 'com' ||
          parts[1] !== 'aquawallet' ||
          !/^[a-z0-9]+$/.test(parts[2]) ||
          parts[2] === 'app' ||
          parts[3] !== 'v2' ||
          parts[4] !== walletScope
        )
          continue;
        const namespace = parts.slice(0, 5).join('.');
        await new SecureStorageService(namespace).delete(parts.slice(5).join('.'));
      }
    } catch (error) {
      throw new StorageError(
        StorageErrorType.DELETE_ERROR,
        'Plugin secure storage cleanup failed',
        error,
      );
    }
  }

  async has(key: string): Promise<boolean> {
    try {
      const value = await this.get(key);
      return value !== null;
    } catch (_error) {
      // If read fails, assume key doesn't exist
      return false;
    }
  }

  /**
   * Delete all secure storage data for known keys
   *
   * CRITICAL: Use with extreme caution - this will delete all mnemonics!
   * This does NOT delete wallet mnemonic keys automatically - you must
   * provide wallet IDs to delete.
   *
   * @throws {StorageError} If delete fails
   *
   * @example
   * // Delete all known keys except wallet mnemonics
   * await secureStorage.deleteAll();
   *
   * // Delete all including specific wallet mnemonics
   * await secureStorage.deleteAll(['a1b2c3d4', 'f5e6d7c8']);
   */
  async deleteAll(walletIds?: string[]): Promise<void> {
    try {
      // Get all non-function keys from SecureStorageKeys
      const staticKeys = Object.values(SecureStorageKeys).filter(
        key => typeof key === 'string',
      ) as string[];

      const walletKeys = walletIds ? walletIds.map(id => SecureStorageKeys.walletMnemonic(id)) : [];

      const allKeys = [...staticKeys, ...walletKeys];

      // Delete all keys (ignore errors for non-existent keys)
      const results = await Promise.allSettled(allKeys.map(key => this.delete(key)));

      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          this.logError(`Failed to delete key: ${allKeys[index]}`, result.reason);
        }
      });

      this.log('Deleted all secure storage data');
    } catch (error) {
      this.logError('Failed to delete all secure storage data', error);
      throw new StorageError(
        StorageErrorType.DELETE_ERROR,
        'Failed to delete all secure storage data',
        error,
      );
    }
  }

  async getMultiple(keys: string[]): Promise<Record<string, string | null>> {
    const results: Record<string, string | null> = {};

    const values = await Promise.all(keys.map(key => this.get(key).catch(() => null)));

    keys.forEach((key, index) => {
      results[key] = values[index];
    });

    return results;
  }

  async saveMultiple(entries: Record<string, string>): Promise<void> {
    await Promise.all(Object.entries(entries).map(([key, value]) => this.save(key, value)));
  }

  async deleteMultiple(keys: string[]): Promise<void> {
    await Promise.all(keys.map(key => this.delete(key)));
  }

  /**
   * Clear sensitive data from memory
   *
   * This is a no-op in JavaScript (garbage collection is automatic),
   * but kept for API consistency and future enhancement.
   */
  clearMemory(): void {
    this.log('Memory clear requested (handled by GC)');
  }
}

export const secureStorage = SecureStorageService.getInstance();
