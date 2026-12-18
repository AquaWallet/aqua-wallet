import type { SamRockRail } from '../samrock/samRockLink';

export interface StoredMoonCardStats {
  cards_count?: number;
  cards_today?: number;
  cards_this_month?: number;
}

/**
 * JAN3 user profile persisted in wallet metadata.
 * Storage-owned type — decoupled from API response types.
 * Field names use snake_case to match serialized JSON.
 */
export interface StoredProfile {
  id: string;
  email: string;
  moon_stats?: StoredMoonCardStats;
  last_login?: string | null;
  is_superuser: boolean;
  is_staff: boolean;
  is_active: boolean;
  date_joined: string;
  groups: number[];
  user_permissions: number[];
  ln_username?: string;
  fingerprint?: string;
  new_addresses_needed: number;
}

/**
 * JAN3 auth tokens persisted in wallet metadata.
 * Storage-owned type — decoupled from API response types.
 */
export interface StoredAuthToken {
  access: string;
  refresh: string;
}

/**
 * A BTCPay Server (SamRock) setup that was sent from this wallet: the store may pay into it.
 * Holds no URL, OTP or store id.
 */
export interface SamRockLinkRecord {
  /** Canonical host[:port] */
  host: string;
  rails: SamRockRail[];
  /** ISO8601 */
  linkedAt: string;
}

/**
 * Wallet metadata stored in secure storage (as JSON)
 * This contains wallet information but NOT the mnemonic itself
 */
export interface StoredWallet {
  /** Unique wallet ID (BIP32 fingerprint - 8-character hex) */
  id: string;

  name: string;

  /** Wallet creation timestamp (ISO8601) */
  createdAt: string;

  description?: string;

  profileResponse?: StoredProfile;

  /** Newest last, one per host, capped at SAMROCK_LINKS_MAX */
  samRockLinks?: SamRockLinkRecord[];

  /** Set when a flow created the wallet for one purpose, before that flow has linked it */
  createdFor?: 'samrock';

  // NOTE: authToken is intentionally NOT stored on StoredWallet, to avoid a
  // redundant copy of sensitive data — it lives only in its own secure storage
  // key (jan3_auth_token_{walletId}).
  // authToken?: StoredAuthToken;
}

export interface PinState {
  /** Failed PIN attempts (0-10) */
  failedAttempts: number;

  /** Timestamp when PIN was locked (ISO8601, null if not locked) */
  lockedAt: string | null;

  isLocked: boolean;

  /** Remaining lock duration (0 if not locked) */
  remainingLockSeconds: number;
}

export const PIN_CONFIG = {
  MAX_FAILED_ATTEMPTS: 10,

  // The last step repeats.
  LOCKOUT_DURATIONS_MS: [3 * 60 * 1000, 15 * 60 * 1000, 60 * 60 * 1000],

  PIN_LENGTH: 6,

  PIN_REGEX: /^\d{6}$/,
} as const;

export enum BiometricType {
  FACE_ID = 'FaceID',
  TOUCH_ID = 'TouchID',
  FINGERPRINT = 'Fingerprint',
  FACE = 'Face',
  IRIS = 'Iris',
  OPTIC_ID = 'OpticID',
  NONE = 'None',
}

export interface BiometricState {
  type: BiometricType;

  /** Whether device has biometric hardware (always true on mobile) */
  isDeviceSupported: boolean;

  /** True only when hardware is present AND enrolled */
  isAvailable: boolean;

  isEnrolled: boolean;

  isEnabled: boolean;
}

export enum StorageErrorType {
  NOT_FOUND = 'NOT_FOUND',

  READ_ERROR = 'READ_ERROR',

  WRITE_ERROR = 'WRITE_ERROR',

  DELETE_ERROR = 'DELETE_ERROR',

  INVALID_DATA = 'INVALID_DATA',

  JSON_ERROR = 'JSON_ERROR',

  BIOMETRIC_FAILED = 'BIOMETRIC_FAILED',

  DEVICE_LOCKED = 'DEVICE_LOCKED',

  QUOTA_EXCEEDED = 'QUOTA_EXCEEDED',

  USER_CANCELLED = 'USER_CANCELLED',

  UNKNOWN = 'UNKNOWN',
}

export class StorageError extends Error {
  constructor(
    public readonly type: StorageErrorType,
    message: string,
    public readonly originalError?: unknown,
  ) {
    super(message);
    this.name = 'StorageError';

    // Maintain proper stack trace (only available in V8 engines)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, StorageError);
    }
  }

  get isExpected(): boolean {
    return [
      StorageErrorType.NOT_FOUND,
      StorageErrorType.BIOMETRIC_FAILED,
      StorageErrorType.USER_CANCELLED,
    ].includes(this.type);
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      type: this.type,
      message: this.message,
      isExpected: this.isExpected,
      // Don't include stack trace in production
      ...((__DEV__ ?? false) && { stack: this.stack }),
    };
  }
}

export type StorageResult<T> = { success: true; data: T } | { success: false; error: StorageError };

export enum KeychainAccessibility {
  /** Recommended for wallet data */
  WHEN_UNLOCKED = 'WHEN_UNLOCKED',

  /** Same as WHEN_UNLOCKED, but also excluded from backups */
  WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',

  /** Less secure than WHEN_UNLOCKED, but more convenient */
  AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK',

  /** Least secure — not recommended */
  ALWAYS = 'ALWAYS',
}

export interface SecureStorageOptions {
  accessibility?: KeychainAccessibility;

  requireBiometric?: boolean;

  biometricPrompt?: string;
}

export const DEFAULT_SECURE_STORAGE_OPTIONS: SecureStorageOptions = {
  accessibility: KeychainAccessibility.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  requireBiometric: false,
} as const;
