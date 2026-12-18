import React, { useCallback, useState } from 'react';
import { View, StyleSheet, ScrollView, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaText,
  AquaListItem,
  AquaCard,
  AquaIcon,
  AquaButton,
  AquaInfoSheet,
  LnAddressEditBottomSheet,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import { Routes } from '../../navigation/types';
import {
  useApp,
  useAccount,
  IS_LN_ADDRESS_EDIT_AVAILABLE,
  useFeatureFlags,
  useLightningAddress,
  useTranslation,
} from '../../services';
import { AQUA_DOWNLOAD_URL } from '../../config/urls';
import { logger } from '../../utils/logger';

const LOG_TAG = 'AccountSettings';

export const AccountSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { currentWallet } = useApp();
  const { profile, isAuthenticated, isLoading, signOut } = useAccount();
  const { isLnAddressEnabled } = useFeatureFlags();
  const lnAddress = useLightningAddress();
  const [showLnDisabledModal, setShowLnDisabledModal] = useState(false);
  const [showLnEditSheet, setShowLnEditSheet] = useState(false);

  const isBoundToOtherWallet =
    profile?.fingerprint != null && profile.fingerprint !== currentWallet?.id;
  const profileLnUsername = isBoundToOtherWallet ? undefined : profile?.ln_username;

  const lnUsername = lnAddress?.address ?? profileLnUsername;
  const lnAddressActivated =
    lnUsername != null && (lnAddress?.isActive ?? profile?.ln_address_toggled === true);
  const lnAddressPendingActivation = lnUsername != null && !lnAddressActivated;

  const handleInviteFriends = useCallback(() => {
    Share.share({
      message: t('settingsInviteFriendsMessage', { url: AQUA_DOWNLOAD_URL }),
    }).catch(err => logger.error(LOG_TAG, 'Failed to share invite', err));
  }, [t]);

  const handleLogOut = useCallback(async () => {
    try {
      await signOut();
      navigation.pop();
    } catch (err) {
      logger.error(LOG_TAG, 'Failed to sign out', err);
    }
  }, [signOut, navigation]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar showBackButton onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaText.h4Medium text={t('jan3AccountTitle')} />
        <View style={{ height: theme.spacing.s }} />
        <AquaText.body1
          text={t('accountSettingsSubtitle')}
          color={theme.colors.textSecondary}
          style={{ lineHeight: AquaParagraphLineHeight.body1 }}
        />
        <View style={{ height: theme.spacing.m2 }} />

        <AquaCard.surface borderRadius={8} style={styles.profileCard}>
          <AquaListItem
            title={t('jan3AccountTitle')}
            subtitle={profile?.email}
            titleColor={theme.colors.textSecondary}
            subtitleColor={theme.colors.textSecondary}
            backgroundColor={theme.colors.surfacePrimary}
            showSeparator={lnAddressActivated || lnAddressPendingActivation}
          />
          {lnAddressPendingActivation && (
            <>
              <View style={[styles.rowGap, { backgroundColor: theme.colors.surfaceBackground }]} />
              <AquaListItem
                title={t('lightningAddressWelcomeViewButton')}
                titleColor={theme.colors.accentBrand}
                backgroundColor={theme.colors.surfacePrimary}
                iconTrailing={
                  <AquaIcon.chevronForward size={18} color={theme.colors.accentBrand} />
                }
                onTap={() => navigation.navigate(Routes.LN_ADDRESS_GIFT)}
              />
            </>
          )}
          {lnAddressActivated && (
            <>
              <View style={[styles.rowGap, { backgroundColor: theme.colors.surfaceBackground }]} />
              <AquaListItem
                title={t('lightningAddressTitle')}
                subtitle={lnUsername}
                titleColor={theme.colors.textSecondary}
                subtitleColor={theme.colors.textSecondary}
                backgroundColor={theme.colors.surfacePrimary}
                iconTrailing={
                  !isLnAddressEnabled ? (
                    <AquaIcon.warning size={18} color={theme.colors.accentWarning} />
                  ) : IS_LN_ADDRESS_EDIT_AVAILABLE ? (
                    <AquaIcon.edit size={18} color={theme.colors.textSecondary} />
                  ) : undefined
                }
                onTap={
                  !isLnAddressEnabled
                    ? () => setShowLnDisabledModal(true)
                    : IS_LN_ADDRESS_EDIT_AVAILABLE
                    ? () => setShowLnEditSheet(true)
                    : undefined
                }
              />
            </>
          )}
        </AquaCard.surface>

        <View style={{ height: theme.spacing.m2 }} />

        <AquaCard.surface borderRadius={8}>
          <AquaListItem
            title={t('jan3InviteFriends')}
            titleColor={theme.colors.accentBrand}
            iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.accentBrand} />}
            onTap={handleInviteFriends}
            backgroundColor={theme.colors.surfacePrimary}
          />
        </AquaCard.surface>
      </ScrollView>

      {isAuthenticated && (
        <View style={styles.buttonContainer}>
          <AquaButton.secondary
            text={t('jan3LogOut')}
            onPress={handleLogOut}
            isLoading={isLoading}
          />
        </View>
      )}

      {IS_LN_ADDRESS_EDIT_AVAILABLE && lnUsername != null && (
        <LnAddressEditBottomSheet
          visible={showLnEditSheet}
          currentUsername={lnUsername}
          onClose={() => setShowLnEditSheet(false)}
        />
      )}

      <AquaInfoSheet
        visible={showLnDisabledModal}
        onClose={() => setShowLnDisabledModal(false)}
        title={t('accountSettingsLnAddressDisabledTitle')}
        intro={t('accountSettingsLnAddressDisabledMessage')}
        primaryButtonText={t('ok')}
        onPrimaryButtonPress={() => setShowLnDisabledModal(false)}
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
    padding: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  buttonContainer: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
  },
  profileCard: {
    overflow: 'hidden',
  },
  rowGap: {
    height: 1,
  },
});
