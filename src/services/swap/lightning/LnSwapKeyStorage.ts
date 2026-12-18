/**
 * Lightning swap key storage
 *
 * Secure storage for Lightning swap private keys and preimages.
 * Uses SecureStorageService to store cryptographic material in the platform's
 * secure enclave (iOS Keychain / Android Keystore).
 *
 * Keys derive from the wallet mnemonic and a per-swap index (`allocateLnSwapKeyIndex`);
 * the derived keypair is stored here for claim/refund operations.
 *
 * Key naming convention must stay stable for users migrating from the Flutter app:
 * - Private key: "boltzNormalPrivateKey_{boltzId}" or "boltzReversePrivateKey_{boltzId}"
 *   Contains JSON: {"publicKey": "hex", "secretKey": "hex"}
 * - Preimage: "boltzNormalPreImage_{boltzId}" or "boltzReversePreImage_{boltzId}"
 *   Contains JSON: {"value": "hex", "sha256": "hex", "hash160": "hex"}
 *
 * SECURITY NOTES:
 * - Private keys must never be logged, even in debug mode
 * - Preimages should be cleared after successful claim
 * - Keys should be deleted after swap is finalized (completed or refunded)
 */

import { secureStorage } from '../../storage';
import { logger } from '../../../utils/logger';
import type { LnSwapKind } from './LnSwapTypes';
import { LN_SWAP_SECRET_KEY_PREFIXES } from './lnSwapSecretKeys';

const LOG_TAG = 'LnSwapKeyStorage';

// ============================================
// TYPES
// ============================================

export interface KeyPairStorageModel {
  publicKey: string;
  secretKey: string;
}

export interface PreImageStorageModel {
  value: string;
  sha256: string;
  hash160: string;
}

// ============================================
// STORAGE KEY GENERATION
// ============================================

/**
 * Storage key prefixes:
 * - "Normal" = Submarine swap (L-BTC → Lightning): User sends L-BTC, Boltz pays invoice
 * - "Reverse" = Reverse submarine swap (Lightning → L-BTC): User pays invoice, receives L-BTC
 */
const KEY_PREFIXES: Record<LnSwapKind, { keypair: string; preimage: string }> = {
  submarine: {
    keypair: LN_SWAP_SECRET_KEY_PREFIXES.submarineKeypair,
    preimage: LN_SWAP_SECRET_KEY_PREFIXES.submarinePreimage,
  },
  reversesubmarine: {
    keypair: LN_SWAP_SECRET_KEY_PREFIXES.reverseKeypair,
    preimage: LN_SWAP_SECRET_KEY_PREFIXES.reversePreimage,
  },
};

function getKeypairStorageKey(boltzId: string, kind: LnSwapKind): string {
  return `${KEY_PREFIXES[kind].keypair}${boltzId}`;
}

function getPreimageStorageKey(boltzId: string, kind: LnSwapKind): string {
  return `${KEY_PREFIXES[kind].preimage}${boltzId}`;
}

// ============================================
// KEYPAIR STORAGE
// ============================================

export const lnSwapKeyStorage = {
  /**
   * Save keypair for a Lightning swap
   *
   * @param boltzId - The Lightning swap ID
   * @param kind - The swap kind (submarine or reversesubmarine)
   * @param keypair - The keypair with secretKey and publicKey
   */
  async saveKeypair(
    boltzId: string,
    kind: LnSwapKind,
    keypair: KeyPairStorageModel,
  ): Promise<void> {
    const storageKey = getKeypairStorageKey(boltzId, kind);
    const json = JSON.stringify(keypair);
    await secureStorage.save(storageKey, json);
    logger.log(LOG_TAG, `Saved keypair for ${boltzId}`);
  },

  /**
   * Get keypair for a Lightning swap
   *
   * @param boltzId - The Lightning swap ID
   * @param kind - The swap kind
   * @returns The keypair or null if not found
   */
  async getKeypair(boltzId: string, kind: LnSwapKind): Promise<KeyPairStorageModel | null> {
    const storageKey = getKeypairStorageKey(boltzId, kind);
    const json = await secureStorage.get(storageKey);
    if (!json) return null;

    try {
      return JSON.parse(json) as KeyPairStorageModel;
    } catch (error) {
      logger.error(LOG_TAG, `Failed to parse keypair for ${boltzId}`, error);
      return null;
    }
  },

  // ============================================
  // PREIMAGE STORAGE
  // ============================================

  /**
   * Save preimage for a Lightning swap
   *
   * @param boltzId - The Lightning swap ID
   * @param kind - The swap kind
   * @param preimage - The preimage with value, sha256, hash160
   */
  async savePreimage(
    boltzId: string,
    kind: LnSwapKind,
    preimage: PreImageStorageModel,
  ): Promise<void> {
    const storageKey = getPreimageStorageKey(boltzId, kind);
    const json = JSON.stringify(preimage);
    await secureStorage.save(storageKey, json);
    logger.log(LOG_TAG, `Saved preimage for ${boltzId}`);
  },

  /**
   * Get preimage for a Lightning swap
   *
   * @param boltzId - The Lightning swap ID
   * @param kind - The swap kind
   * @returns The preimage or null if not found
   */
  async getPreimage(boltzId: string, kind: LnSwapKind): Promise<PreImageStorageModel | null> {
    const storageKey = getPreimageStorageKey(boltzId, kind);
    const json = await secureStorage.get(storageKey);
    if (!json) return null;

    try {
      return JSON.parse(json) as PreImageStorageModel;
    } catch (error) {
      logger.error(LOG_TAG, `Failed to parse preimage for ${boltzId}`, error);
      return null;
    }
  },

  // ============================================
  // CLEANUP
  // ============================================

  /**
   * Delete all keys associated with a Lightning swap
   * Call this after swap is finalized (completed, refunded, or expired)
   *
   * @param boltzId - The Lightning swap ID
   * @param kind - The swap kind
   */
  async deleteKeys(boltzId: string, kind: LnSwapKind): Promise<void> {
    const keysToDelete = [
      getKeypairStorageKey(boltzId, kind),
      getPreimageStorageKey(boltzId, kind),
    ];

    for (const key of keysToDelete) {
      try {
        await secureStorage.delete(key);
      } catch (error) {
        // Ignore errors when deleting - key might not exist
        logger.warn(LOG_TAG, `Failed to delete key ${key}`, error);
      }
    }

    logger.log(LOG_TAG, `Deleted keys for ${boltzId}`);
  },

  /**
   * Check if keys exist for a Lightning swap
   *
   * @param boltzId - The Lightning swap ID
   * @param kind - The swap kind
   * @returns True if keypair exists
   */
  async hasKeys(boltzId: string, kind: LnSwapKind): Promise<boolean> {
    const keypair = await this.getKeypair(boltzId, kind);
    return keypair !== null;
  },
};
