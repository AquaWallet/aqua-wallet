import React, { useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RouteProp } from '@react-navigation/native';
import { useRoute } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaText,
  AquaButton,
  AquaTopAppBar,
} from '../../components';
import { useBackupReminder, useTranslation } from '../../services';
import { logger } from '../../utils/logger';
import { BackupHeroCard } from './BackupHeroCard';

const LOG_TAG = 'BackupInviteScreen';

export const BackupInviteScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.WALLET_BACKUP>>();
  const { walletId } = route.params;
  const { t } = useTranslation();
  const { recordSkip } = useBackupReminder();
  const isSkipRecordedRef = useRef(false);

  // At most one skip per showing: finishing the backup sets isBackedUp, which outranks the snooze.
  const skipOnce = (): Promise<void> | null => {
    if (isSkipRecordedRef.current) return null;
    isSkipRecordedRef.current = true;
    return recordSkip(walletId).catch(err => {
      logger.error(LOG_TAG, 'Failed to record backup reminder skip', err);
    });
  };

  // Every control leaves by going back; a reset by another flow is not an answer.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', event => {
        const { type } = event.data.action;
        if (type !== 'GO_BACK' && type !== 'POP') return;
        if (skipOnce()) logger.log(LOG_TAG, 'Reminder skipped');
      }),
    [navigation, recordSkip, walletId],
  );

  // Saved before the flow opens, so quitting the app mid-backup keeps the snooze.
  const handleStartBackup = async () => {
    const skip = skipOnce();
    if (!skip) return;
    await skip;
    // Another flow (a payment link) may have replaced the reminder while the skip was saved.
    if (!navigation.isFocused()) return;
    logger.log(LOG_TAG, 'Backup started, counted as a skip');
    navigation.replace(Routes.WALLET_PHRASE_WARNING, { isOnboarding: true, walletId });
  };

  const goBack = () => navigation.goBack();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar onBackPressed={goBack} onClose={goBack} />
      <View style={styles.content}>
        <BackupHeroCard />
        <AquaText.h4Medium text={t('backupInviteTitle')} style={{ marginTop: 24 }} />
        <AquaText.body1
          text={t('backupInviteDescription')}
          style={{ lineHeight: AquaParagraphLineHeight.body1 }}
          color={theme.colors.textSecondary}
        />
      </View>
      <View style={styles.footer}>
        <AquaButton.primary text={t('backupInviteButtonNext')} onPress={handleStartBackup} />
        <AquaButton.secondary text={t('backupInviteButtonLater')} onPress={goBack} />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
    gap: 8,
  },
  footer: {
    paddingVertical: 24,
    paddingHorizontal: 16,
    gap: 12,
  },
});
