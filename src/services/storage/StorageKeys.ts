/**
 * CRITICAL SECURITY RULES:
 * - Never change these key strings/patterns — a changed value orphans data already
 *   persisted under the old key for existing installs
 * - Never log the values stored under these keys
 * - SecureStorageKeys are persisted in SecureStorage (Keychain/Keystore, via SecureStorageService)
 */

export const SecureStorageKeys = {
  walletMnemonic: (walletId: string): string => `wallet_mnemonic_${walletId}`,

  /** 6 digits; shared across all wallets */
  pin: 'pin' as const,

  /** Kept across lockouts; cleared by a correct, changed or removed PIN */
  pinFailedAttempts: 'pin_failed_attempts' as const,

  /**
   * ISO8601 timestamp when PIN was locked due to failed attempts
   * Null if not locked
   */
  pinLockedAt: 'pin_locked_at' as const,

  /** Boot-clock ms when the lockout started (see bootClock.ts); immune to wall-clock changes */
  pinLockedAtBootMs: 'pin_locked_at_boot_ms' as const,

  /**
   * BIP32 fingerprint - 8-char hex
   *
   * @example 'a1b2c3d4'
   */
  currentWalletId: 'current_wallet_id' as const,

  /**
   * JSON array of wallet metadata (NOT mnemonics)
   *
   * @example
   * [{
   *   id: "a1b2c3d4",
   *   name: "My Wallet",
   *   createdAt: "2024-01-01T00:00:00.000Z",
   *   description: "Primary wallet"
   * }]
   */
  storedWalletsList: 'stored_wallets_list' as const,

  /**
   * Encryption salt for AES-GCM
   * Generated once per installation
   */
  salt: 'salt' as const,

  /** Stored securely to prevent tampering */
  biometricEnabled: 'biometric_enabled' as const,

  /**
   * JAN3 auth tokens (access + refresh JWT) per wallet
   *
   * @param walletId - Wallet fingerprint (8-character hex)
   */
  jan3AuthToken: (walletId: string): string => `jan3_auth_token_${walletId}`,

  /**
   * TBC gift-card anonymous account tokens per wallet. Scoped per wallet (AQUA is
   * multi-wallet) — never a single global/device key.
   *
   * @param walletId - Wallet fingerprint (8-character hex)
   * @returns Storage key for the wallet's TBC tokens
   */
  giftCardTbcTokens: (walletId: string): string => `giftcard_tbc_tokens_${walletId}`,
} as const;

/**
 * Type helpers for type-safe key access
 */
export type SecureStorageKey =
  | (typeof SecureStorageKeys)[keyof Omit<
      typeof SecureStorageKeys,
      'walletMnemonic' | 'jan3AuthToken' | 'giftCardTbcTokens'
    >]
  | ReturnType<typeof SecureStorageKeys.walletMnemonic>
  | ReturnType<typeof SecureStorageKeys.jan3AuthToken>
  | ReturnType<typeof SecureStorageKeys.giftCardTbcTokens>;
