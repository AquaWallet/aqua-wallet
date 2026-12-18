import * as Keychain from 'react-native-keychain';
import { secureStorage } from '../../src/services/storage/SecureStorageService';
import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';
import {
  DEFAULT_SECURE_STORAGE_OPTIONS,
  KeychainAccessibility,
  PIN_CONFIG,
} from '../../src/services/storage/types';
import { LN_SWAP_SECRET_KEY_PREFIXES } from '../../src/services/swap/lightning/lnSwapSecretKeys';
import { VALID_BIP39_MNEMONICS } from '../kit/vectors/mnemonics';

const WALLET_ID = 'abcd1234';

// Literals, not a snapshot: `jest -u` would rewrite a snapshot to whatever a rename left in src.
describe('secure storage contract', () => {
  it('keeps every key name that installed apps have already written', () => {
    const secureStorageKeys = Object.fromEntries(
      Object.entries(SecureStorageKeys).map(([name, key]) => [
        name,
        typeof key === 'function' ? key(WALLET_ID) : key,
      ]),
    );
    expect({ secureStorageKeys, lnSwapSecretPrefixes: LN_SWAP_SECRET_KEY_PREFIXES }).toEqual({
      secureStorageKeys: {
        walletMnemonic: 'wallet_mnemonic_abcd1234',
        pin: 'pin',
        pinFailedAttempts: 'pin_failed_attempts',
        pinLockedAt: 'pin_locked_at',
        pinLockedAtBootMs: 'pin_locked_at_boot_ms',
        currentWalletId: 'current_wallet_id',
        storedWalletsList: 'stored_wallets_list',
        salt: 'salt',
        biometricEnabled: 'biometric_enabled',
        jan3AuthToken: 'jan3_auth_token_abcd1234',
        giftCardTbcTokens: 'giftcard_tbc_tokens_abcd1234',
      },
      lnSwapSecretPrefixes: {
        submarineKeypair: 'boltzNormalPrivateKey_',
        submarinePreimage: 'boltzNormalPreImage_',
        reverseKeypair: 'boltzReversePrivateKey_',
        reversePreimage: 'boltzReversePreImage_',
      },
    });
  });

  it('stores the mnemonic under the keychain service installed apps already keep it in', async () => {
    const mnemonic = VALID_BIP39_MNEMONICS[0].value;
    await secureStorage.save(SecureStorageKeys.walletMnemonic(WALLET_ID), mnemonic);

    const entry = await Keychain.getGenericPassword({
      service: 'com.aquawallet.app.wallet_mnemonic_abcd1234',
    });
    expect(entry && entry.password).toBe(mnemonic);
  });

  it('locks the PIN for 3 min, 15 min, then 1 h per ten failed six-digit attempts', () => {
    expect(PIN_CONFIG).toEqual({
      MAX_FAILED_ATTEMPTS: 10,
      LOCKOUT_DURATIONS_MS: [180_000, 900_000, 3_600_000],
      PIN_LENGTH: 6,
      PIN_REGEX: /^\d{6}$/,
    });
  });

  it('keeps secrets on this device only and readable without biometrics by default', () => {
    expect(DEFAULT_SECURE_STORAGE_OPTIONS).toEqual({
      accessibility: KeychainAccessibility.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      requireBiometric: false,
    });
  });
});
