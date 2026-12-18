/**
 * Export/import transaction notes in the BIP329 newline-delimited-JSON label
 * format (https://github.com/bitcoin/bips/blob/master/bip-0329.mediawiki), so
 * notes can be moved between devices/wallets. Only `tx`-type labels are
 * handled.
 */

import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import {
  pick,
  saveDocuments,
  errorCodes,
  isErrorWithCode,
  types as documentTypes,
} from '@react-native-documents/picker';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaDivider,
  AquaIcon,
  AquaListItem,
  AquaModalSheet,
  AquaText,
  AquaTopAppBar,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useTranslation,
  useBip329Notes,
  exportBip329Labels,
  parseBip329Labels,
} from '../../services';
import { readPickedFile } from '../../utils';
import { logger } from '../../utils/logger';
import { AquaPrimitiveColors } from '../../theme';

const LOG_TAG = 'NotesSettings';

type ResultDialog = { kind: 'success'; skippedCount: number } | { kind: 'failure' };

export const NotesSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { hasNotes, getExportEntries, importLabel } = useBip329Notes();

  const [isExportAvailable, setIsExportAvailable] = useState<boolean | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [resultDialog, setResultDialog] = useState<ResultDialog | null>(null);

  // Cheap existence check, re-run each time the screen regains focus so it
  // reflects notes added elsewhere (e.g. via a transaction detail screen).
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      hasNotes().then(has => {
        if (!cancelled) setIsExportAvailable(has);
      });
      return () => {
        cancelled = true;
      };
    }, [hasNotes]),
  );

  // Shared by both export paths (share sheet + save-to-device). Returns null if notes
  // disappeared between the focus check and the tap.
  const writeExportFile = useCallback(async (): Promise<{
    filePath: string;
    fileName: string;
  } | null> => {
    const entries = await getExportEntries();
    const jsonl = exportBip329Labels(entries);
    if (!jsonl) return null;

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `aqua_tx_notes_${timestamp}.json`;
    const filePath = `${RNFS.TemporaryDirectoryPath}/${fileName}`;
    await RNFS.writeFile(filePath, jsonl, 'utf8');
    return { filePath, fileName };
  }, [getExportEntries]);

  const handleExport = useCallback(async () => {
    setIsExporting(true);
    let filePath: string | null = null;
    try {
      const file = await writeExportFile();
      if (!file) return;
      filePath = file.filePath;

      await Share.open({
        url: `file://${filePath}`,
        type: 'application/json',
        title: t('notesSettingsScreenExportButton'),
      });
    } catch (e: unknown) {
      // User cancelled share sheet — not an error.
      if (e instanceof Error && e.message.includes('User did not share')) return;
      logger.error(LOG_TAG, 'Failed to export notes', e);
    } finally {
      if (filePath) RNFS.unlink(filePath).catch(() => {});
      setIsExporting(false);
    }
  }, [writeExportFile, t]);

  const handleSaveToDevice = useCallback(async () => {
    setIsSaving(true);
    let filePath: string | null = null;
    try {
      const file = await writeExportFile();
      if (!file) return;
      filePath = file.filePath;

      await saveDocuments({
        sourceUris: [`file://${filePath}`],
        mimeType: 'application/json',
        fileName: file.fileName,
      });
    } catch (e: unknown) {
      if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return;
      logger.error(LOG_TAG, 'Failed to save notes to device', e);
    } finally {
      if (filePath) RNFS.unlink(filePath).catch(() => {});
      setIsSaving(false);
    }
  }, [writeExportFile]);

  const handleImport = useCallback(async () => {
    let file: { uri: string; name: string | null };
    try {
      [file] = await pick({ type: [documentTypes.json] });
    } catch (e: unknown) {
      if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return;
      logger.error(LOG_TAG, 'Failed to open file picker', e);
      setResultDialog({ kind: 'failure' });
      return;
    }

    setIsImporting(true);
    try {
      const content = await readPickedFile(file.uri, file.name);
      const { labels, skippedCount } = parseBip329Labels(content);

      let importedCount = 0;
      for (const label of labels) {
        const note = label.label;
        if (!note) continue; // parseBip329Labels already filters this; defensive only.
        if (await importLabel(label.ref, note)) importedCount++;
        // Not found in local metadata or on either network — skip silently.
      }

      if (importedCount > 0) {
        setIsExportAvailable(true);
        setResultDialog({ kind: 'success', skippedCount });
      } else {
        setResultDialog({ kind: 'failure' });
      }
    } catch (e: unknown) {
      logger.error(LOG_TAG, 'Failed to import notes', e);
      setResultDialog({ kind: 'failure' });
    } finally {
      setIsImporting(false);
    }
  }, [importLabel]);

  const iconColor = theme.colors.textSecondary;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('notesSettingsScreenTitle')}
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.mainContent}>
        {isExportAvailable ? (
          <View style={styles.section}>
            <AquaText.body1Medium
              text={t('notesSettingsScreenExportTitle')}
              color={theme.colors.textPrimary}
            />
            <AquaText.body2
              text={t('notesSettingsScreenExportTip')}
              color={theme.colors.textSecondary}
            />
            <View
              style={[
                styles.card,
                { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
              ]}
            >
              <AquaListItem
                title={t('notesSettingsScreenExportButton')}
                iconLeading={
                  isExporting ? (
                    <ActivityIndicator size={24} color={iconColor} />
                  ) : (
                    <AquaIcon.export size={24} color={iconColor} />
                  )
                }
                iconTrailing={<AquaIcon.chevronForward size={18} color={iconColor} />}
                onTap={isExporting ? undefined : handleExport}
                backgroundColor={theme.colors.surfacePrimary}
              />
              <AquaDivider color={theme.colors.surfaceBackground} />
              <AquaListItem
                title={t('notesSettingsScreenSaveButton')}
                iconLeading={
                  isSaving ? (
                    <ActivityIndicator size={24} color={iconColor} />
                  ) : (
                    <AquaIcon.arrowDown size={24} color={iconColor} />
                  )
                }
                iconTrailing={<AquaIcon.chevronForward size={18} color={iconColor} />}
                onTap={isSaving ? undefined : handleSaveToDevice}
                backgroundColor={theme.colors.surfacePrimary}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <AquaText.body1Medium
            text={t('notesSettingsScreenImportTitle')}
            color={theme.colors.textPrimary}
          />
          <AquaText.body2
            text={t('notesSettingsScreenImportTip')}
            color={theme.colors.textSecondary}
          />
          <View
            style={[
              styles.card,
              { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
            ]}
          >
            <AquaListItem
              title={t('notesSettingsScreenImportButton')}
              iconLeading={
                isImporting ? (
                  <ActivityIndicator size={24} color={iconColor} />
                ) : (
                  <AquaIcon.import size={24} color={iconColor} />
                )
              }
              iconTrailing={<AquaIcon.chevronForward size={18} color={iconColor} />}
              onTap={isImporting ? undefined : handleImport}
              backgroundColor={theme.colors.surfacePrimary}
            />
          </View>
        </View>
      </View>

      <AquaModalSheet
        visible={resultDialog?.kind === 'success'}
        onClose={() => setResultDialog(null)}
        title={t('notesSettingsScreenTitle')}
        message={t('notesSettingsScreenImportSuccessMessage')}
        messageTertiary={
          resultDialog?.kind === 'success' && resultDialog.skippedCount > 0
            ? t('notesSettingsScreenImportPartialWarning', { count: resultDialog.skippedCount })
            : undefined
        }
        primaryButtonText={t('done')}
        onPrimaryButtonPress={() => setResultDialog(null)}
        icon={<AquaIcon.checkCircle size={24} color={AquaPrimitiveColors.white} />}
        iconVariant="success"
      />

      <AquaModalSheet
        visible={resultDialog?.kind === 'failure'}
        onClose={() => setResultDialog(null)}
        title={t('notesSettingsScreenTitle')}
        message={t('notesSettingsScreenImportNoMatches')}
        primaryButtonText={t('done')}
        onPrimaryButtonPress={() => setResultDialog(null)}
        icon={<AquaIcon.warning size={24} color={theme.colors.accentWarning} />}
        iconVariant="warning"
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
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
    gap: 24,
  },
  section: {
    gap: 8,
  },
  card: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
