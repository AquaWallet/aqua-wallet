import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { AquaButton, AquaDivider, AquaSkeleton, AquaText, AquaTopAppBar } from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  formatMigrationReport,
  formatPreferenceDetails,
  formatDatabaseDetails,
  formatSecureKeyDetails,
  splitTransactionCounts,
  useErrorMessage,
  useFlutterMigration,
  useTranslation,
} from '../../services';
import type {
  FingerprintCheck,
  FlutterPrefValue,
  PreferenceComparison,
  PreferenceDetail,
  PreferenceGroup,
  SecureKeyComparison,
  SecureKeyDetail,
  SecureKeyKind,
  DatabaseExportDetails,
  DatabaseOrderDetail,
  OrderCollection,
  OrderPresence,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { logger } from '../../utils/logger';

const LOG_TAG = 'MigrationDiagnostics';

/**
 * Developer-only strings, deliberately not localized: this screen is a diagnostic reached only
 * through Experimental Features (same rule as DebugDatabaseScreen). Shared copy still uses t().
 */
const DEV_STRINGS = {
  title: 'Flutter Migration',
  detection: 'Detection',
  noDetection: 'not run yet',
  domains: 'Domains',
  noState: 'No state: the migration has not run on this install.',
  secureKeys: 'Flutter secure keys',
  preferences: 'Flutter settings',
  identical: 'identical to the old AQUA',
  differs: 'differs from the old AQUA',
  absent: 'missing in aqua-neo',
  noKeys: 'no Flutter secure entries',
  noPreferences: 'no Flutter preferences',
  notOpened: 'store not opened',
  readFailed: 'read failed, see the log',
  fingerprintMatch: 'fingerprint matches the wallet id',
  fingerprintMismatch: 'fingerprint does NOT match the wallet id',
  runAgain: 'Reset state and run again',
  copyReport: 'Copy report',
  copied: 'Report copied',
  verifyFingerprints: 'Check seed phrase ids',
  seed: 'Seed from clipboard (debug)',
  seedPreferences: 'Seed settings from clipboard (debug)',
  seedDone: 'Seeded. Run again to migrate.',
  seedInvalid: 'Clipboard must hold a JSON object of string values.',
  seedPreferencesInvalid:
    'Clipboard must hold a JSON object of { "type": "bool|int|double|string|stringList", "value": ... } entries.',
  history: 'Flutter history',
  noHistory: 'no Flutter database export',
  historyUnreadable: 'Flutter database export could not be read',
  exported: 'exported',
  rowsInFile: 'rows in the file',
  presentInAquaNeo: 'in aqua-neo',
  toImport: 'to import',
  transactions: 'Transactions',
  nothingSkipped: 'nothing skipped',
  forInfo: 'for info',
  seedHistory: 'Seed history from clipboard (debug)',
  refresh: 'Refresh',
} as const;

const KEY_GROUPS: ReadonlyArray<{ title: string; kinds: readonly SecureKeyKind[] }> = [
  { title: 'Wallet list', kinds: ['walletList'] },
  { title: 'Current wallet', kinds: ['currentWalletId'] },
  { title: 'Seed phrases', kinds: ['mnemonic', 'legacyMnemonic'] },
  { title: 'Passcode', kinds: ['pin', 'pinAttempts', 'pinLockedAt'] },
  { title: 'Jan3 tokens', kinds: ['jan3Token'] },
  { title: 'Lightning swap secrets', kinds: ['boltzKeypair', 'boltzPreimage'] },
  { title: 'Not migrated', kinds: ['boltzV0', 'notMigrated'] },
];

const PREFERENCE_GROUPS: ReadonlyArray<{ title: string; group: PreferenceGroup }> = [
  { title: 'App settings', group: 'app' },
  { title: 'Wallet settings (every wallet from the old AQUA)', group: 'wallet' },
  { title: 'Feature flags', group: 'flag' },
  { title: 'Biometrics', group: 'biometric' },
  { title: 'Settings not migrated', group: 'notMigrated' },
];

const HISTORY_GROUPS: ReadonlyArray<{ title: string; collection: OrderCollection }> = [
  { title: 'Lightning swaps', collection: 'boltzSwaps' },
  { title: 'Cross-chain swaps', collection: 'swapOrders' },
  { title: 'Pegs', collection: 'pegOrders' },
];

const PREF_VALUE_CHECKS: Record<FlutterPrefValue['type'], (value: unknown) => boolean> = {
  bool: value => typeof value === 'boolean',
  int: value => Number.isInteger(value),
  double: value => typeof value === 'number',
  string: value => typeof value === 'string',
  stringList: value => Array.isArray(value) && value.every(item => typeof item === 'string'),
};

const isPreferenceSeed = (value: unknown): value is Record<string, FlutterPrefValue> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(entry => {
    if (typeof entry !== 'object' || entry === null) return false;
    const { type, value: typed } = entry as { type?: unknown; value?: unknown };
    return (
      typeof type === 'string' &&
      type in PREF_VALUE_CHECKS &&
      PREF_VALUE_CHECKS[type as FlutterPrefValue['type']](typed)
    );
  });

const parseClipboardJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const MigrationDiagnosticsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const {
    state,
    resetAndRun,
    inspectSecureKeys,
    inspectPreferences,
    inspectDatabaseExport,
    verifyWalletFingerprints,
    seedSecureEntriesForTesting,
    seedPreferencesForTesting,
    seedDatabaseExportForTesting,
  } = useFlutterMigration();

  const [keys, setKeys] = useState<SecureKeyDetail[] | null>(null);
  const [keysNote, setKeysNote] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<PreferenceDetail[] | null>(null);
  const [fingerprints, setFingerprints] = useState<FingerprintCheck[] | null>(null);
  // undefined while loading; null when there is nothing to show, with historyError set when an
  // export exists but could not be read.
  const [history, setHistory] = useState<DatabaseExportDetails | null | undefined>(undefined);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDetails = useCallback(async () => {
    try {
      const { notOpened, details } = await inspectSecureKeys();
      setKeys(details);
      setKeysNote(notOpened ? `${DEV_STRINGS.notOpened}: ${notOpened}` : null);
    } catch (error) {
      logger.error(LOG_TAG, 'Could not list Flutter secure keys', error);
      setKeys([]);
      setKeysNote(DEV_STRINGS.readFailed);
    }
    try {
      setPreferences(await inspectPreferences());
    } catch (error) {
      logger.error(LOG_TAG, 'Could not list Flutter preferences', error);
      setPreferences([]);
    }
    try {
      setHistory(await inspectDatabaseExport());
      setHistoryError(null);
    } catch (error) {
      logger.error(LOG_TAG, 'Could not read the Flutter database export', error);
      setHistory(null);
      setHistoryError(formatError(error));
    }
  }, [inspectSecureKeys, inspectPreferences, inspectDatabaseExport, formatError]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const runAction = useCallback(
    async (action: () => Promise<void>) => {
      setBusy(true);
      try {
        await action();
      } catch (error) {
        Alert.alert(t('error'), formatError(error));
      } finally {
        setBusy(false);
      }
    },
    [formatError, t],
  );

  const handleRunAgain = () =>
    runAction(async () => {
      await resetAndRun();
      await loadDetails();
    });

  const handleCopyReport = () => {
    const report = [
      formatMigrationReport(state),
      formatSecureKeyDetails(keys ?? [], keysNote ?? undefined),
      formatPreferenceDetails(preferences ?? []),
      formatDatabaseDetails(history ?? null, historyError ?? undefined),
    ].join('\n');
    Clipboard.setString(report);
    // Counts, key names, order ids, statuses, facts, warning codes, the reason an export could not
    // be read and the Flutter values this migration uses, never a secret or the text of a key it
    // drops, so this is safe to keep in logcat as evidence.
    logger.info(LOG_TAG, `Report copied\n${report}`);
    Alert.alert(DEV_STRINGS.copied);
  };

  const handleVerifyFingerprints = () =>
    runAction(async () => {
      setFingerprints(await verifyWalletFingerprints());
    });

  const handleSeed = () =>
    runAction(async () => {
      const parsed = parseClipboardJson(await Clipboard.getString());
      const isStringMap =
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        Object.values(parsed).every(value => typeof value === 'string');
      if (!isStringMap) {
        Alert.alert(t('error'), DEV_STRINGS.seedInvalid);
        return;
      }
      await seedSecureEntriesForTesting(parsed as Record<string, string>);
      await loadDetails();
      Alert.alert(DEV_STRINGS.seedDone);
    });

  const handleSeedPreferences = () =>
    runAction(async () => {
      const parsed = parseClipboardJson(await Clipboard.getString());
      if (!isPreferenceSeed(parsed)) {
        Alert.alert(t('error'), DEV_STRINGS.seedPreferencesInvalid);
        return;
      }
      await seedPreferencesForTesting(parsed);
      await loadDetails();
      Alert.alert(DEV_STRINGS.seedDone);
    });

  const handleSeedHistory = () =>
    runAction(async () => {
      const raw = await Clipboard.getString();
      await seedDatabaseExportForTesting(raw);
      await loadDetails();
      Alert.alert(DEV_STRINGS.seedDone);
    });

  const textColor = theme.colors.textPrimary;
  const mutedColor = theme.colors.textSecondary;

  const card = [styles.card, { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow }];

  const statusLine = (status: SecureKeyComparison | PreferenceComparison | OrderPresence) => {
    switch (status) {
      case 'identical':
        return { text: DEV_STRINGS.identical, color: theme.colors.accentSuccess };
      case 'present':
        return { text: DEV_STRINGS.presentInAquaNeo, color: theme.colors.accentSuccess };
      case 'differs':
        return { text: DEV_STRINGS.differs, color: theme.colors.accentWarning };
      case 'absent':
        return { text: DEV_STRINGS.absent, color: theme.colors.accentDanger };
      default:
        return null;
    }
  };

  const renderFacts = (facts: readonly string[]) =>
    facts.map(fact => <AquaText.body2 key={fact} text={fact} color={mutedColor} />);

  const renderCardGroup = <T,>(
    title: string,
    rows: readonly T[],
    keyOf: (row: T) => string,
    renderRow: (row: T) => React.ReactNode,
  ) =>
    rows.length === 0 ? null : (
      <React.Fragment key={title}>
        <AquaText.body1 text={title} style={styles.sectionHeader} color={mutedColor} />
        <View style={card}>
          {rows.map((row, index) => (
            <React.Fragment key={`${index}:${keyOf(row)}`}>
              {renderRow(row)}
              {index < rows.length - 1 && <AquaDivider color={theme.colors.surfaceBackground} />}
            </React.Fragment>
          ))}
        </View>
      </React.Fragment>
    );

  const renderKey = (detail: SecureKeyDetail) => {
    const line = statusLine(detail.comparison);
    const fingerprint = fingerprints?.find(check => check.walletId === detail.walletId);
    return (
      <View style={styles.keyRow}>
        <AquaText.body2 text={detail.flutterKey} color={textColor} style={styles.keyName} />
        {line && <AquaText.body2SemiBold text={line.text} color={line.color} />}
        {renderFacts(detail.facts)}
        {fingerprint && (
          <AquaText.body2SemiBold
            text={
              fingerprint.matches ? DEV_STRINGS.fingerprintMatch : DEV_STRINGS.fingerprintMismatch
            }
            color={fingerprint.matches ? theme.colors.accentSuccess : theme.colors.accentDanger}
          />
        )}
      </View>
    );
  };

  const renderPreference = (detail: PreferenceDetail) => {
    const line = statusLine(detail.comparison);
    return (
      <View style={styles.keyRow}>
        <AquaText.body2 text={detail.flutterKey} color={textColor} style={styles.keyName} />
        <AquaText.body2 text={`value ${detail.flutterValue}`} color={mutedColor} />
        {detail.targets.length > 0 && (
          <AquaText.body2 text={`-> ${detail.targets.join(', ')}`} color={mutedColor} />
        )}
        {line && <AquaText.body2SemiBold text={line.text} color={line.color} />}
        {renderFacts(detail.facts)}
      </View>
    );
  };

  const renderOrder = (detail: DatabaseOrderDetail) => {
    const line = statusLine(detail.presence);
    return (
      <View style={styles.keyRow}>
        <AquaText.body2 text={detail.id} color={textColor} style={styles.keyName} />
        {detail.status && <AquaText.body2 text={`status ${detail.status}`} color={mutedColor} />}
        {line && <AquaText.body2SemiBold text={line.text} color={line.color} />}
        {renderFacts(detail.facts)}
      </View>
    );
  };

  const renderTransactionCounts = (counts: DatabaseExportDetails['counts']) => {
    const { lost, info } = splitTransactionCounts(counts);
    return (
      <>
        <AquaText.body2
          text={lost.join('  ') || DEV_STRINGS.nothingSkipped}
          color={lost.length > 0 ? theme.colors.accentWarning : mutedColor}
        />
        {info.length > 0 && (
          <AquaText.body2 text={`${DEV_STRINGS.forInfo}: ${info.join('  ')}`} color={mutedColor} />
        )}
      </>
    );
  };

  const renderPlaceholder = (
    title: string,
    loaded: boolean,
    emptyText: string,
    emptyColor: string = mutedColor,
  ) => (
    <>
      <AquaText.body1 text={title} style={styles.sectionHeader} color={mutedColor} />
      <View style={card}>
        {loaded ? (
          <AquaText.body2 text={emptyText} color={emptyColor} />
        ) : (
          <AquaSkeleton.Text lines={3} />
        )}
      </View>
    </>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={DEV_STRINGS.title} onBackPressed={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <AquaText.body1
          text={DEV_STRINGS.detection}
          style={styles.sectionHeader}
          color={mutedColor}
        />
        <View style={card}>
          {state?.detection ? (
            Object.entries(state.detection).map(([key, value]) => (
              <AquaText.body2 key={key} text={`${key}: ${String(value)}`} color={textColor} />
            ))
          ) : (
            <AquaText.body2 text={DEV_STRINGS.noDetection} color={mutedColor} />
          )}
        </View>

        <AquaText.body1
          text={DEV_STRINGS.domains}
          style={styles.sectionHeader}
          color={mutedColor}
        />
        <View style={card}>
          {state ? (
            (['secure', 'preferences', 'database'] as const).map(domain => {
              const value = state[domain];
              return (
                <View key={domain} style={styles.domain}>
                  <AquaText.body1SemiBold
                    text={`${domain}: ${value.status} (attempts ${value.attempts})`}
                    color={textColor}
                  />
                  {value.counts && (
                    <AquaText.body2
                      text={Object.entries(value.counts)
                        .map(([name, count]) => `${name}=${count}`)
                        .join('  ')}
                      color={mutedColor}
                    />
                  )}
                  {value.walletIds?.map(id => (
                    <AquaText.body2 key={id} text={`wallet ${id}`} color={mutedColor} />
                  ))}
                  {value.warnings?.map(warning => (
                    <AquaText.body2
                      key={warning}
                      text={`warning ${warning}`}
                      color={theme.colors.accentWarning}
                    />
                  ))}
                  {value.lastError && (
                    <AquaText.body2
                      text={`lastError ${value.lastError}`}
                      color={theme.colors.accentDanger}
                    />
                  )}
                </View>
              );
            })
          ) : (
            <AquaText.body2 text={DEV_STRINGS.noState} color={mutedColor} />
          )}
        </View>

        {keys !== null && keys.length > 0
          ? KEY_GROUPS.map(group =>
              renderCardGroup(
                group.title,
                keys.filter(detail => group.kinds.includes(detail.kind)),
                detail => detail.flutterKey,
                renderKey,
              ),
            )
          : renderPlaceholder(
              DEV_STRINGS.secureKeys,
              keys !== null,
              keysNote ?? DEV_STRINGS.noKeys,
              keysNote ? theme.colors.accentWarning : mutedColor,
            )}

        {preferences !== null && preferences.length > 0
          ? PREFERENCE_GROUPS.map(group =>
              renderCardGroup(
                `${DEV_STRINGS.preferences}: ${group.title}`,
                preferences.filter(detail => detail.group === group.group),
                detail => detail.flutterKey,
                renderPreference,
              ),
            )
          : renderPlaceholder(
              DEV_STRINGS.preferences,
              preferences !== null,
              DEV_STRINGS.noPreferences,
            )}

        {history ? (
          <>
            <AquaText.body1
              text={DEV_STRINGS.history}
              style={styles.sectionHeader}
              color={mutedColor}
            />
            <View style={card}>
              <AquaText.body2
                text={`${DEV_STRINGS.exported} ${new Date(history.exportedAt).toISOString()}`}
                color={textColor}
              />
              <AquaText.body2
                text={`${DEV_STRINGS.rowsInFile}: ${Object.entries(history.rowsInFile)
                  .map(([name, count]) => `${name} ${count}`)
                  .join(', ')}`}
                color={mutedColor}
              />
            </View>
            {HISTORY_GROUPS.map(group =>
              renderCardGroup(
                `${DEV_STRINGS.history}: ${group.title}`,
                history.orders.filter(order => order.collection === group.collection),
                order => `${order.collection}:${order.id}:${order.outcome}`,
                renderOrder,
              ),
            )}
            <AquaText.body1
              text={`${DEV_STRINGS.history}: ${DEV_STRINGS.transactions}`}
              style={styles.sectionHeader}
              color={mutedColor}
            />
            <View style={card}>
              <AquaText.body2
                text={`${history.transactions.planned} ${DEV_STRINGS.toImport}, ${history.transactions.inAquaNeo} ${DEV_STRINGS.presentInAquaNeo}`}
                color={textColor}
              />
              {renderTransactionCounts(history.counts)}
            </View>
          </>
        ) : (
          renderPlaceholder(
            DEV_STRINGS.history,
            history !== undefined,
            historyError === null
              ? DEV_STRINGS.noHistory
              : `${DEV_STRINGS.historyUnreadable}: ${historyError}`,
          )
        )}

        <View style={styles.actions}>
          {/* A re-run imports Flutter's wallets under whatever passcode aqua-neo holds by then. */}
          {__DEV__ && (
            <AquaButton.primary
              text={DEV_STRINGS.runAgain}
              onPress={handleRunAgain}
              disabled={busy}
            />
          )}
          <AquaButton.secondary
            text={DEV_STRINGS.copyReport}
            onPress={handleCopyReport}
            disabled={busy}
          />
          {/* About 1 s of PBKDF2 per wallet on the JS thread: a developer check. */}
          {__DEV__ && (
            <AquaButton.secondary
              text={DEV_STRINGS.verifyFingerprints}
              onPress={handleVerifyFingerprints}
              disabled={busy}
            />
          )}
          <AquaButton.secondary
            text={DEV_STRINGS.refresh}
            onPress={() => void loadDetails()}
            disabled={busy}
          />
          {__DEV__ && (
            <>
              <AquaButton.tertiary text={DEV_STRINGS.seed} onPress={handleSeed} disabled={busy} />
              <AquaButton.tertiary
                text={DEV_STRINGS.seedPreferences}
                onPress={handleSeedPreferences}
                disabled={busy}
              />
              <AquaButton.tertiary
                text={DEV_STRINGS.seedHistory}
                onPress={handleSeedHistory}
                disabled={busy}
              />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 8 },
  sectionHeader: { marginTop: 16, marginBottom: 8 },
  card: { borderRadius: 12, padding: 12, gap: 4 },
  domain: { marginBottom: 12, gap: 2 },
  keyRow: { paddingVertical: 8, gap: 2 },
  keyName: { fontFamily: 'Inconsolata-Regular' },
  actions: { marginTop: 24, gap: 12 },
});
