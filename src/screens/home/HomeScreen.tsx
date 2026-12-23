import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, useRoute, useIsFocused, Routes, HomeTab } from '../../navigation';
import { AquaNavBar, AquaNavBarItemConfig } from '../../components/BottomNavBar/BottomNavBar';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { AquaHeader } from '../../components/Header/AquaHeader';
import { AquaHealthChecker } from '../../components/HealthChecker/AquaHealthChecker';
import {
  useConnectionHealth,
  useWallet,
  useApp,
  useUtils,
  useWalletSettings,
  useRegisterLightningAddress,
  useTranslation,
  useLightningAddress,
  useFlutterMigration,
  useBackupReminder,
  useMarketplaceTilesPrefetch,
  useFeatureFlags,
  FeatureFlagKeys,
  WalletSettingKeys,
} from '../../services';
import type { BalanceVisibility } from '../../services';
import { usePinAuth } from '../../services/pin/hooks/usePinAuth';
import { WalletTab } from './WalletTab';
import { useRefreshOnReturn } from './useRefreshOnReturn';
import { useThrottledRefresh } from './useThrottledRefresh';
import { SwapTab } from './SwapTab';
import { MarketplaceTab } from './MarketplaceTab';
import { SettingsTab } from './SettingsTab';
import { BackupReminderCountdown } from './BackupReminderCountdown';
import { useAppSheets } from '../../contexts';
import { logger } from '../../utils/logger';
import { AquaModalSheet } from '../../components';
import { useNavigationBarIconStyle } from '../../hooks';

const LOG_TAG = 'HomeScreen';

// Covers an entry with no transition event; a sheet opened mid-transition leaves Home undrawn.
const APPEAR_FALLBACK_MS = 1500;

type BiometricNoticeAnswer = 'addPasscode' | 'notNow';

export const HomeScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const [selectedTab, setSelectedTab] = useState<HomeTab>(HomeTab.WALLET);
  const [headerHeight, setHeaderHeight] = useState(0);
  const { fiatValuation, isLoading: isWalletLoading, refetch: refetchWallet } = useWallet();
  const { isIdle } = useAppSheets();
  const { currentWallet, getLiquidNetwork, getBitcoinNetwork } = useApp();
  const networkStatus = useConnectionHealth(getLiquidNetwork(), getBitcoinNetwork());
  const {
    region,
    balanceVisibility,
    isBackedUp,
    hasReceivedFunds,
    backupReminderSnoozedUntil,
    backupReminderFirstSkipAt,
    setValue,
  } = useWalletSettings(currentWallet?.id ?? '');
  const { flags } = useFeatureFlags();
  const isBalanceVisible = balanceVisibility === 'visible';
  const { format } = useUtils();
  const { t } = useTranslation();
  const route = useRoute();

  useRegisterLightningAddress(currentWallet?.id);

  const autoRefresh = useThrottledRefresh(refetchWallet);

  const prefetchMarketplaceTiles = useMarketplaceTilesPrefetch(region);

  useRefreshOnReturn(() => {
    prefetchMarketplaceTiles();
    // The first load (e.g. after a wallet switch) already reads everything.
    if (isWalletLoading) return;
    autoRefresh.refreshIfDue();
  });

  const lnAddress = useLightningAddress();
  const { biometricNoticeDue, acknowledgeBiometricNotice } = useFlutterMigration();
  const { isPinEnabled } = usePinAuth();

  const isFocused = useIsFocused();
  const {
    isLoadPending: isBackupReminderLoadPending,
    isReminderShownThisLoad,
    takeLoadDecision,
    endLoad: endBackupReminderLoad,
  } = useBackupReminder();

  // Re-armed on every entry: Home can be left before the notice ever showed and come back by a pop.
  const [hasAppeared, setHasAppeared] = useState(false);
  useEffect(() => {
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(fallback);
      fallback = setTimeout(() => setHasAppeared(true), APPEAR_FALLBACK_MS);
    };
    // Mounted under the backup reminder, Home has not appeared until that is gone.
    if (navigation.isFocused()) arm();
    const unsubscribers = [
      navigation.addListener('transitionEnd', event => {
        if (event.data.closing) return;
        clearTimeout(fallback);
        setHasAppeared(true);
      }),
      navigation.addListener('focus', arm),
      navigation.addListener('blur', () => {
        clearTimeout(fallback);
        setHasAppeared(false);
      }),
    ];
    return () => {
      clearTimeout(fallback);
      unsubscribers.forEach(unsubscribe => unsubscribe());
    };
  }, [navigation]);

  const biometricNoticeOwed = biometricNoticeDue && !isPinEnabled && !isReminderShownThisLoad;
  // A new load's reminder decision goes first; a sheet already up stays until it is answered.
  const [isBiometricNoticeOnScreen, setIsBiometricNoticeOnScreen] = useState(false);
  const showBiometricNotice =
    hasAppeared &&
    biometricNoticeOwed &&
    isFocused &&
    isIdle &&
    (!isBackupReminderLoadPending || isBiometricNoticeOnScreen);
  useEffect(() => {
    if (showBiometricNotice) setIsBiometricNoticeOnScreen(true);
  }, [showBiometricNotice]);

  // Set on an answer and cleared once the sheet is gone, so nothing navigates while it closes.
  const [biometricNoticeAnswer, setBiometricNoticeAnswer] = useState<BiometricNoticeAnswer | null>(
    null,
  );

  const answerBiometricNotice = (answer: BiometricNoticeAnswer) => {
    setBiometricNoticeAnswer(answer);
    void acknowledgeBiometricNotice();
  };

  const handleBiometricNoticeHidden = useCallback(() => {
    if (biometricNoticeAnswer === 'addPasscode') navigation.navigate(Routes.SECURITY_SETTINGS);
    setBiometricNoticeAnswer(null);
    setIsBiometricNoticeOnScreen(false);
  }, [biometricNoticeAnswer, navigation]);

  useEffect(() => {
    if (!lnAddress?.shouldPromptGiftOpen) return;
    if (!isFocused) return;
    if (isBackupReminderLoadPending || isReminderShownThisLoad) return;
    // A push while the notice still closes can freeze mid-transition on Android.
    if (showBiometricNotice || biometricNoticeAnswer !== null) return;
    logger.log(LOG_TAG, 'Re-prompting gift screen (backend requested)');
    navigation.navigate(Routes.LN_ADDRESS_GIFT, { canDismiss: false });
  }, [
    lnAddress?.shouldPromptGiftOpen,
    isFocused,
    navigation,
    showBiometricNotice,
    biometricNoticeAnswer,
    isBackupReminderLoadPending,
    isReminderShownThisLoad,
  ]);

  // A load that lands anywhere but the Wallet tab ends there, so a later visit never interrupts.
  const landedWalletId =
    isFocused && selectedTab === HomeTab.WALLET ? currentWallet?.id ?? null : null;
  // A push while a blurred sheet is still on screen can leave the reminder stuck faded on Android.
  const isReminderBlocked = !isIdle || showBiometricNotice || biometricNoticeAnswer !== null;
  const reminderWalletId = isReminderBlocked ? null : landedWalletId;
  const reminderWalletIdRef = useRef(reminderWalletId);
  reminderWalletIdRef.current = reminderWalletId;

  useEffect(() => {
    if (isBackupReminderLoadPending && !landedWalletId) {
      endBackupReminderLoad('did not land on the Wallet tab');
    }
  }, [landedWalletId, isBackupReminderLoadPending, endBackupReminderLoad]);

  useEffect(() => {
    if (!reminderWalletId || !isBackupReminderLoadPending) return;

    const canShow = () =>
      reminderWalletIdRef.current === reminderWalletId && navigation.isFocused();
    takeLoadDecision(reminderWalletId, canShow)
      .then(isDue => {
        if (!isDue) return;
        logger.log(LOG_TAG, 'Backup reminder due on a new load, showing it');
        navigation.navigate(Routes.WALLET_BACKUP, { walletId: reminderWalletId });
      })
      .catch(error => logger.error(LOG_TAG, 'Failed to show the backup reminder', error));
  }, [reminderWalletId, isBackupReminderLoadPending, takeLoadDecision, navigation]);

  // Switch to the requested tab when returning from a gate screen (e.g. RegionSettings)
  useEffect(() => {
    const params = route.params as { openTab?: HomeTab } | undefined;
    if (params?.openTab === undefined) return;
    setSelectedTab(params.openTab);
    navigation.setParams({ openTab: undefined });
  }, [route.params, navigation]);

  const handleMarketplaceTap = useCallback(() => {
    if (region) {
      setSelectedTab(HomeTab.MARKETPLACE);
    } else {
      navigation.navigate(Routes.REGION_SETTINGS, {
        returnTo: Routes.HOME,
        returnParams: { openTab: HomeTab.MARKETPLACE },
      });
    }
  }, [region, navigation]);

  useNavigationBarIconStyle(theme.type === 'light' ? 'dark' : 'light');

  const navItems: AquaNavBarItemConfig[] = [
    {
      label: t('homeTabWalletTitle'),
      icon: (color, size) => <AquaIcon.home color={color} size={size} />,
      isSelected: selectedTab === HomeTab.WALLET,
      onTap: () => setSelectedTab(HomeTab.WALLET),
    },
    {
      label: t('swap'),
      icon: (color, size) => <AquaIcon.swap color={color} size={size} />,
      isSelected: selectedTab === HomeTab.SWAP,
      onTap: () => setSelectedTab(HomeTab.SWAP),
    },
    {
      label: t('marketplaceTitle'),
      icon: (color, size) => <AquaIcon.marketplace color={color} size={size} />,
      isSelected: selectedTab === HomeTab.MARKETPLACE,
      onTap: handleMarketplaceTap,
    },
    {
      label: t('settings'),
      icon: (color, size) => <AquaIcon.settings color={color} size={size} />,
      isSelected: selectedTab === HomeTab.SETTINGS,
      onTap: () => setSelectedTab(HomeTab.SETTINGS),
    },
  ];

  const renderTabContent = () => {
    switch (selectedTab) {
      case HomeTab.WALLET:
        if (headerHeight === 0) return null;
        return (
          <WalletTab
            contentInsetTop={headerHeight}
            isBalanceVisible={isBalanceVisible}
            isAutoRefreshing={autoRefresh.isRefreshing}
          />
        );
      case HomeTab.SWAP:
        return <SwapTab />;
      case HomeTab.MARKETPLACE:
        return <MarketplaceTab />;
      case HomeTab.SETTINGS:
        return <SettingsTab />;
    }
  };

  const handleWalletPressed = () => {
    logger.log(LOG_TAG, 'Wallet pressed - navigating to StoredWalletsScreen');
    navigation.navigate(Routes.STORED_WALLETS);
  };

  const handleBalanceVisibilityChanged = (visible: boolean) => {
    const nextVisibility: BalanceVisibility = visible ? 'visible' : 'hidden';
    setValue(WalletSettingKeys.balanceVisibility, nextVisibility).catch(err => {
      logger.error(LOG_TAG, 'Failed to persist balanceVisibility', err);
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <StatusBar barStyle={theme.type === 'light' ? 'dark-content' : 'light-content'} />
      <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
        {renderTabContent()}
        {selectedTab === HomeTab.WALLET && (
          <AquaHeader
            style={styles.header}
            onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}
            isBalanceVisible={isBalanceVisible}
            onBalanceVisibilityChanged={handleBalanceVisibilityChanged}
            walletName={currentWallet?.name || ''}
            walletBalance={
              fiatValuation?.total == null
                ? undefined
                : format.fiat(fiatValuation.total, fiatValuation.currency)
            }
            isBalanceLoading={fiatValuation?.total == null}
            onWalletPressed={handleWalletPressed}
            healthChecker={<AquaHealthChecker.short status={networkStatus} />}
            logoAccessory={
              (flags[FeatureFlagKeys.backupReminderCountdown] ?? false) && (
                <BackupReminderCountdown
                  isBackedUp={isBackedUp}
                  hasReceivedFunds={hasReceivedFunds}
                  snoozedUntil={backupReminderSnoozedUntil}
                  firstSkipAt={backupReminderFirstSkipAt}
                />
              )
            }
          />
        )}
      </SafeAreaView>

      <AquaNavBar items={navItems} />

      <AquaModalSheet
        visible={showBiometricNotice}
        onClose={() => answerBiometricNotice('notNow')}
        title={t('migrationBiometricDisabledTitle')}
        message={t('migrationBiometricDisabledMessage')}
        primaryButtonText={t('settingsSecurityAddPasscode')}
        onPrimaryButtonPress={() => answerBiometricNotice('addPasscode')}
        secondaryButtonText={t('notNow')}
        onSecondaryButtonPress={() => answerBiometricNotice('notNow')}
        onHidden={handleBiometricNoticeHidden}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
