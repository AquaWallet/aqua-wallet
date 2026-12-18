import React from 'react';
import { ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { RouteProp, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AquaButton,
  AquaIcon,
  AquaModalSheet,
  AquaRingedIcon,
  AquaText,
  AquaTopAppBar,
} from '../../components';
import type { RingedIconVariant } from '../../components';
import { useIsAppLocked } from '../../contexts';
import { Routes, useIsFocused } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useErrorMessage, useTranslation } from '../../services';
import { SAMROCK_RAIL_LABEL_KEYS, formatSamRockServerDetail } from '../../services/samrock';
import type { SamRockRail } from '../../services/samrock';
import { spacing } from '../../theme/spacing';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { WalletProcessingScreen, WalletProcessType } from '../shared';
import { useSamRockFlow } from './useSamRockFlow';
import type { SamRockChooser } from './useSamRockFlow';

interface ResultSheetContent {
  title: string;
  message: string;
  details?: string;
  icon: React.ReactNode;
  iconVariant: RingedIconVariant;
}

export const SamRockScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const warningIcon = <AquaIcon.warning color={theme.colors.textInverse} size={24} />;
  const { t } = useTranslation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SAM_ROCK>>();
  const { request } = route.params;
  const { host } = request;
  const { formatErrorSheet } = useErrorMessage();
  const isFocused = useIsFocused();
  const isAppLocked = useIsAppLocked();
  const flow = useSamRockFlow(request);

  if (flow.phase === 'working' && flow.work.view === 'processing') {
    return <WalletProcessingScreen type={WalletProcessType.CREATE} />;
  }

  // The lock cover is a native Modal without navigation, so focus alone cannot keep a sheet
  // that appears on its own from presenting above it.
  const sheetsVisible = isFocused && !isAppLocked;
  const isWorking = flow.phase === 'working';

  const sharesBlindingKey = request.rails.some(rail => rail !== 'btc');
  const confirmMessage = sharesBlindingKey
    ? t('samRockConfirmMessageLiquid', { host })
    : t('samRockConfirmMessageBitcoin', { host });

  const railLabel = (rail: SamRockRail): string => t(SAMROCK_RAIL_LABEL_KEYS[rail]);

  const chooserMessage = (chooser: SamRockChooser): string => {
    const walletName = chooser.existingWallet.name;
    switch (chooser.variant) {
      case 'default':
        return t('samRockChooserMessage', { walletName });
      case 'pending':
        return t('samRockChooserMessagePending', { walletName });
      case 'limit':
        return t('samRockChooserMessageLimit', { walletName });
    }
  };

  const chooserActions = (chooser: SamRockChooser) => {
    switch (chooser.variant) {
      case 'default':
        return {
          primaryButtonText: t('createWallet'),
          onPrimaryButtonPress: flow.chooseNewWallet,
          secondaryButtonText: t('samRockScreenUseExistingWalletButton'),
          onSecondaryButtonPress: flow.chooseExistingWallet,
        };
      case 'pending':
        return {
          primaryButtonText: t('samRockScreenUseExistingWalletButton'),
          onPrimaryButtonPress: flow.chooseExistingWallet,
          secondaryButtonText: t('createWallet'),
          onSecondaryButtonPress: flow.chooseNewWallet,
        };
      case 'limit':
        return {
          primaryButtonText: t('samRockScreenUseExistingWalletButton'),
          onPrimaryButtonPress: flow.chooseExistingWallet,
          secondaryButtonText: t('cancel'),
          onSecondaryButtonPress: flow.dismissChooser,
        };
    }
  };

  const resultSheet = (): ResultSheetContent | null => {
    switch (flow.phase) {
      case 'success':
        return {
          title: t('samRockSetupCompleteTitle'),
          message: t('samRockSetupCompleteMessage', { host }),
          icon: <AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />,
          iconVariant: 'info',
        };
      case 'partial': {
        const partial = flow.outcome?.kind === 'partial' ? flow.outcome : null;
        return {
          title: t('samRockSetupPartialTitle'),
          message: t('samRockSetupPartialMessage', {
            rails: (partial?.succeeded ?? []).map(railLabel).join(', '),
            host,
          }),
          details: partial ? formatSamRockServerDetail(t, host, partial.failedDetail) : undefined,
          icon: warningIcon,
          iconVariant: 'warning',
        };
      }
      case 'maybeComplete':
        return {
          title: t('samRockSetupMaybeCompleteTitle'),
          message: t('samRockSetupMaybeCompleteMessage'),
          icon: <AquaIcon.infoCircle color={theme.colors.textSecondary} size={24} />,
          iconVariant: 'normal',
        };
      case 'confirm':
      case 'chooser':
      case 'working':
      case 'failed':
        return null;
    }
  };

  const result = resultSheet();
  const failureContent = flow.failure ? formatErrorSheet(flow.failure.error) : null;
  const canRetryInPlace = flow.failure?.retry === 'inPlace';

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <StatusBar barStyle={theme.type === 'light' ? 'dark-content' : 'light-content'} />
      <AquaTopAppBar
        title={t('samRockConfirmAppBarTitle')}
        showCloseButton={false}
        onBackPressed={flow.exitFlow}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.messageModule}>
          <AquaRingedIcon icon={warningIcon} variant="warning" />
          <View style={styles.textBlock}>
            <AquaText.h4Medium
              text={t('samRockConfirmTitle')}
              color={theme.colors.textPrimary}
              textAlign="center"
            />
            <AquaText.body1
              text={confirmMessage}
              color={theme.colors.textSecondary}
              textAlign="center"
              style={styles.message}
            />
          </View>
        </View>
      </ScrollView>

      <View style={styles.ctas}>
        <AquaButton.primary
          text={t('samRockConfirmSendButton')}
          onPress={flow.send}
          isLoading={isWorking}
          disabled={!flow.canSend}
        />
        <AquaButton.secondary text={t('cancel')} onPress={flow.exitFlow} disabled={isWorking} />
      </View>

      {flow.chooser && (
        <AquaModalSheet
          visible={sheetsVisible && flow.phase === 'chooser'}
          onClose={flow.dismissChooser}
          title={t('samRockScreenCreateWalletTitle')}
          message={chooserMessage(flow.chooser)}
          icon={<AquaIcon.wallet color={theme.colors.textTertiary} size={24} />}
          iconVariant="normal"
          {...chooserActions(flow.chooser)}
        />
      )}

      {result && (
        <AquaModalSheet
          visible={sheetsVisible}
          onClose={flow.gotIt}
          title={result.title}
          message={result.message}
          expandableDetails={result.details}
          primaryButtonText={t('commonGotIt')}
          onPrimaryButtonPress={flow.gotIt}
          secondaryButtonText={flow.showStartBackup ? t('backupInviteButtonNext') : undefined}
          onSecondaryButtonPress={flow.showStartBackup ? flow.startBackup : undefined}
          icon={result.icon}
          iconVariant={result.iconVariant}
          isDismissible={false}
        />
      )}

      {flow.failure && failureContent && (
        <AquaModalSheet
          visible={sheetsVisible && flow.phase === 'failed'}
          onClose={flow.exitFlow}
          title={t('samRockSetupFailedTitle')}
          message={failureContent.message}
          expandableDetails={failureContent.detail}
          primaryButtonText={canRetryInPlace ? t('tryAgain') : t('samRockScanAgain')}
          onPrimaryButtonPress={canRetryInPlace ? flow.tryAgain : flow.scanAgain}
          secondaryButtonText={t('commonContactSupport')}
          onSecondaryButtonPress={flow.contactSupport}
          icon={warningIcon}
          iconVariant="warning"
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.m1,
    paddingTop: spacing.m1,
  },
  messageModule: {
    alignItems: 'center',
    paddingVertical: spacing.xl1,
    paddingHorizontal: spacing.m3,
    gap: spacing.m2,
  },
  textBlock: {
    alignItems: 'center',
    gap: spacing.s,
  },
  message: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
  ctas: {
    paddingHorizontal: spacing.m1,
    paddingTop: spacing.m1,
    paddingBottom: spacing.m3,
    gap: spacing.m1,
  },
});
