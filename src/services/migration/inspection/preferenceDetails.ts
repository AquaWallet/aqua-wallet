import { FLUTTER_PREF_KEYS, PLATFORM_LOCALE_SOURCE } from '../mappers/preferencesMapper';
import { SecureStorageKeys } from '../../storage/StorageKeys';
import { FEATURE_FLAG_PREFIX } from '../../settings/keys';
import type { StoredSettings } from '../writers/settingsWriter';
import type {
  FlutterPrefEntry,
  PlannedSettingWrite,
  PreferenceOutcome,
  SettingsMigrationPlan,
} from '../types';

export type PreferenceGroup = 'app' | 'wallet' | 'flag' | 'biometric' | 'notMigrated';

export type PreferenceComparison = 'identical' | 'differs' | 'absent' | 'notApplicable';

/**
 * A row carries Flutter's value as it was, except the free text of a key the migration does not
 * use and the address of a personal Electrum server, which are summarised: the copied report is
 * logged.
 */
export interface PreferenceDetail {
  flutterKey: string;
  flutterValue: string;
  group: PreferenceGroup;
  /** aqua-neo settings written from this key, e.g. `themeMode (each wallet)`. */
  targets: string[];
  comparison: PreferenceComparison;
  facts: string[];
}

export interface PreferenceDetailInput {
  prefs: Record<string, FlutterPrefEntry>;
  plan: SettingsMigrationPlan;
  stored: StoredSettings;
  /** aqua-neo's `biometric_enabled`, or null when unset. */
  biometricEnabled: string | null;
  platformLocale: string | null;
}

interface Check {
  comparison: 'identical' | 'differs' | 'absent';
  fact?: string;
}

const OUTCOME_FACTS: Record<Exclude<PreferenceOutcome, 'migrated'>, string> = {
  noEffect: 'nothing to write: aqua-neo already behaves this way, or another key decides it',
  invalid: 'value not usable; see the warnings under Domains',
  dropped: 'not migrated by design',
  unknown: 'unknown to aqua-neo',
};
const BIOMETRIC_NOT_RESTORED =
  'not restored: aqua-neo is not protected by the passcode from the old AQUA';
const BACKED_UP_NOT_APPLIED =
  'not applied: one flag in the old AQUA for several wallets, so each keeps its backup reminder';

const describeEntry = (entry: FlutterPrefEntry | undefined): string => {
  if (entry === undefined) return '';
  if (entry.type === 'unreadable') return '(unreadable)';
  return entry.type === 'stringList' ? `[${entry.value.join(', ')}]` : String(entry.value);
};

const summarizeEntry = (entry: FlutterPrefEntry | undefined): string => {
  if (entry?.type === 'string') return `(${entry.value.length} chars)`;
  if (entry?.type === 'stringList') return `(${entry.value.length} items)`;
  return describeEntry(entry);
};

const PRIVATE_PREF_KEYS: ReadonlySet<string> = new Set([
  FLUTTER_PREF_KEYS.electrumBtcUrl,
  FLUTTER_PREF_KEYS.electrumLiquidUrl,
]);

const targetLabel = (write: PlannedSettingWrite): string => {
  if (write.scope === 'wallet') return `${write.key} (each wallet)`;
  return write.scope === 'flag' ? `${FEATURE_FLAG_PREFIX}${write.key}` : write.key;
};

function compare(
  current: string | undefined,
  planned: string,
  label: string,
  redact: boolean,
): Check {
  if (current === planned) return { comparison: 'identical' };
  if (current === undefined) return { comparison: 'absent', fact: `aqua-neo ${label}: not set` };
  return {
    comparison: 'differs',
    fact: `aqua-neo ${label}: ${redact ? 'another value' : current}`,
  };
}

function checkWrite(
  write: PlannedSettingWrite,
  input: PreferenceDetailInput,
  redact: boolean,
): Check[] {
  if (write.scope === 'wallet') {
    return input.plan.walletIds.map(walletId =>
      compare(
        input.stored.wallets[walletId]?.[write.key],
        write.value,
        `${write.key} ${walletId}`,
        redact,
      ),
    );
  }
  const current =
    write.scope === 'app' ? input.stored.app[write.key] : input.stored.flags[write.key];
  return [compare(current, write.value, targetLabel(write), redact)];
}

function summarize(checks: readonly Check[]): PreferenceComparison {
  if (checks.length === 0) return 'notApplicable';
  if (checks.every(check => check.comparison === 'identical')) return 'identical';
  return checks.some(check => check.comparison === 'differs') ? 'differs' : 'absent';
}

function notMigratedFacts(
  flutterKey: string,
  outcome: PreferenceOutcome,
  plan: SettingsMigrationPlan,
): string[] {
  if (flutterKey === FLUTTER_PREF_KEYS.biometric && plan.warnings.includes('biometricWithoutPin')) {
    return [BIOMETRIC_NOT_RESTORED];
  }
  if (
    flutterKey === FLUTTER_PREF_KEYS.walletBackedUp &&
    plan.warnings.includes('backedUpNotApplied')
  ) {
    return [BACKED_UP_NOT_APPLIED];
  }
  return outcome === 'migrated' ? [] : [OUTCOME_FACTS[outcome]];
}

function describeWrites(
  flutterKey: string,
  flutterValue: string,
  writes: readonly PlannedSettingWrite[],
  input: PreferenceDetailInput,
): PreferenceDetail {
  const redact = PRIVATE_PREF_KEYS.has(flutterKey);
  const checks = writes.flatMap(write => checkWrite(write, input, redact));
  const noWallets =
    writes.some(write => write.scope === 'wallet') && input.plan.walletIds.length === 0;
  return {
    flutterKey,
    flutterValue,
    group: writes[0].scope,
    targets: writes.map(targetLabel),
    comparison: summarize(checks),
    facts: [
      ...writes
        .filter(write => write.value !== flutterValue && !redact)
        .map(write => `becomes ${write.value}`),
      ...(noWallets ? ['no wallet came from the old AQUA'] : []),
      ...checks.flatMap(check => (check.fact ? [check.fact] : [])),
    ],
  };
}

export function describePreferences(input: PreferenceDetailInput): PreferenceDetail[] {
  const details: PreferenceDetail[] = [];
  for (const flutterKey of Object.keys(input.prefs).sort()) {
    const entry = input.prefs[flutterKey];
    const flutterValue = PRIVATE_PREF_KEYS.has(flutterKey)
      ? summarizeEntry(entry)
      : describeEntry(entry);
    const writes = input.plan.writes.filter(write => write.from.includes(flutterKey));
    if (writes.length > 0) {
      details.push(describeWrites(flutterKey, flutterValue, writes, input));
    } else if (flutterKey === FLUTTER_PREF_KEYS.biometric && input.plan.restoreBiometric) {
      details.push({
        flutterKey,
        flutterValue,
        group: 'biometric',
        targets: [SecureStorageKeys.biometricEnabled],
        comparison:
          input.biometricEnabled === 'true'
            ? 'identical'
            : input.biometricEnabled === null
            ? 'absent'
            : 'differs',
        facts: [],
      });
    } else {
      const outcome = input.plan.outcomes[flutterKey] ?? 'unknown';
      const unusedKey = outcome === 'dropped' || outcome === 'unknown';
      details.push({
        flutterKey,
        flutterValue: unusedKey ? summarizeEntry(entry) : flutterValue,
        group: 'notMigrated',
        targets: [],
        comparison: 'notApplicable',
        facts: notMigratedFacts(flutterKey, outcome, input.plan),
      });
    }
  }
  const fromLocale = input.plan.writes.filter(write => write.from.includes(PLATFORM_LOCALE_SOURCE));
  if (fromLocale.length > 0) {
    details.push(
      describeWrites(PLATFORM_LOCALE_SOURCE, input.platformLocale ?? '', fromLocale, input),
    );
  }
  return details;
}
