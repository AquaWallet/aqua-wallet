import {
  BOLTZ_V0_KEY,
  FLUTTER_SECURE_KEYS,
  normalizeWhitespace,
} from '../mappers/secureStorageMapper';
import { parseIsoDate } from '../mappers/dartDate';
import { isRecord } from '../mappers/jsonValues';
import { LN_SWAP_SECRET_KEY_PREFIXES } from '../../swap/lightning/lnSwapSecretKeys';

export type SecureKeyKind =
  | 'walletList'
  | 'currentWalletId'
  | 'mnemonic'
  | 'legacyMnemonic'
  | 'pin'
  | 'pinAttempts'
  | 'pinLockedAt'
  | 'jan3Token'
  | 'boltzKeypair'
  | 'boltzPreimage'
  | 'boltzV0'
  | 'notMigrated';

export type SecureKeyComparison = 'identical' | 'differs' | 'absent' | 'notApplicable';

export interface SecureKeyDetailInput {
  flutterKey: string;
  flutterValue: string;
  /** The aqua-neo key the value was written under; null when nothing maps to aqua-neo. */
  aquaNeoKey: string | null;
  aquaNeoValue: string | null;
  /** aqua-neo's wallet list in its own order, for names and the order comparison. */
  aquaNeoWallets: ReadonlyArray<{ id: string; name: string }>;
}

/** Everything here is safe to show and to paste into a bug report: no value of a secret. */
export interface SecureKeyDetail {
  flutterKey: string;
  aquaNeoKey: string | null;
  kind: SecureKeyKind;
  facts: string[];
  comparison: SecureKeyComparison;
  /** Set for seed phrases: the wallet id the phrase is stored under in aqua-neo. */
  walletId?: string;
}

const { submarineKeypair, reverseKeypair, submarinePreimage, reversePreimage } =
  LN_SWAP_SECRET_KEY_PREFIXES;

const hasSuffix = (key: string, prefix: string): boolean =>
  key.startsWith(prefix) && key.length > prefix.length;

export function classifySecureKey(key: string): SecureKeyKind {
  if (key === FLUTTER_SECURE_KEYS.storedWalletsList) return 'walletList';
  if (key === FLUTTER_SECURE_KEYS.currentWalletId) return 'currentWalletId';
  if (key === FLUTTER_SECURE_KEYS.legacyMnemonic) return 'legacyMnemonic';
  if (hasSuffix(key, FLUTTER_SECURE_KEYS.walletMnemonicPrefix)) return 'mnemonic';
  if (key === FLUTTER_SECURE_KEYS.pin) return 'pin';
  if (key === FLUTTER_SECURE_KEYS.pinFailedAttempts) return 'pinAttempts';
  if (key === FLUTTER_SECURE_KEYS.pinLockedAt) return 'pinLockedAt';
  if (hasSuffix(key, FLUTTER_SECURE_KEYS.jan3TokenPrefix)) return 'jan3Token';
  if (BOLTZ_V0_KEY.test(key)) return 'boltzV0';
  if (hasSuffix(key, submarineKeypair) || hasSuffix(key, reverseKeypair)) return 'boltzKeypair';
  if (hasSuffix(key, submarinePreimage) || hasSuffix(key, reversePreimage)) return 'boltzPreimage';
  return 'notMigrated';
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

const nonEmptyString = (record: Record<string, unknown>, field: string): boolean =>
  typeof record[field] === 'string' && record[field] !== '';

const wordCount = (phrase: string): number =>
  normalizeWhitespace(phrase).split(' ').filter(Boolean).length;

const compareValues = (flutter: string, aquaNeo: string | null): SecureKeyComparison =>
  aquaNeo === null ? 'absent' : flutter === aquaNeo ? 'identical' : 'differs';

function parseWalletEntries(json: string): Array<{ id: string; name: string }> | null {
  const parsed = parseJson(json);
  if (!Array.isArray(parsed)) return null;
  return parsed.flatMap(entry =>
    isRecord(entry) && typeof entry.id === 'string'
      ? [{ id: entry.id, name: typeof entry.name === 'string' ? entry.name : '' }]
      : [],
  );
}

const describeWallet = (wallet: { id: string; name: string }): string =>
  `${wallet.name} ${wallet.id}`.trim();

function describeWalletList(
  input: SecureKeyDetailInput,
): Pick<SecureKeyDetail, 'facts' | 'comparison'> {
  const flutter = parseWalletEntries(input.flutterValue);
  if (flutter === null) {
    return {
      facts: ['wallet list unreadable'],
      comparison: input.aquaNeoValue === null ? 'absent' : 'differs',
    };
  }
  const aquaNeoIds = input.aquaNeoWallets.map(wallet => wallet.id);
  const facts = [
    `${flutter.length} wallet${flutter.length === 1 ? '' : 's'}`,
    ...flutter.map(
      (wallet, index) =>
        `${index + 1}. ${describeWallet(wallet)}${
          aquaNeoIds.includes(wallet.id) ? '' : ' - not in aqua-neo'
        }`,
    ),
  ];
  const sameOrder = flutter.map(wallet => wallet.id).join(' ') === aquaNeoIds.join(' ');
  if (!sameOrder) {
    facts.push(
      `aqua-neo order: ${
        input.aquaNeoWallets.length > 0
          ? input.aquaNeoWallets.map(describeWallet).join(', ')
          : 'none'
      }`,
    );
  }
  return {
    facts,
    comparison: input.aquaNeoValue === null ? 'absent' : sameOrder ? 'identical' : 'differs',
  };
}

function describeCurrentWallet(
  input: SecureKeyDetailInput,
): Pick<SecureKeyDetail, 'facts' | 'comparison'> {
  const nameOf = (id: string): string =>
    input.aquaNeoWallets.find(wallet => wallet.id === id)?.name ?? '';
  return {
    facts: [
      `Flutter: ${input.flutterValue} ${nameOf(input.flutterValue)}`.trimEnd(),
      input.aquaNeoValue === null
        ? 'aqua-neo: none'
        : `aqua-neo: ${input.aquaNeoValue} ${nameOf(input.aquaNeoValue)}`.trimEnd(),
    ],
    comparison: compareValues(input.flutterValue, input.aquaNeoValue),
  };
}

function describeLockedAt(
  input: SecureKeyDetailInput,
): Pick<SecureKeyDetail, 'facts' | 'comparison'> {
  const facts = [`value ${input.flutterValue}`];
  const flutterMs = parseIsoDate(input.flutterValue);
  const aquaNeoMs = input.aquaNeoValue === null ? null : parseIsoDate(input.aquaNeoValue);
  return {
    facts,
    comparison: flutterMs !== null && flutterMs === aquaNeoMs ? 'identical' : 'differs',
  };
}

function describeBoltzShape(kind: 'boltzKeypair' | 'boltzPreimage', value: string): string {
  const record = parseJson(value);
  if (!isRecord(record)) return 'malformed JSON';
  if (kind === 'boltzKeypair') {
    const hexLength = (field: string): string => {
      const raw = record[field];
      return typeof raw === 'string' && /^[0-9a-f]+$/i.test(raw) ? `${raw.length} hex` : 'not hex';
    };
    return `publicKey ${hexLength('publicKey')}, secretKey ${hexLength('secretKey')}`;
  }
  const hashes =
    nonEmptyString(record, 'sha256') && nonEmptyString(record, 'hash160')
      ? 'sha256 and hash160 present'
      : `sha256 ${nonEmptyString(record, 'sha256') ? 'present' : 'missing'}, hash160 ${
          nonEmptyString(record, 'hash160') ? 'present' : 'missing'
        }`;
  return `${hashes}, value ${nonEmptyString(record, 'value') ? 'present' : 'empty'}`;
}

function describeBoltz(
  kind: 'boltzKeypair' | 'boltzPreimage',
  input: SecureKeyDetailInput,
): Pick<SecureKeyDetail, 'facts' | 'comparison'> {
  const prefix = [submarineKeypair, reverseKeypair, submarinePreimage, reversePreimage].find(
    candidate => input.flutterKey.startsWith(candidate),
  );
  const swapKind =
    prefix === submarineKeypair || prefix === submarinePreimage ? 'submarine' : 'reverse';
  return {
    facts: [
      `swap ${input.flutterKey.slice(prefix?.length ?? 0)}`,
      swapKind,
      describeBoltzShape(kind, input.flutterValue),
    ],
    comparison: compareValues(input.flutterValue, input.aquaNeoValue),
  };
}

export function describeSecureKey(input: SecureKeyDetailInput): SecureKeyDetail {
  const kind = classifySecureKey(input.flutterKey);
  const base = { flutterKey: input.flutterKey, aquaNeoKey: input.aquaNeoKey, kind };
  switch (kind) {
    case 'walletList':
      return { ...base, ...describeWalletList(input) };
    case 'currentWalletId':
      return { ...base, ...describeCurrentWallet(input) };
    case 'mnemonic':
      return {
        ...base,
        walletId: input.flutterKey.slice(FLUTTER_SECURE_KEYS.walletMnemonicPrefix.length),
        facts: [`${wordCount(input.flutterValue)} words`],
        comparison: compareValues(input.flutterValue, input.aquaNeoValue),
      };
    case 'legacyMnemonic': {
      const words = `${wordCount(input.flutterValue)} words`;
      if (input.aquaNeoKey === null) {
        return { ...base, facts: [words, 'id could not be derived'], comparison: 'notApplicable' };
      }
      const walletId = input.aquaNeoKey.slice(FLUTTER_SECURE_KEYS.walletMnemonicPrefix.length);
      return {
        ...base,
        walletId,
        facts: [words, `derived id ${walletId}`],
        comparison: compareValues(normalizeWhitespace(input.flutterValue), input.aquaNeoValue),
      };
    }
    case 'pin':
      // Never compared: with a passcode of their own choosing in aqua-neo, an "identical" here
      // would let anyone holding the phone guess Flutter's passcode with no attempt limit.
      return {
        ...base,
        facts: [
          /^\d+$/.test(input.flutterValue)
            ? `${input.flutterValue.length} digits`
            : 'not a digit string',
          input.aquaNeoValue === null ? 'aqua-neo: no passcode' : 'aqua-neo: passcode set',
        ],
        comparison: 'notApplicable',
      };
    case 'pinAttempts':
    case 'pinLockedAt': {
      // aqua-neo deletes both on a successful unlock, so their absence after the tester signed
      // in is the app's own doing, not a migration gap.
      if (input.aquaNeoValue === null) {
        return {
          ...base,
          facts: [`value ${input.flutterValue}`, 'aqua-neo clears it after a successful unlock'],
          comparison: 'notApplicable',
        };
      }
      return kind === 'pinLockedAt'
        ? { ...base, ...describeLockedAt(input) }
        : {
            ...base,
            facts: [`value ${input.flutterValue}`],
            comparison: compareValues(input.flutterValue, input.aquaNeoValue),
          };
    }
    case 'jan3Token': {
      const record = parseJson(input.flutterValue);
      const wellFormed =
        isRecord(record) && nonEmptyString(record, 'access') && nonEmptyString(record, 'refresh');
      return {
        ...base,
        facts: [wellFormed ? 'access and refresh present' : 'malformed token JSON'],
        comparison: compareValues(input.flutterValue, input.aquaNeoValue),
      };
    }
    case 'boltzKeypair':
    case 'boltzPreimage':
      return { ...base, ...describeBoltz(kind, input) };
    case 'boltzV0':
      return {
        ...base,
        aquaNeoKey: null,
        facts: ['v0 swap data, not migrated'],
        comparison: 'notApplicable',
      };
    case 'notMigrated':
      return {
        ...base,
        aquaNeoKey: null,
        facts: ['not migrated by design'],
        comparison: 'notApplicable',
      };
  }
}
