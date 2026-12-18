import React, { useState, useEffect, useCallback } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import Clipboard from '@react-native-clipboard/clipboard';
import {
  pick,
  errorCodes,
  isErrorWithCode,
  types as documentTypes,
} from '@react-native-documents/picker';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaDivider,
  AquaIcon,
  AquaModalSheet,
  AquaSurface,
  AquaText,
  AquaTopAppBar,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useApp,
  useAppSettings,
  useErrorMessage,
  useTranslation,
  useWalletSettings,
} from '../../services';
// Direct import — debug-only screen, no useDatabase() hook exists
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { databaseService } from '../../services/database/DatabaseService';
import {
  exportDatabaseAll,
  importDatabaseReplaceAll,
  TABLES,
  SCHEMA_VERSION,
  CREATE_STATEMENTS,
  type ImportResult,
  type SqlRow,
  type TableName,
} from '../../services/database';
import { logger } from '../../utils/logger';
import { readPickedFile } from '../../utils/documentPicker';

const LOG_TAG = 'DebugDatabase';

interface TableSection {
  table: TableName;
  rows: SqlRow[];
  readFailed?: boolean;
}

const ALL_TABLES: readonly TableName[] = Object.values(TABLES);

/** Columns holding epoch-ms timestamps — rendered as human-readable dates. */
const TIMESTAMP_FIELDS = new Set(['created_at', 'updated_at', 'expires_at']);

/** Expand key for the schema/DDL section (namespaced so it can't collide with a table name). */
const SCHEMA_KEY = '__schema__';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

const SCHEMA_DDL = CREATE_STATEMENTS.map(s => s.trim()).join(';\n\n') + ';';

/**
 * Developer-only UI strings — intentionally NOT localized. This screen is a
 * dev/experimental SQLite inspector reached only via Experimental Features; its
 * labels are diagnostics (closer to logger output than user-facing copy), so
 * they live here as plain English rather than `t()` keys. (Genuinely shared
 * copy — error/cancel/done — still uses `t()`.)
 */
const DEV_STRINGS = {
  screenTitle: 'Database',
  schemaVersion: 'Schema Version',
  schemaDdl: 'Schema (DDL)',
  readFailed: 'Failed to read the database. See logs for details.',
  notReady: (state: string) => `Database not ready (state: ${state}).`,
  exportShareTitle: 'Export Database',
  exportIncompleteTitle: 'Export incomplete',
  exportIncomplete: (tables: string) =>
    `Could not read: ${tables}. These tables were omitted from the file; importing it will leave them untouched.`,
  exportFailed: 'Failed to export database. Please try again.',
  importReadFailed: 'Could not read the selected file.',
  importFailedTitle: 'Import failed',
  importCompleteTitle: 'Import complete',
  importInserted: (count: number) => `Inserted ${count} ${count === 1 ? 'row' : 'rows'}.`,
  importTableLine: (table: string, inserted: number) => `${table}: ${inserted} inserted`,
  importTableLineSkipped: (table: string, inserted: number, skipped: number) =>
    `${table}: ${inserted} inserted, ${skipped} skipped`,
  jsonCollapse: 'collapse',
  jsonExpand: 'expand JSON',
  tableReadFailed: 'Read failed — rows unavailable',
  noRows: 'No rows',
  rowCount: (count: number) => `${count} ${count === 1 ? 'row' : 'rows'}`,
  rowLabel: (num: number) => `Row ${num}`,
  replaceTitle: 'Replace all database data?',
  replaceMessage:
    'This wipes all settings, swap orders, and transaction metadata, then imports the selected file.',
  replaceWarning: 'This cannot be undone.',
  replaceConfirm: 'Replace all',
} as const;

function isJsonValue(str: string): boolean {
  if (!str.startsWith('{') && !str.startsWith('[')) return false;
  try {
    JSON.parse(str);
    return true;
  } catch {
    return false;
  }
}

/**
 * Render a column value for display. Timestamp columns (epoch ms) become
 * human-readable dates; JSON strings (e.g. `peg_status_json`) are pretty-printed;
 * empty/null render as an em dash. `key` selects the timestamp treatment.
 */
function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (TIMESTAMP_FIELDS.has(key) && typeof value === 'number' && value > 0) {
    const d = new Date(value);
    const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
    const time = d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    return `${date} ${time}`;
  }
  const str = String(value);
  if (isJsonValue(str)) return JSON.stringify(JSON.parse(str), null, 2);
  return str;
}

function rowToCopyText(row: SqlRow): string {
  return Object.entries(row)
    .map(([col, value]) => `${col}: ${formatValue(col, value)}`)
    .join('\n');
}

/**
 * Read every table into display sections, preserving ALL_TABLES order. Backed by
 * `exportDatabaseAll()`; rows are sorted newest-first for display only (the export
 * payload keeps insertion order). Callers must guard with `databaseService.isReady()`.
 */
async function loadTableSections(): Promise<TableSection[]> {
  const { snapshot, failedTables } = await exportDatabaseAll();
  const failed = new Set<TableName>(failedTables);
  return ALL_TABLES.map(table => ({
    table,
    readFailed: failed.has(table),
    // Newest first. Settings tables lack these columns → key 0 → stable no-op.
    rows: [...(snapshot[table] ?? [])].sort(
      (a, b) =>
        Number(b.updated_at ?? b.created_at ?? 0) - Number(a.updated_at ?? a.created_at ?? 0),
    ),
  }));
}

function formatImportDetails(result: ImportResult): string {
  const lines = result.tables.map(table =>
    table.skipped > 0
      ? DEV_STRINGS.importTableLineSkipped(table.table, table.inserted, table.skipped)
      : DEV_STRINGS.importTableLine(table.table, table.inserted),
  );
  if (result.warnings.length > 0) {
    lines.push('', ...result.warnings);
  }
  return lines.join('\n');
}

export const DebugDatabaseScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { currentWallet } = useApp();
  const { clearCache: clearAppSettingsCache } = useAppSettings();
  const { clearCache: clearWalletSettingsCache } = useWalletSettings(currentWallet?.id ?? '');

  const [sections, setSections] = useState<TableSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  // Keys: `${table}` for sections, `${table}:${rowKey}` for rows.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // `isActive` lets the mount effect cancel stale setState after unmount. The
  // Refresh button calls `loadAll()` with the default (always-active) guard.
  const loadAll = useCallback(async (isActive: () => boolean = () => true) => {
    setLoading(true);
    setError(null);
    if (!databaseService.isReady()) {
      if (isActive()) {
        setSections([]);
        setError(DEV_STRINGS.notReady(databaseService.getState()));
        setLoading(false);
      }
      return;
    }
    try {
      const results = await loadTableSections();
      if (isActive()) setSections(results);
    } catch (e) {
      logger.error(LOG_TAG, 'Failed to load database contents', e);
      if (isActive()) setError(DEV_STRINGS.readFailed);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadAll(() => !cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  const toggleExpand = useCallback((key: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const handleExport = useCallback(async () => {
    setIsExporting(true);
    let filePath: string | null = null;
    try {
      // Re-query so the export reflects the latest state, independent of what's
      // currently rendered/expanded.
      const { snapshot, failedTables } = databaseService.isReady()
        ? await exportDatabaseAll()
        : { snapshot: {}, failedTables: [] };
      const json = JSON.stringify(snapshot, null, 2);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `aqua_db_export_${timestamp}.json`;
      filePath = `${RNFS.TemporaryDirectoryPath}/${fileName}`;

      await RNFS.writeFile(filePath, json, 'utf8');

      await Share.open({
        url: `file://${filePath}`,
        type: 'application/json',
        title: DEV_STRINGS.exportShareTitle,
      });

      if (failedTables.length > 0) {
        Alert.alert(
          DEV_STRINGS.exportIncompleteTitle,
          DEV_STRINGS.exportIncomplete(failedTables.join(', ')),
        );
      }
    } catch (e: unknown) {
      // User cancelled share sheet — not an error.
      if (e instanceof Error && e.message.includes('User did not share')) {
        return;
      }
      logger.error(LOG_TAG, 'Failed to export database', e);
      Alert.alert(t('error'), DEV_STRINGS.exportFailed);
    } finally {
      if (filePath) {
        RNFS.unlink(filePath).catch(() => {});
      }
      setIsExporting(false);
    }
  }, [t]);

  // Pick a JSON file and read it; the destructive replace happens only after the
  // user confirms in the modal opened here.
  const handleImportPress = useCallback(async () => {
    try {
      const [file] = await pick({
        type: [documentTypes.json, documentTypes.plainText],
      });
      const json = await readPickedFile(file.uri, file.name);
      setPendingImport(json);
    } catch (e: unknown) {
      // User dismissed the picker — not an error.
      if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      logger.error(LOG_TAG, 'Failed to read import file', e);
      Alert.alert(t('error'), DEV_STRINGS.importReadFailed);
    }
  }, [t]);

  const handleConfirmImport = useCallback(async () => {
    const json = pendingImport;
    if (!json) return;
    setPendingImport(null);
    setIsImporting(true);
    try {
      const result = await importDatabaseReplaceAll(json);
      // The bulk write bypassed the settings services, so drop their in-memory
      // caches; observers re-query on the post-commit table notifications.
      clearAppSettingsCache();
      clearWalletSettingsCache();
      await loadAll();
      setImportResult(result);
    } catch (e: unknown) {
      logger.error(LOG_TAG, 'Failed to import database', e);
      Alert.alert(DEV_STRINGS.importFailedTitle, formatError(e));
    } finally {
      setIsImporting(false);
    }
  }, [pendingImport, loadAll, formatError, clearAppSettingsCache, clearWalletSettingsCache]);

  const iconColor = theme.colors.textSecondary;

  const renderField = (rowKey: string, col: string, value: unknown) => {
    const str = value == null ? '' : String(value);
    if (isJsonValue(str)) {
      const jsonKey = `${rowKey}:json:${col}`;
      const jsonOpen = expanded.has(jsonKey);
      const pretty = JSON.stringify(JSON.parse(str), null, 2);
      return (
        <View key={col} style={styles.field}>
          <TouchableOpacity
            style={styles.fieldHeader}
            onPress={() => toggleExpand(jsonKey)}
            activeOpacity={0.7}
          >
            <AquaText.caption1Medium text={col} color={iconColor} />
            <AquaText.caption1Medium
              text={jsonOpen ? DEV_STRINGS.jsonCollapse : DEV_STRINGS.jsonExpand}
              color={theme.colors.accentBrand}
            />
          </TouchableOpacity>
          {jsonOpen ? (
            <TouchableOpacity
              onPress={() => Clipboard.setString(pretty)}
              activeOpacity={0.6}
              style={[styles.jsonBlock, { backgroundColor: theme.colors.surfaceSecondary }]}
            >
              <Text style={[styles.mono, { color: theme.colors.textPrimary }]}>{pretty}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      );
    }
    const formatted = formatValue(col, value);
    return (
      <TouchableOpacity
        key={col}
        style={styles.field}
        onPress={() => Clipboard.setString(formatted)}
        activeOpacity={0.6}
      >
        <AquaText.caption1Medium text={col} color={iconColor} />
        <AquaText.body2 text={formatted} color={theme.colors.textPrimary} />
      </TouchableOpacity>
    );
  };

  const actions = [
    <TouchableOpacity key="refresh" onPress={() => loadAll()} disabled={loading}>
      {loading ? (
        <ActivityIndicator size={22} color={iconColor} />
      ) : (
        <AquaIcon.redo size={22} color={iconColor} />
      )}
    </TouchableOpacity>,
    <TouchableOpacity key="export" onPress={handleExport} disabled={isExporting}>
      {isExporting ? (
        <ActivityIndicator size={22} color={iconColor} />
      ) : (
        <AquaIcon.export size={22} color={iconColor} />
      )}
    </TouchableOpacity>,
    <TouchableOpacity key="import" onPress={handleImportPress} disabled={isImporting}>
      {isImporting ? (
        <ActivityIndicator size={22} color={iconColor} />
      ) : (
        <AquaIcon.import size={22} color={iconColor} />
      )}
    </TouchableOpacity>,
  ];

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={DEV_STRINGS.screenTitle}
        onBackPressed={() => navigation.goBack()}
        actions={actions}
      />

      <ScrollView style={styles.mainContent} contentContainerStyle={styles.scrollContent}>
        {error ? (
          <AquaSurface elevated borderRadius={8} padding={16}>
            <View style={styles.errorBody}>
              <AquaText.body1Medium text={t('error')} color={theme.colors.accentDanger} />
              <AquaText.caption1Medium text={error} color={theme.colors.textSecondary} />
            </View>
          </AquaSurface>
        ) : null}

        {!error ? (
          <View
            style={[
              styles.card,
              { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
            ]}
          >
            <View style={styles.sectionHeader}>
              <AquaText.body1Medium
                text={DEV_STRINGS.schemaVersion}
                color={theme.colors.textPrimary}
              />
              <AquaText.body2Medium text={`v${SCHEMA_VERSION}`} color={iconColor} />
            </View>
            <AquaDivider color={theme.colors.surfaceBackground} />
            <TouchableOpacity
              style={styles.sectionHeader}
              onPress={() => toggleExpand(SCHEMA_KEY)}
              activeOpacity={0.7}
            >
              <AquaText.body1Medium text={DEV_STRINGS.schemaDdl} color={theme.colors.textPrimary} />
              {expanded.has(SCHEMA_KEY) ? (
                <AquaIcon.chevronUp size={18} color={iconColor} />
              ) : (
                <AquaIcon.chevronDown size={18} color={iconColor} />
              )}
            </TouchableOpacity>
            {expanded.has(SCHEMA_KEY) ? (
              <View style={styles.rowBody}>
                <TouchableOpacity
                  onPress={() => Clipboard.setString(SCHEMA_DDL)}
                  activeOpacity={0.6}
                  style={[styles.jsonBlock, { backgroundColor: theme.colors.surfaceSecondary }]}
                >
                  <Text style={[styles.mono, { color: theme.colors.textPrimary }]}>
                    {SCHEMA_DDL}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        ) : null}

        {!error &&
          sections.map(section => {
            const sectionKey = section.table;
            const isOpen = expanded.has(sectionKey);
            return (
              <View
                key={sectionKey}
                style={[
                  styles.card,
                  { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
                ]}
              >
                <TouchableOpacity
                  style={styles.sectionHeader}
                  onPress={() => toggleExpand(sectionKey)}
                  activeOpacity={0.7}
                >
                  <View style={styles.sectionTitle}>
                    <AquaText.body1Medium text={section.table} color={theme.colors.textPrimary} />
                    <AquaText.caption1
                      text={
                        section.readFailed
                          ? DEV_STRINGS.tableReadFailed
                          : DEV_STRINGS.rowCount(section.rows.length)
                      }
                      color={iconColor}
                    />
                  </View>
                  {isOpen ? (
                    <AquaIcon.chevronUp size={18} color={iconColor} />
                  ) : (
                    <AquaIcon.chevronDown size={18} color={iconColor} />
                  )}
                </TouchableOpacity>

                {isOpen ? (
                  <View>
                    <AquaDivider color={theme.colors.surfaceBackground} />
                    {section.rows.length === 0 ? (
                      <View style={styles.rowBody}>
                        <AquaText.caption1Medium
                          text={
                            section.readFailed ? DEV_STRINGS.tableReadFailed : DEV_STRINGS.noRows
                          }
                          color={iconColor}
                        />
                      </View>
                    ) : (
                      section.rows.map((row, index) => {
                        const rowKeyId = row.id != null ? String(row.id) : `index-${index}`;
                        const rowKey = `${section.table}:${rowKeyId}`;
                        const rowOpen = expanded.has(rowKey);
                        const rowLabel =
                          row.id != null ? `#${row.id}` : DEV_STRINGS.rowLabel(index + 1);
                        return (
                          <React.Fragment key={rowKey}>
                            <View style={styles.rowHeader}>
                              <TouchableOpacity
                                style={styles.rowHeaderLabel}
                                onPress={() => toggleExpand(rowKey)}
                                activeOpacity={0.7}
                              >
                                <AquaText.body2Medium
                                  text={rowLabel}
                                  color={theme.colors.textPrimary}
                                />
                              </TouchableOpacity>
                              <View style={styles.rowHeaderActions}>
                                <TouchableOpacity
                                  onPress={() => Clipboard.setString(rowToCopyText(row))}
                                  hitSlop={HIT_SLOP}
                                >
                                  <AquaIcon.copy size={16} color={iconColor} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                  onPress={() => toggleExpand(rowKey)}
                                  hitSlop={HIT_SLOP}
                                >
                                  {rowOpen ? (
                                    <AquaIcon.chevronUp size={16} color={iconColor} />
                                  ) : (
                                    <AquaIcon.chevronDown size={16} color={iconColor} />
                                  )}
                                </TouchableOpacity>
                              </View>
                            </View>
                            {rowOpen ? (
                              <View style={styles.rowBody}>
                                {Object.entries(row).map(([col, value]) =>
                                  renderField(rowKey, col, value),
                                )}
                              </View>
                            ) : null}
                            {index < section.rows.length - 1 ? (
                              <AquaDivider color={theme.colors.surfaceBackground} />
                            ) : null}
                          </React.Fragment>
                        );
                      })
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
      </ScrollView>

      <AquaModalSheet
        visible={pendingImport !== null}
        onClose={() => setPendingImport(null)}
        title={DEV_STRINGS.replaceTitle}
        message={DEV_STRINGS.replaceMessage}
        messageTertiary={DEV_STRINGS.replaceWarning}
        primaryButtonText={DEV_STRINGS.replaceConfirm}
        primaryButtonVariant="error"
        onPrimaryButtonPress={handleConfirmImport}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={() => setPendingImport(null)}
        icon={<AquaIcon.warning size={24} color={theme.colors.accentDanger} />}
        iconVariant="danger"
      />

      <AquaModalSheet
        visible={importResult !== null}
        onClose={() => setImportResult(null)}
        title={DEV_STRINGS.importCompleteTitle}
        message={DEV_STRINGS.importInserted(importResult?.totalInserted ?? 0)}
        expandableDetails={importResult ? formatImportDetails(importResult) : undefined}
        primaryButtonText={t('done')}
        onPrimaryButtonPress={() => setImportResult(null)}
        icon={<AquaIcon.checkCircle size={24} color={theme.colors.accentSuccess} />}
        iconVariant="success"
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
    paddingHorizontal: 16,
  },
  scrollContent: {
    paddingTop: 16,
    paddingBottom: 24,
  },
  card: {
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  sectionTitle: {
    flex: 1,
    gap: 2,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowHeaderLabel: {
    flex: 1,
  },
  rowHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  rowBody: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 10,
  },
  field: {
    gap: 2,
  },
  fieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  jsonBlock: {
    borderRadius: 6,
    padding: 10,
    marginTop: 4,
  },
  mono: {
    fontFamily: 'Inconsolata-Regular',
    fontSize: 12,
    lineHeight: 18,
  },
  errorBody: {
    gap: 8,
  },
});
