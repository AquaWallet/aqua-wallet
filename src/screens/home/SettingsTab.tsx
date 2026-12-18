import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Linking, Share } from 'react-native';
import {
  AquaText,
  AquaLink,
  AquaIcon,
  AquaListItem,
  AquaCard,
  AquaModalSheet,
  WalletTile,
} from '../../components';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle } from '../../theme/rtl';
import { useModal, ModalType } from '../../contexts';
import { useAppNavigation, Routes } from '../../navigation';
import { useNavBarContentInset } from '../../components/BottomNavBar/BottomNavBar';
import {
  useApp,
  useAppSettings,
  useWalletSettings,
  useRegions,
  formatFingerprint,
  BlockExplorers,
  useAccount,
  AppSettingKeys,
  FeatureFlagKeys,
  useTranslation,
  useFeatureFlags,
} from '../../services';
import {
  AQUA_DOWNLOAD_URL,
  AQUA_INSTAGRAM_URL,
  AQUA_PRIVACY_URL,
  AQUA_TELEGRAM_URL,
  AQUA_TERMS_OF_SERVICE_URL,
  AQUA_TWITTER_URL,
  AQUA_WEBSITE_URL,
} from '../../config/urls';
import DeviceInfo from 'react-native-device-info';
import { version } from '../../../package.json';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SettingsTab';

export const SettingsTab: React.FC = () => {
  const { theme } = useAquaTheme();
  const settingsChevron = <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />;
  const navigation = useAppNavigation();
  const navBarContentInset = useNavBarContentInset();
  const { currentWallet } = useApp();
  const { flags } = useFeatureFlags();
  const enableElectrumServer = flags[FeatureFlagKeys.customElectrumUrlEnabled] ?? false;
  const { t } = useTranslation();

  const { languageCode, jan3CardExpanded, customElectrumServerEnabled, setValue } =
    useAppSettings();
  const walletId = currentWallet!.id;
  const { region, displayUnit, referenceCurrency, currentTheme, blockExplorer } =
    useWalletSettings(walletId);

  const { regions } = useRegions();

  const currentRegion = region ? regions.find(r => r.iso === region)?.name ?? '' : '';
  const currentExplorer = BlockExplorers.find(e => e.id === blockExplorer)?.name || blockExplorer;

  const { isAuthenticated, profile, signOut } = useAccount();
  const showJan3Card = isAuthenticated || jan3CardExpanded;

  const { currentModal, setCurrentModal } = useModal();
  const isLogoutVisible = currentModal === ModalType.JAN3_LOGOUT_CONFIRM;

  // Build number is immutable for the app's lifetime; compute once on mount.
  const buildNumber = useMemo(() => DeviceInfo.getBuildNumber(), []);

  const handleSignOut = useCallback(() => {
    setCurrentModal(ModalType.JAN3_LOGOUT_CONFIRM);
  }, [setCurrentModal]);

  const handleConfirmSignOut = useCallback(() => {
    setCurrentModal(ModalType.NONE);
    signOut();
  }, [setCurrentModal, signOut]);

  const handleCancelSignOut = () => {
    setCurrentModal(ModalType.NONE);
  };

  const handleInviteFriends = useCallback(() => {
    Share.share({ message: t('settingsInviteFriendsMessage', { url: AQUA_DOWNLOAD_URL }) }).catch(
      err => logger.error(LOG_TAG, 'Failed to share invite', err),
    );
  }, [t]);

  const handleWalletPressed = () => {
    navigation.navigate(Routes.STORED_WALLETS);
  };

  const handleOpenUrl = (url: string) => {
    Linking.openURL(url).catch(err => logger.error(LOG_TAG, 'Failed to open URL', err));
  };

  return (
    <>
      <AquaTopAppBar title={t('settings')} showBackButton={false} showCloseButton={false} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, useDirectionStyle()]}
        showsVerticalScrollIndicator={false}
        bounces={true}
      >
        <WalletTile
          walletName={currentWallet?.name || ''}
          isShowingFingerprint={true}
          fingerprint={formatFingerprint(currentWallet?.id || '')}
          onWalletPressed={handleWalletPressed}
        />

        <View style={{ height: theme.spacing.m2 }} />

        {showJan3Card && (
          <AquaCard.surface borderRadius={8} style={styles.jan3CardContainer}>
            <View style={styles.jan3TopSection}>
              <TouchableOpacity
                style={styles.jan3HeaderLeft}
                onPress={
                  isAuthenticated ? () => navigation.navigate(Routes.ACCOUNT_SETTINGS) : undefined
                }
                activeOpacity={isAuthenticated ? 0.7 : 1}
              >
                <View
                  style={[
                    styles.jan3IconCircle,
                    {
                      backgroundColor: theme.colors.surfaceSecondary,
                      borderColor: theme.colors.surfaceBorderSecondary,
                    },
                  ]}
                >
                  <AquaIcon.jan3Logo
                    size={24}
                    mainColor={theme.colors.textPrimary}
                    secondaryColor={theme.colors.textSecondary}
                  />
                </View>
                <View style={{ width: theme.spacing.m1 }} />
                <View style={styles.jan3TextContainer}>
                  <AquaText.body1SemiBold text={t('jan3AccountTitle')} />
                  <AquaText.body2Medium
                    text={
                      isAuthenticated && profile
                        ? profile.email
                        : t('settingsJan3UnlockMoreFeatures')
                    }
                    color={theme.colors.textSecondary}
                  />
                </View>
              </TouchableOpacity>
              {isAuthenticated ? (
                settingsChevron
              ) : (
                <TouchableOpacity
                  onPress={() => setValue(AppSettingKeys.jan3CardExpanded, 'false')}
                >
                  <AquaIcon.close size={18} color={theme.colors.textTertiary} />
                </TouchableOpacity>
              )}
            </View>
            <View
              style={[styles.jan3Divider, { backgroundColor: theme.colors.surfaceBackground }]}
            />
            {isAuthenticated ? (
              <View style={styles.jan3AuthenticatedButtons}>
                <TouchableOpacity style={styles.jan3HalfButton} onPress={handleInviteFriends}>
                  <AquaText.body2SemiBold text={t('jan3InviteFriends')} />
                </TouchableOpacity>
                <View
                  style={[
                    styles.jan3VerticalDivider,
                    { backgroundColor: theme.colors.surfaceBackground },
                  ]}
                />
                <TouchableOpacity style={styles.jan3HalfButton} onPress={handleSignOut}>
                  <AquaText.body2SemiBold text={t('jan3LogOut')} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.jan3BottomSection}
                onPress={() => navigation.navigate(Routes.JAN3_LOGIN, { returnTo: Routes.HOME })}
              >
                <AquaText.body2SemiBold text={t('loginScreenTitle')} textAlign="center" />
              </TouchableOpacity>
            )}
          </AquaCard.surface>
        )}

        {showJan3Card && <View style={{ height: theme.spacing.m1 }} />}

        {/* Wallet Settings Section */}
        <View style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
          <AquaListItem
            iconLeading={<AquaIcon.infoCircle color={theme.colors.textSecondary} />}
            title={t('walletDetails')}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.WALLET_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.assets color={theme.colors.textSecondary} />}
            title={t('manageAssets')}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.MANAGE_ASSETS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.tool color={theme.colors.textSecondary} />}
            title={t('settingsScreenSectionAdvanced')}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.ADVANCED_SETTINGS)}
            showSeparator={!showJan3Card}
          />
          {!showJan3Card && (
            <AquaListItem
              iconLeading={
                <AquaIcon.jan3Logo
                  size={24}
                  mainColor={theme.colors.textSecondary}
                  dashColor={theme.colors.textSecondary}
                />
              }
              title={t('jan3AccountTitle')}
              iconTrailing={settingsChevron}
              onTap={() => setValue(AppSettingKeys.jan3CardExpanded, 'true')}
            />
          )}
        </View>

        <View style={{ height: theme.spacing.m2 }} />

        <AquaText.body1SemiBold text={t('appSettingsTitle')} />

        <View style={{ height: theme.spacing.m1 }} />

        {/* App Settings Section */}
        <View style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
          <AquaListItem
            iconLeading={<AquaIcon.globe color={theme.colors.textSecondary} />}
            title={t('region')}
            subtitleTrailing={currentRegion}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.REGION_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.language color={theme.colors.textSecondary} />}
            title={t('language')}
            subtitleTrailing={languageCode.toUpperCase()}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.LANGUAGE_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.banknote color={theme.colors.textSecondary} />}
            title={t('unitAndCurrencySettingsTitle')}
            subtitleTrailing={`${displayUnit}/${referenceCurrency}`}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.EXCHANGE_RATE_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.palette color={theme.colors.textSecondary} />}
            title={t('settingsScreenItemTheme')}
            subtitleTrailing={currentTheme}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.THEMES_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.cube color={theme.colors.textSecondary} />}
            title={t('blockExplorerSettingsTitle')}
            subtitleTrailing={currentExplorer}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.BLOCK_EXPLORER_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.edit color={theme.colors.textSecondary} />}
            title={t('notesSettingsScreenTitle')}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.NOTES_SETTINGS)}
            showSeparator
          />
          <AquaListItem
            iconLeading={<AquaIcon.lock color={theme.colors.textSecondary} />}
            title={t('securitySettingsTitle')}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.SECURITY_SETTINGS)}
          />
        </View>

        <View style={{ height: theme.spacing.m2 }} />

        {/* Contact Support */}
        <View style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
          <AquaListItem
            iconLeading={<AquaIcon.helpSupport color={theme.colors.textSecondary} />}
            title={t('commonContactSupport')}
            iconTrailing={settingsChevron}
            onTap={() => navigation.navigate(Routes.HELP_SUPPORT)}
          />
          {enableElectrumServer && (
            <AquaListItem
              iconLeading={<AquaIcon.p2p color={theme.colors.textSecondary} />}
              title={t('electrumServer')}
              subtitleTrailing={t(customElectrumServerEnabled ? 'custom' : 'defaultElectrumServer')}
              iconTrailing={settingsChevron}
              onTap={() => navigation.navigate(Routes.ELECTRUM_SERVER_SETTINGS)}
            />
          )}
        </View>

        <View style={{ height: 40 }} />

        <View style={styles.footer}>
          <AquaText.caption1SemiBold
            text={t('settingsFooterDevelopedBy')}
            color={theme.colors.textPrimary}
          />

          <View style={{ height: theme.spacing.s }} />

          <AquaIcon.jan3TextLogo size={77} color={theme.colors.textPrimary} />

          <View style={{ height: theme.spacing.m3 }} />

          <AquaLink
            text={t('jan3TermsCheckboxTerms')}
            color={theme.colors.textPrimary}
            onPress={() => handleOpenUrl(AQUA_TERMS_OF_SERVICE_URL)}
          />

          <View style={{ height: theme.spacing.m2 }} />

          <AquaLink
            text={t('privacyPolicy')}
            color={theme.colors.textPrimary}
            onPress={() => handleOpenUrl(AQUA_PRIVACY_URL)}
          />

          <View style={{ height: theme.spacing.m3 }} />

          <View style={styles.socialLinks}>
            <TouchableOpacity onPress={() => handleOpenUrl(AQUA_WEBSITE_URL)}>
              <AquaIcon.web color={theme.colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => handleOpenUrl(AQUA_TWITTER_URL)}>
              <AquaIcon.twitter color={theme.colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => handleOpenUrl(AQUA_INSTAGRAM_URL)}>
              <AquaIcon.instagram color={theme.colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => handleOpenUrl(AQUA_TELEGRAM_URL)}>
              <AquaIcon.telegram color={theme.colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={{ height: theme.spacing.m3 }} />

          <View
            style={[styles.divider, { backgroundColor: theme.colors.surfaceBorderSecondary }]}
          />

          <View style={{ height: theme.spacing.m3 }} />

          <AquaText.body2Medium
            text={t('settingsAppVersion', { version, build: buildNumber })}
            color={theme.colors.textTertiary}
            textAlign="center"
          />

          <View style={{ height: navBarContentInset }} />
        </View>
      </ScrollView>

      <AquaModalSheet
        visible={isLogoutVisible}
        onClose={handleCancelSignOut}
        title={t('settingsJan3LogoutTitle')}
        message={t('settingsJan3LogoutMessage')}
        primaryButtonText={t('jan3LogOut')}
        onPrimaryButtonPress={handleConfirmSignOut}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={handleCancelSignOut}
        illustration={
          <AquaIcon.jan3Logo
            size={88}
            mainColor={theme.colors.textPrimary}
            secondaryColor={theme.colors.textSecondary}
          />
        }
      />
    </>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  jan3CardContainer: {
    overflow: 'hidden',
  },
  jan3TopSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  jan3Divider: {
    height: 1,
  },
  jan3BottomSection: {
    paddingVertical: 15,
  },
  jan3IconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jan3HeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  jan3TextContainer: {
    flex: 1,
  },
  jan3AuthenticatedButtons: {
    flexDirection: 'row',
  },
  jan3HalfButton: {
    flex: 1,
    paddingVertical: 15,
    alignItems: 'center',
  },
  jan3VerticalDivider: {
    width: 1,
    height: 48,
  },
  settingsGroup: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  footer: {
    alignItems: 'center',
  },
  socialLinks: {
    flexDirection: 'row',
    gap: spacing.m2,
  },
  divider: {
    height: 1,
    width: '100%',
  },
});
