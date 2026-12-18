import { SecureStorageKeys } from '../../storage/StorageKeys';
import { PIN_CONFIG } from '../../storage/types';
import type { StoredMoonCardStats, StoredProfile, StoredWallet } from '../../storage/types';
import { mnemonicService } from '../../mnemonic/MnemonicService';
import {
  LN_SWAP_SECRET_KEY_PREFIXES,
  isLnSwapSecretKey,
} from '../../swap/lightning/lnSwapSecretKeys';
import type { SecureCounts, SecureMapperContext, SecureMigrationPlan } from '../types';
import { parseIsoDate } from './dartDate';
import { isRecord } from './jsonValues';

/** Flutter's key names; every name both apps share comes from aqua-neo's own registry. */
export const FLUTTER_SECURE_KEYS = {
  storedWalletsList: SecureStorageKeys.storedWalletsList,
  legacyMnemonic: 'mnemonic',
  currentWalletId: SecureStorageKeys.currentWalletId,
  pin: SecureStorageKeys.pin,
  pinFailedAttempts: SecureStorageKeys.pinFailedAttempts,
  pinLockedAt: SecureStorageKeys.pinLockedAt,
  walletMnemonicPrefix: SecureStorageKeys.walletMnemonic(''),
  jan3TokenPrefix: SecureStorageKeys.jan3AuthToken(''),
} as const;

export const BOLTZ_V0_KEY = /^boltz(Normal)?SecureData_.+$/;
const KEYPAIR_PREFIXES: readonly string[] = [
  LN_SWAP_SECRET_KEY_PREFIXES.submarineKeypair,
  LN_SWAP_SECRET_KEY_PREFIXES.reverseKeypair,
];
const MNEMONIC_WORD_COUNTS = new Set([12, 15, 18, 21, 24]);
const LEGACY_WALLET_NAME = 'Main Wallet';
const FALLBACK_WALLET_NAME = 'Wallet';

interface FlutterWalletEntry {
  id: string;
  name: string;
  createdAt: string;
  description?: string;
  profileResponse?: StoredProfile;
  authToken?: { access: string; refresh: string };
}

type MnemonicShape = 'ok' | 'wordCount' | 'invalid';

function parseJsonRecord(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export const normalizeWhitespace = (phrase: string): string => phrase.trim().split(/\s+/).join(' ');

function mnemonicShape(phrase: string): MnemonicShape {
  const words = phrase.trim().split(/\s+/);
  if (!MNEMONIC_WORD_COUNTS.has(words.length)) return 'wordCount';
  return mnemonicService.validatePhrase(words.join(' ')) ? 'ok' : 'invalid';
}

function normalizeIsoDate(value: unknown, fallback: Date): string {
  const ms = typeof value === 'string' ? parseIsoDate(value) : null;
  return ms === null ? fallback.toISOString() : new Date(ms).toISOString();
}

const numberArray = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((item): item is number => typeof item === 'number') : [];

function parseProfile(raw: unknown): StoredProfile | null {
  if (!isRecord(raw)) return null;
  const { id, email, is_active, date_joined } = raw;
  if (
    typeof id !== 'string' ||
    typeof email !== 'string' ||
    typeof is_active !== 'boolean' ||
    typeof date_joined !== 'string'
  ) {
    return null;
  }
  return {
    id,
    email,
    is_active,
    date_joined,
    is_superuser: raw.is_superuser === true,
    is_staff: raw.is_staff === true,
    groups: numberArray(raw.groups),
    user_permissions: numberArray(raw.user_permissions),
    new_addresses_needed:
      typeof raw.new_addresses_needed === 'number' ? raw.new_addresses_needed : 0,
    ...(typeof raw.last_login === 'string' || raw.last_login === null
      ? { last_login: raw.last_login }
      : {}),
    ...(typeof raw.ln_username === 'string' ? { ln_username: raw.ln_username } : {}),
    ...(typeof raw.fingerprint === 'string' ? { fingerprint: raw.fingerprint } : {}),
    ...(isRecord(raw.moon_stats) ? { moon_stats: raw.moon_stats as StoredMoonCardStats } : {}),
  };
}

function parseAuthToken(raw: unknown): { access: string; refresh: string } | undefined {
  if (!isRecord(raw) || typeof raw.access !== 'string' || typeof raw.refresh !== 'string') {
    return undefined;
  }
  return { access: raw.access, refresh: raw.refresh };
}

const isJan3TokenJson = (value: string): boolean => {
  const parsed = parseJsonRecord(value);
  return parsed !== null && parseAuthToken(parsed) !== undefined;
};

function isBoltzSecretJson(key: string, value: string): boolean {
  const parsed = parseJsonRecord(value);
  if (!parsed) return false;
  const isString = (field: string): boolean => typeof parsed[field] === 'string';
  const nonEmpty = (field: string): boolean => isString(field) && parsed[field] !== '';
  if (KEYPAIR_PREFIXES.some(prefix => key.startsWith(prefix))) {
    return nonEmpty('publicKey') && nonEmpty('secretKey');
  }
  // A submarine swap only learns its preimage once the invoice is paid: boltz-rust serialises
  // `value` as an empty string and rebuilds the preimage from `sha256`, so only the hashes are
  // required there. A reverse swap generates the preimage itself, so its value must be present.
  const valueRequired = !key.startsWith(LN_SWAP_SECRET_KEY_PREFIXES.submarinePreimage);
  return (
    (valueRequired ? nonEmpty('value') : isString('value')) &&
    nonEmpty('sha256') &&
    nonEmpty('hash160')
  );
}

function parseWalletList(
  json: string,
  fallbackDate: Date,
  warnings: string[],
): FlutterWalletEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    parsed = undefined;
  }
  if (!Array.isArray(parsed)) {
    warnings.push('walletListMalformed');
    return [];
  }

  const wallets: FlutterWalletEntry[] = [];
  const seen = new Set<string>();
  parsed.forEach((raw: unknown, index: number) => {
    if (
      !isRecord(raw) ||
      typeof raw.id !== 'string' ||
      !mnemonicService.isValidWalletId(raw.id) ||
      seen.has(raw.id)
    ) {
      warnings.push(`walletEntryInvalid:${index}`);
      return;
    }
    seen.add(raw.id);

    const profile =
      raw.profileResponse === undefined ? undefined : parseProfile(raw.profileResponse);
    if (raw.profileResponse !== undefined && !profile) warnings.push(`profileDropped:${raw.id}`);

    const authToken = parseAuthToken(raw.authToken);
    wallets.push({
      id: raw.id,
      name:
        typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : FALLBACK_WALLET_NAME,
      createdAt: normalizeIsoDate(raw.createdAt, fallbackDate),
      ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
      ...(profile ? { profileResponse: profile } : {}),
      ...(authToken ? { authToken } : {}),
    });
  });
  return wallets;
}

const toStoredWallet = (entry: FlutterWalletEntry): StoredWallet => ({
  id: entry.id,
  name: entry.name,
  createdAt: entry.createdAt,
  ...(entry.description !== undefined ? { description: entry.description } : {}),
  ...(entry.profileResponse ? { profileResponse: entry.profileResponse } : {}),
});

// A counter past the cap still means a lockout; only an unreadable one starts over.
function normalizeAttempts(raw: string | undefined): string {
  if (raw === undefined || !/^\d{1,2}$/.test(raw)) return '0';
  return String(Math.min(Number(raw), PIN_CONFIG.MAX_FAILED_ATTEMPTS));
}

/** Id of the `wallet_mnemonic_<id>` entry holding the same phrase, or null. Case counts: a different seed. */
function storedPhraseOwner(entries: Record<string, string>, phrase: string): string | null {
  const wanted = normalizeWhitespace(phrase);
  for (const [key, value] of Object.entries(entries)) {
    if (
      key.startsWith(FLUTTER_SECURE_KEYS.walletMnemonicPrefix) &&
      normalizeWhitespace(value) === wanted
    ) {
      return key.slice(FLUTTER_SECURE_KEYS.walletMnemonicPrefix.length);
    }
  }
  return null;
}

/**
 * The legacy phrase that still needs an id, whitespace-normalised so the derivation accepts it,
 * or null when there is none or a stored `wallet_mnemonic_*` entry already holds the same phrase.
 */
export function findLegacyMnemonic(entries: Record<string, string>): string | null {
  const phrase = entries[FLUTTER_SECURE_KEYS.legacyMnemonic];
  if (phrase === undefined || storedPhraseOwner(entries, phrase) !== null) return null;
  return normalizeWhitespace(phrase);
}

export function mapSecureEntries(
  rawEntries: Record<string, string>,
  context: SecureMapperContext,
): SecureMigrationPlan {
  const warnings: string[] = [];
  const counts: SecureCounts = {
    wallets: 0,
    mnemonics: 0,
    orphanMnemonics: 0,
    legacyMnemonic: 0,
    pin: 0,
    jan3Tokens: 0,
    boltzSecrets: 0,
    skipped: 0,
    ignored: 0,
  };
  const secrets: Record<string, string> = {};
  const index: Record<string, string> = {};
  // An empty value cannot be a seed, a token or a PIN, and the Android keychain rejects an empty
  // save outright, which would abort the whole run; it is treated as absent.
  const entries: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawEntries)) {
    if (value === '') {
      warnings.push(`emptyValue:${key}`);
      counts.skipped++;
    } else {
      entries[key] = value;
    }
  }
  const consumed = new Set<string>();
  const take = (key: string): string | undefined => {
    consumed.add(key);
    return entries[key];
  };

  const listJson = take(FLUTTER_SECURE_KEYS.storedWalletsList);
  const flutterWallets =
    listJson === undefined ? [] : parseWalletList(listJson, context.now(), warnings);

  const presentIds = new Set(context.existingWallets.map(w => w.id));
  const merged: StoredWallet[] = [...context.existingWallets];
  const migratedIds: string[] = [];
  const invalidIds = new Set<string>();

  for (const wallet of flutterWallets) {
    const mnemonicKey = SecureStorageKeys.walletMnemonic(wallet.id);
    const phrase = take(mnemonicKey);
    if (phrase === undefined) {
      warnings.push(`walletMissingMnemonic:${wallet.id}`);
      counts.skipped++;
      continue;
    }
    secrets[mnemonicKey] = phrase;
    counts.mnemonics++;

    const shape = mnemonicShape(phrase);
    if (shape === 'wordCount') {
      warnings.push(`mnemonicWordCount:${wallet.id}`);
      continue;
    }
    if (shape === 'invalid') {
      warnings.push(`mnemonicInvalid:${wallet.id}`);
      invalidIds.add(wallet.id);
    }

    migratedIds.push(wallet.id);
    if (presentIds.has(wallet.id)) {
      warnings.push(`walletAlreadyPresent:${wallet.id}`);
    } else {
      merged.push(toStoredWallet(wallet));
      presentIds.add(wallet.id);
      counts.wallets++;
    }

    // The per-wallet key is what Flutter's token manager reads; the copy on the list entry is stale.
    const tokenKey = SecureStorageKeys.jan3AuthToken(wallet.id);
    const storedToken = take(tokenKey);
    if (storedToken !== undefined) {
      if (isJan3TokenJson(storedToken)) {
        secrets[tokenKey] = storedToken;
        counts.jan3Tokens++;
      } else {
        warnings.push(`jan3TokenMalformed:${wallet.id}`);
        counts.skipped++;
      }
    } else if (wallet.authToken) {
      secrets[tokenKey] = JSON.stringify(wallet.authToken);
      counts.jan3Tokens++;
    }
  }

  const legacyRaw = take(FLUTTER_SECURE_KEYS.legacyMnemonic);
  if (legacyRaw !== undefined) {
    const legacyPhrase = normalizeWhitespace(legacyRaw);
    const owner = storedPhraseOwner(entries, legacyPhrase);
    const legacyId = context.legacyWalletId;
    if (owner !== null) {
      warnings.push(`legacyMnemonicDuplicate:${owner}`);
    } else if (legacyId === undefined) {
      // No id could be derived: the phrase stays under Flutter's own key so the seed is never lost.
      secrets[FLUTTER_SECURE_KEYS.legacyMnemonic] = legacyRaw;
      counts.mnemonics++;
      counts.orphanMnemonics++;
      warnings.push('legacyMnemonicNoId');
    } else if (entries[SecureStorageKeys.walletMnemonic(legacyId)] !== undefined) {
      // Flutter holds this id under another phrase, listed or not: keep the bytes, list nothing twice.
      secrets[FLUTTER_SECURE_KEYS.legacyMnemonic] = legacyRaw;
      counts.mnemonics++;
      counts.orphanMnemonics++;
      warnings.push(`legacyMnemonicConflict:${legacyId}`);
    } else if (presentIds.has(legacyId)) {
      migratedIds.push(legacyId);
      warnings.push(`walletAlreadyPresent:${legacyId}`);
    } else {
      secrets[SecureStorageKeys.walletMnemonic(legacyId)] = legacyPhrase;
      merged.push({
        id: legacyId,
        name: LEGACY_WALLET_NAME,
        createdAt: context.now().toISOString(),
      });
      presentIds.add(legacyId);
      migratedIds.push(legacyId);
      if (mnemonicShape(legacyPhrase) === 'invalid') {
        warnings.push(`mnemonicInvalid:${legacyId}`);
        invalidIds.add(legacyId);
      }
      counts.mnemonics++;
      counts.legacyMnemonic = 1;
      counts.wallets++;
    }
  }

  const pin = take(FLUTTER_SECURE_KEYS.pin);
  const attempts = take(FLUTTER_SECURE_KEYS.pinFailedAttempts);
  const lockedAt = take(FLUTTER_SECURE_KEYS.pinLockedAt);
  if (pin !== undefined) {
    if (context.existingPin === 'own') {
      warnings.push('pinKept');
    } else if (!PIN_CONFIG.PIN_REGEX.test(pin)) {
      warnings.push('pinMalformed');
      counts.skipped++;
    } else {
      secrets[SecureStorageKeys.pin] = pin;
      secrets[SecureStorageKeys.pinFailedAttempts] = normalizeAttempts(attempts);
      const lockedAtMs = lockedAt === undefined ? null : parseIsoDate(lockedAt);
      if (lockedAtMs !== null) {
        secrets[SecureStorageKeys.pinLockedAt] = new Date(lockedAtMs).toISOString();
      }
      counts.pin = 1;
    }
  }

  const flutterCurrent = take(FLUTTER_SECURE_KEYS.currentWalletId);

  for (const [key, value] of Object.entries(entries)) {
    if (consumed.has(key)) continue;
    if (key.startsWith(FLUTTER_SECURE_KEYS.walletMnemonicPrefix)) {
      // Flutter deleted the wallet but left the key: keep the seed, do not resurrect the wallet.
      secrets[key] = value;
      counts.mnemonics++;
      counts.orphanMnemonics++;
      warnings.push(`orphanMnemonic:${key.slice(FLUTTER_SECURE_KEYS.walletMnemonicPrefix.length)}`);
    } else if (key.startsWith(FLUTTER_SECURE_KEYS.jan3TokenPrefix)) {
      warnings.push(`jan3TokenOrphan:${key.slice(FLUTTER_SECURE_KEYS.jan3TokenPrefix.length)}`);
      counts.skipped++;
    } else if (isLnSwapSecretKey(key)) {
      // Copied even when the JSON looks wrong: the bytes may be the only copy of a swap secret,
      // and a wrong value fails only that swap's claim or refund.
      secrets[key] = value;
      counts.boltzSecrets++;
      if (!isBoltzSecretJson(key, value)) warnings.push(`boltzMalformed:${key}`);
    } else if (BOLTZ_V0_KEY.test(key)) {
      warnings.push(`boltzV0:${key}`);
      counts.skipped++;
    } else {
      counts.ignored++;
    }
  }

  // A current id that names no listed wallet (a delete cut short) is no choice to keep.
  const keepsCurrent =
    context.existingCurrentWalletId !== null &&
    merged.some(wallet => wallet.id === context.existingCurrentWalletId);
  if (!keepsCurrent) {
    // Flutter's own choice stands even for a wallet with a doubtful checksum; the fallback
    // prefers one that will open.
    const current =
      flutterCurrent !== undefined && migratedIds.includes(flutterCurrent)
        ? flutterCurrent
        : migratedIds.find(id => !invalidIds.has(id)) ?? migratedIds[0] ?? merged[0]?.id;
    if (current !== undefined) index[SecureStorageKeys.currentWalletId] = current;
    if (flutterCurrent !== undefined && current !== flutterCurrent) {
      warnings.push(
        mnemonicService.isValidWalletId(flutterCurrent)
          ? `currentWalletReplaced:${flutterCurrent}`
          : 'currentWalletReplaced',
      );
    }
  }

  if (merged.length !== context.existingWallets.length) {
    index[SecureStorageKeys.storedWalletsList] = JSON.stringify(merged);
  }

  return { secrets, index, walletIds: migratedIds, counts, warnings };
}
