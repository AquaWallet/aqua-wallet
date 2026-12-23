import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaChip,
  AquaDivider,
  AquaIcon,
  AquaListItem,
  AquaModalSheet,
  AquaText,
  AquaTextField,
  AquaToggle,
  AquaTopAppBar,
} from '../../components';
import { Routes, useAppNavigation } from '../../navigation';
import {
  useAccount,
  useApp,
  useAuthGuard,
  useErrorMessage,
  FeatureFlagKeys,
  RemoteFlagKeys,
  type RemoteFlagKey,
  useFeatureFlags,
  useWalletSettings,
  WalletSettingKeys,
  useTranslation,
} from '../../services';
// Direct import — debug-only screen, no useDatabase() hook exists
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { databaseService } from '../../services/database/DatabaseService';
import { AnkaraEnvironment, isAnkaraEnvironmentAllowed } from '../../config/ankaraConfig';
import { CUSTOM_REQUEST_HEADER_NAME } from '../../config/urls';
import { useAquaTheme } from '../../theme/theme';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ExperimentalFeatures';

interface FeatureFlagDef {
  key: string;
  title: string;
}

interface DebugScreenDef {
  title: string;
  icon: React.ReactNode;
  onTap: () => void;
}

export const ExperimentalFeaturesScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const {
    flags,
    setFlag,
    remoteSetupReady,
    remoteFlags,
    setRemoteFlagOverride,
    ankaraEnvironment,
    setAnkaraEnvironment,
    customRequestHeader,
    setCustomRequestHeader,
  } = useFeatureFlags();
  const { currentWallet } = useApp();
  const { withAuth } = useAuthGuard();
  const { region, deleteValue: deleteWalletSetting } = useWalletSettings(currentWallet?.id ?? '');
  const { signOut: signOutJan3Account } = useAccount();
  const { formatError } = useErrorMessage();
  const [showRecreateConfirm, setShowRecreateConfirm] = useState(false);
  const [showRecreateSuccess, setShowRecreateSuccess] = useState(false);
  // Typed text is saved on blur or submit, not per keystroke; the stored value loads async.
  const [customHeaderDraft, setCustomHeaderDraft] = useState(customRequestHeader);

  useEffect(() => {
    setCustomHeaderDraft(customRequestHeader);
  }, [customRequestHeader]);

  const handleSaveCustomHeader = useCallback(async () => {
    if (customHeaderDraft.trim() === customRequestHeader) return;
    try {
      await setCustomRequestHeader(customHeaderDraft);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to save custom request header', error);
      Alert.alert(t('error'), formatError(error));
    }
  }, [customHeaderDraft, customRequestHeader, setCustomRequestHeader, t, formatError]);

  const FEATURE_FLAGS: FeatureFlagDef[] = [
    { key: FeatureFlagKeys.notifications, title: t('notificationsSettingsScreenTitle') },
    { key: FeatureFlagKeys.mockMarketplaceTiles, title: t('experimentalMockMarketplaceTiles') },
    {
      key: FeatureFlagKeys.customElectrumUrlEnabled,
      title: t('experimentalCustomElectrumUrlEnabled'),
    },
    { key: 'gdkCacheAutoRecoveryEnabled', title: t('experimentalGdkCacheAutoRecovery') },
    { key: FeatureFlagKeys.lnurlWithdrawEnabled, title: t('experimentalLnurlWithdraw') },
    {
      key: FeatureFlagKeys.lnSwapSkipCooperativeRefund,
      title: t('experimentalSkipCooperativeRefund'),
    },
    { key: FeatureFlagKeys.bitcoinChipSweepEnabled, title: t('experimentalBitcoinChipSweep') },
    {
      key: FeatureFlagKeys.backupReminderCountdown,
      title: t('experimentalBackupReminderCountdown'),
    },
  ];

  const ANKARA_ENV_OPTIONS: { value: AnkaraEnvironment; label: string }[] = [
    { value: AnkaraEnvironment.PROD, label: t('experimentalAnkaraEnvironmentProd') },
    { value: AnkaraEnvironment.STAGING, label: t('experimentalAnkaraEnvironmentStaging') },
    { value: AnkaraEnvironment.LOCAL, label: t('experimentalAnkaraEnvironmentLocal') },
  ].filter(option => isAnkaraEnvironmentAllowed(option.value));

  const REMOTE_FLAG_OVERRIDES: { key: RemoteFlagKey; title: string }[] = [
    { key: RemoteFlagKeys.lnAddress, title: t('experimentalForceLnAddress') },
    { key: RemoteFlagKeys.sideShiftBtcLusdt, title: t('experimentalSideShiftSwap') },
  ];

  const handleClearRegion = useCallback(async () => {
    await deleteWalletSetting(WalletSettingKeys.region);
  }, [deleteWalletSetting]);

  const handleRecreateDatabase = useCallback(async () => {
    setShowRecreateConfirm(false);
    try {
      await databaseService.recreateDatabase();
      setShowRecreateSuccess(true);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to recreate database', error);
      Alert.alert(t('error'), formatError(error));
    }
  }, [t, formatError]);

  const iconColor = theme.colors.textSecondary;
  const trailingChevron = <AquaIcon.chevronForward size={18} color={iconColor} />;

  const debugScreens: DebugScreenDef[] = __DEV__
    ? [
        {
          title: t('experimentalLnAddressGift'),
          icon: <AquaIcon.lightning size={24} color={iconColor} />,
          onTap: () => navigation.navigate(Routes.LN_ADDRESS_GIFT, { debug: true }),
        },
        {
          title: t('testSettingsScreenSectionTitle'),
          icon: <AquaIcon.tool size={24} color={iconColor} />,
          onTap: () => navigation.navigate(Routes.TESTING),
        },
        {
          title: t('experimentalLiquidTestChip'),
          icon: <AquaIcon.tool size={24} color={iconColor} />,
          onTap: () => navigation.navigate(Routes.LIQUID_TEST_CHIP),
        },
      ]
    : [];

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('settingsScreenItemExperimentalFeatures')}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView style={styles.mainContent}>
        <AquaText.body1
          text={t('experimentalFeatureToggles')}
          style={{ ...styles.sectionHeader, color: iconColor }}
        />
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          {FEATURE_FLAGS.map((flag, index) => (
            <React.Fragment key={flag.key}>
              <AquaListItem
                title={flag.title}
                iconTrailing={
                  <AquaToggle
                    value={flags[flag.key] ?? false}
                    onValueChange={value => void setFlag(flag.key, value)}
                  />
                }
                backgroundColor={theme.colors.surfacePrimary}
              />
              {index < FEATURE_FLAGS.length - 1 && (
                <AquaDivider color={theme.colors.surfaceBackground} />
              )}
            </React.Fragment>
          ))}
        </View>

        <AquaText.body1
          text={t('experimentalAnkaraEnvironment')}
          style={{ ...styles.sectionHeader, color: iconColor }}
        />
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          {ANKARA_ENV_OPTIONS.map((option, index) => (
            <React.Fragment key={option.value}>
              <AquaListItem
                title={option.label}
                iconTrailing={
                  ankaraEnvironment === option.value ? (
                    <AquaIcon.checkCircle size={20} color={theme.colors.accentSuccess} />
                  ) : undefined
                }
                onTap={() => {
                  if (option.value === ankaraEnvironment) return;
                  // JAN3 auth tokens are tied to a specific backend environment — the current
                  // wallet's session is invalid against the new one. Other wallets are signed
                  // out reactively (AccountService.initialize()'s 401 handling) next time
                  // they're switched to.
                  void withAuth(() => {
                    void signOutJan3Account();
                    void setAnkaraEnvironment(option.value);
                  });
                }}
                backgroundColor={theme.colors.surfacePrimary}
              />
              {index < ANKARA_ENV_OPTIONS.length - 1 && (
                <AquaDivider color={theme.colors.surfaceBackground} />
              )}
            </React.Fragment>
          ))}
        </View>

        <AquaText.body1
          text={t('experimentalCustomHeader')}
          style={{ ...styles.sectionHeader, color: iconColor }}
        />
        <View
          style={[
            styles.card,
            styles.cardPadded,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          <AquaTextField
            label={t('experimentalCustomHeaderValue')}
            value={customHeaderDraft}
            onChangeText={setCustomHeaderDraft}
            onBlur={() => void handleSaveCustomHeader()}
            onSubmitEditing={() => void handleSaveCustomHeader()}
            assistiveText={t('experimentalCustomHeaderHint', {
              header: CUSTOM_REQUEST_HEADER_NAME,
            })}
            autoCapitalize="none"
            autoCorrect={false}
            // No debounce, so the draft already holds the last keystroke when blur saves it.
            debounceTime={0}
          />
        </View>

        <AquaText.body1
          text={t('experimentalRemoteSetupOverrides')}
          style={{ ...styles.sectionHeader, color: iconColor }}
        />
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          {REMOTE_FLAG_OVERRIDES.map((flag, index) => (
            <React.Fragment key={flag.key}>
              <AquaListItem
                title={flag.title}
                iconTrailing={
                  <View style={styles.remoteTrailing}>
                    {remoteSetupReady &&
                      (remoteFlags[flag.key].backend ? (
                        <AquaChip.success label={t('experimentalActive')} compact />
                      ) : (
                        <AquaChip.error label={t('experimentalInactive')} compact />
                      ))}
                    <AquaToggle
                      value={remoteFlags[flag.key].override === true}
                      onValueChange={value =>
                        void setRemoteFlagOverride(flag.key, value ? true : null)
                      }
                    />
                  </View>
                }
                backgroundColor={theme.colors.surfacePrimary}
              />
              {index < REMOTE_FLAG_OVERRIDES.length - 1 && (
                <AquaDivider color={theme.colors.surfaceBackground} />
              )}
            </React.Fragment>
          ))}
        </View>

        <AquaText.body1
          text={t('experimentalDeveloperTools')}
          style={{ ...styles.sectionHeader, color: iconColor }}
        />
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          <AquaListItem
            title={t('settingsScreenItemLogs')}
            iconLeading={<AquaIcon.export size={24} color={iconColor} />}
            iconTrailing={trailingChevron}
            onTap={() => navigation.navigate(Routes.LOGGER)}
            backgroundColor={theme.colors.surfacePrimary}
          />
          <AquaDivider color={theme.colors.surfaceBackground} />
          <AquaListItem
            title={t('experimentalDebugDatabase')}
            iconLeading={<AquaIcon.tool size={24} color={iconColor} />}
            iconTrailing={trailingChevron}
            onTap={() => navigation.navigate(Routes.DEBUG_DATABASE)}
            backgroundColor={theme.colors.surfacePrimary}
          />
          <AquaDivider color={theme.colors.surfaceBackground} />
          <AquaListItem
            title={t('experimentalFlutterMigration')}
            iconLeading={<AquaIcon.tool size={24} color={iconColor} />}
            iconTrailing={trailingChevron}
            onTap={() => navigation.navigate(Routes.MIGRATION_DIAGNOSTICS)}
            backgroundColor={theme.colors.surfacePrimary}
          />
          <AquaDivider color={theme.colors.surfaceBackground} />
          <AquaListItem
            title={t('seedQrScreenTitle')}
            iconLeading={<AquaIcon.qrIcon size={24} color={iconColor} />}
            iconTrailing={trailingChevron}
            onTap={() => {
              const walletId = currentWallet?.id;
              if (walletId) {
                withAuth(() => navigation.navigate(Routes.WALLET_RECOVERY_QR, { walletId }));
              }
            }}
            backgroundColor={theme.colors.surfacePrimary}
          />
          <AquaDivider color={theme.colors.surfaceBackground} />
          <AquaListItem
            title={t('experimentalRegionOverride')}
            subtitle={region ?? t('experimentalNotSet')}
            iconLeading={<AquaIcon.map size={24} color={iconColor} />}
            iconTrailing={
              region ? (
                <TouchableOpacity onPress={handleClearRegion}>
                  <AquaIcon.close size={18} color={iconColor} />
                </TouchableOpacity>
              ) : (
                trailingChevron
              )
            }
            onTap={() => navigation.navigate(Routes.REGION_SETTINGS)}
            backgroundColor={theme.colors.surfacePrimary}
          />
          <AquaDivider color={theme.colors.surfaceBackground} />
          <AquaListItem
            title={t('experimentalRecreateDatabase')}
            titleColor={theme.colors.accentDanger}
            iconLeading={<AquaIcon.redo size={24} color={theme.colors.accentDanger} />}
            iconTrailing={trailingChevron}
            onTap={() => setShowRecreateConfirm(true)}
            backgroundColor={theme.colors.surfacePrimary}
          />
        </View>

        {debugScreens.length > 0 && (
          <>
            <AquaText.body1
              text={t('experimentalDebugSection')}
              style={{ ...styles.sectionHeader, color: iconColor }}
            />
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surfacePrimary,
                  ...theme.boxShadow,
                },
              ]}
            >
              {debugScreens.map((item, index) => (
                <React.Fragment key={item.title}>
                  <AquaListItem
                    title={item.title}
                    iconLeading={item.icon}
                    iconTrailing={trailingChevron}
                    onTap={item.onTap}
                    backgroundColor={theme.colors.surfacePrimary}
                  />
                  {index < debugScreens.length - 1 && (
                    <AquaDivider color={theme.colors.surfaceBackground} />
                  )}
                </React.Fragment>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <AquaModalSheet
        visible={showRecreateConfirm}
        onClose={() => setShowRecreateConfirm(false)}
        title={t('experimentalRecreateDatabaseConfirmTitle')}
        message={t('experimentalRecreateDatabaseConfirmMessage')}
        icon={<AquaIcon.warning size={24} color={theme.colors.accentDanger} />}
        iconVariant="danger"
        primaryButtonText={t('experimentalRecreateDatabaseConfirmButton')}
        onPrimaryButtonPress={handleRecreateDatabase}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={() => setShowRecreateConfirm(false)}
      />

      <AquaModalSheet
        visible={showRecreateSuccess}
        onClose={() => setShowRecreateSuccess(false)}
        title={t('experimentalRecreateDatabaseSuccessTitle')}
        message={t('experimentalRecreateDatabaseSuccessMessage')}
        icon={<AquaIcon.checkCircle size={24} color={theme.colors.accentSuccess} />}
        iconVariant="success"
        primaryButtonText={t('done')}
        onPrimaryButtonPress={() => setShowRecreateSuccess(false)}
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
    paddingTop: 16,
  },
  sectionHeader: {
    marginBottom: 8,
    marginLeft: 4,
  },
  cardPadded: {
    padding: 16,
  },
  card: {
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 24,
  },
  remoteTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
