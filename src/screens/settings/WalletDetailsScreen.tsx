import React, { useRef, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaIcon,
  AquaListItem,
  AquaTopAppBar,
  AquaModalSheet,
} from '../../components';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useApp, formatFingerprint, useAuthGuard, useTranslation, useUtils } from '../../services';
import { AquaPrimitiveColors } from '../../theme/colors';
import { logger } from '../../utils/logger';
import { WalletProcessingScreen, WalletProcessType, type WaterFillHandle } from '../shared';
import { useAfterHidden, useBlockNavigation } from '../../hooks';

const LOG_TAG = 'WalletDetails';

type WalletDetailsRouteProp = RouteProp<RootStackParamList, typeof Routes.WALLET_SETTINGS>;

export const WalletDetailsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const route = useRoute<WalletDetailsRouteProp>();
  const { currentWallet, deleteWallet, wallets } = useApp();
  const [sheet, setSheet] = useState<'deleteConfirm' | 'deleted' | null>(null);
  const { withAuth } = useAuthGuard();
  const { date } = useUtils();
  const [isDeleting, setIsDeleting] = useState(false);
  const fillRef = useRef<WaterFillHandle>(null);
  const { afterHidden, onHidden: handleConfirmHidden } = useAfterHidden();
  useBlockNavigation(isDeleting);

  const walletId = route.params?.walletId;
  const wallet = walletId ? wallets.find(w => w.id === walletId) ?? currentWallet : currentWallet;
  const isCurrentWallet = currentWallet?.id === wallet?.id;
  const samRockLinks = wallet?.samRockLinks ?? [];
  const samRockHosts = samRockLinks.map(link => link.host).join(', ');
  const deleteWarning = t('deleteWalletWarning', {
    walletName: wallet?.name || t('walletDetailsThisWallet'),
  });

  const formatLinkedAt = (linkedAt: string): string | undefined => {
    const linkedAtMs = Date.parse(linkedAt);
    return Number.isNaN(linkedAtMs) ? undefined : date.expirationDate(linkedAtMs);
  };

  const handleEditWallet = () => {
    if (wallet) {
      navigation.navigate(Routes.EDIT_WALLET, { walletId: wallet.id });
    }
  };

  const handleViewSeedPhrase = () => {
    if (wallet) {
      navigation.navigate(Routes.WALLET_PHRASE_WARNING, {
        isOnboarding: false,
        walletId: wallet.id,
      });
    }
  };

  const handleWatchOnlyExport = () => {
    withAuth(() => navigation.navigate(Routes.WATCH_ONLY_LIST));
  };

  const handleDeleteWallet = () => {
    setSheet('deleteConfirm');
  };

  const performDelete = async () => {
    if (!wallet) return;
    if (wallets.length === 1) {
      // The splash runs the delete, so no wallet-dependent screen is mounted while the wallet goes.
      navigation.reset({
        index: 0,
        routes: [{ name: Routes.SPLASH, params: { deleteWalletId: wallet.id } }],
      });
      return;
    }
    try {
      setIsDeleting(true);
      await deleteWallet(wallet.id);
      await fillRef.current?.finish();
      setIsDeleting(false);
      setSheet('deleted');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to delete wallet', error);
      setIsDeleting(false);
    }
  };

  // After the sheet: the auth guard may open the PIN screen.
  const handleConfirmDelete = () => {
    if (!wallet) return;
    afterHidden(() => withAuth(() => performDelete()));
    setSheet(null);
  };

  const handleSuccessModalClose = () => {
    setSheet(null);
  };

  // Resetting while the sheet still closes unmounts its Modal open, which can freeze Android's tabs.
  const handleSuccessModalHidden = () => {
    navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] });
  };

  const handleCancelDelete = () => {
    setSheet(null);
  };

  if (isDeleting) {
    return <WalletProcessingScreen type={WalletProcessType.DELETE} fillRef={fillRef} />;
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar title={t('walletDetails')} onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
          <AquaListItem
            iconLeading={<AquaIcon.biometricFingerprint color={theme.colors.textSecondary} />}
            title={t('walletDetailsWalletIdLabel')}
            subtitleTrailing={wallet?.id ? formatFingerprint(wallet.id) : '—'}
            showSeparator
          />

          <AquaListItem
            iconLeading={<AquaIcon.edit color={theme.colors.textSecondary} />}
            title={t('editWallet')}
            iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
            onTap={handleEditWallet}
            showSeparator
          />

          <AquaListItem
            iconLeading={<AquaIcon.key color={theme.colors.textSecondary} />}
            title={t('settingsScreenItemPhrase')}
            iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
            onTap={handleViewSeedPhrase}
            showSeparator={isCurrentWallet}
          />

          {isCurrentWallet && (
            <AquaListItem
              iconLeading={<AquaIcon.eyeOpen color={theme.colors.textSecondary} />}
              title={t('walletSettingsScreenItemWatchOnlyExport')}
              iconTrailing={
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              }
              onTap={handleWatchOnlyExport}
            />
          )}
        </View>

        {samRockLinks.length > 0 && (
          <>
            <View style={{ height: theme.spacing.m2 }} />
            <View style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
              {samRockLinks.map((link, index) => (
                <AquaListItem
                  key={link.host}
                  iconLeading={<AquaIcon.btcPay color={theme.colors.textSecondary} />}
                  title={t('samRockLinkRowTitle')}
                  titleTrailing={link.host}
                  subtitle={formatLinkedAt(link.linkedAt)}
                  showSeparator={index < samRockLinks.length - 1}
                />
              ))}
            </View>
          </>
        )}

        <View style={{ height: theme.spacing.m2 }} />

        <View style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
          <AquaListItem
            iconLeading={<AquaIcon.danger color={theme.colors.accentDanger} />}
            title={t('deleteWallet')}
            titleColor={theme.colors.accentDanger}
            iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.accentDanger} />}
            onTap={handleDeleteWallet}
          />
        </View>
      </ScrollView>

      <AquaModalSheet
        visible={sheet === 'deleteConfirm'}
        onClose={handleCancelDelete}
        onHidden={handleConfirmHidden}
        icon={<AquaIcon.danger size={24} color={AquaPrimitiveColors.white} />}
        iconVariant="danger"
        title={t('areYouSure')}
        message={
          samRockHosts
            ? `${deleteWarning}\n\n${t('samRockDeleteWalletWarning', { host: samRockHosts })}`
            : deleteWarning
        }
        messageTertiary={t('thisActionIsPermanent')}
        primaryButtonText={t('deleteWallet')}
        primaryButtonVariant="error"
        onPrimaryButtonPress={handleConfirmDelete}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={handleCancelDelete}
        isDismissible={true}
      />

      <AquaModalSheet
        visible={sheet === 'deleted'}
        onClose={handleSuccessModalClose}
        onHidden={handleSuccessModalHidden}
        title={t('walletDeletedModalTitle')}
        message={t('walletDeletedModalBody')}
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={handleSuccessModalClose}
        icon={<AquaIcon.checkCircle color={AquaPrimitiveColors.white} size={24} />}
        iconVariant="success"
        isDismissible={false}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.m1,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  settingsGroup: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
