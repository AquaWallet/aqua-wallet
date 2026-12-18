/**
 * - Hosts the bottom-tab router (Wallet/Swap/Marketplace/Settings) and 7 of the 12
 *   ModalContext-driven modal sheets (wallet restored/created, backup verified, swap
 *   initiated/complete/failed, JAN3 account linked).
 * - The rest (wallet delete/deleted, add-passcode warning, backup quiz failed, JAN3 logout
 *   confirm) share the same ModalContext state but render locally from their own screens
 *   (WalletDetailsScreen, SecuritySettingsScreen, BackupQuizScreen, SettingsTab).
 * - One local sheet: the one-time notice that the Flutter biometric-only lock was dropped.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  useAppNavigation,
  useRoute,
  useIsFocused,
  useNavigationState,
  Routes,
  HomeTab,
} from '../../navigation';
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
import { useModal, ModalType } from '../../contexts';
import { logger } from '../../utils/logger';
import { AquaModalSheet } from '../../components';
import { useNavigationBarColor } from '../../hooks';

const LOG_TAG = 'HomeScreen';

// Covers an entry with no transition event; a sheet opened mid-transition leaves Home undrawn.
const APPEAR_FALLBACK_MS = 1500;

type BiometricNoticeAnswer = 'addPasscode' | 'notNow';

const HOME_SHEETS = [
  ModalType.WALLET_RESTORED,
  ModalType.WALLET_CREATED,
  ModalType.BACKUP_VERIFIED,
  ModalType.SWAP_INITIATED,
  ModalType.SWAP_COMPLETE,
  ModalType.SWAP_FAILED,
  ModalType.JAN3_ACCOUNT_LINKED,
] as const;
type HomeSheet = (typeof HOME_SHEETS)[number];
const isHomeSheet = (type: ModalType): type is HomeSheet =>
  (HOME_SHEETS as readonly ModalType[]).includes(type);

export const HomeScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const [selectedTab, setSelectedTab] = useState<HomeTab>(HomeTab.WALLET);
  const { fiatValuation, isLoading: isWalletLoading, refetch: refetchWallet } = useWallet();
  const { currentModal, setCurrentModal, swapError, swapErrorDetail, swapOrderId, swapRetry } =
    useModal();
  const { currentWallet, getLiquidNetwork, getBitcoinNetwork } = useApp();
  const networkStatus = useConnectionHealth(getLiquidNetwork(), getBitcoinNetwork());
  const { region, balanceVisibility, setValue } = useWalletSettings(currentWallet?.id ?? '');
  const isBalanceVisible = balanceVisibility === 'visible';
  const { format } = useUtils();
  const { t } = useTranslation();
  const route = useRoute();

  useRegisterLightningAddress(currentWallet?.id);

  const autoRefresh = useThrottledRefresh(refetchWallet);

  const prefetchMarketplaceTiles = useMarketplaceTilesPrefetch();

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
    currentModal === ModalType.NONE &&
    (!isBackupReminderLoadPending || isBiometricNoticeOnScreen);
  useEffect(() => {
    if (showBiometricNotice) setIsBiometricNoticeOnScreen(true);
  }, [showBiometricNotice]);

  // A reset keeps the replaced Home mounted through its exit; a sheet it opens then is unmounted
  // still open, which can leave Android's tabs undrawn and untappable until a restart.
  const isInStack = useNavigationState(state => state.routes.some(r => r.key === route.key));
  // Prevent Android Home from fading when sheets open during its entrance animation.
  const isModalShown = (type: ModalType) =>
    (hasAppeared || (!isFocused && isInStack)) && currentModal === type;

  // currentModal clears as a sheet starts closing; its Modal and blur are gone only at onHidden.
  const [homeSheetOnScreen, setHomeSheetOnScreen] = useState<HomeSheet | null>(null);
  const shownHomeSheet =
    isHomeSheet(currentModal) && isModalShown(currentModal) ? currentModal : null;
  useEffect(() => {
    if (shownHomeSheet) setHomeSheetOnScreen(shownHomeSheet);
  }, [shownHomeSheet]);
  const homeSheet = (type: HomeSheet) => ({
    visible: isModalShown(type),
    onHidden: () => setHomeSheetOnScreen(onScreen => (onScreen === type ? null : onScreen)),
  });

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
  const isReminderBlocked =
    currentModal !== ModalType.NONE ||
    homeSheetOnScreen !== null ||
    showBiometricNotice ||
    biometricNoticeAnswer !== null;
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

  // Set retry params before SwapTab mounts.
  const handleTrySwapAgain = useCallback(() => {
    if (swapRetry) {
      navigation.setParams({
        swapDeliverAssetId: swapRetry.deliverAssetId,
        swapReceiveAssetId: swapRetry.receiveAssetId,
        swapAmount: swapRetry.amount,
      });
    }
    setSelectedTab(HomeTab.SWAP);
    setCurrentModal(ModalType.NONE);
  }, [swapRetry, navigation, setCurrentModal]);

  const handleContactSupport = useCallback(() => {
    setCurrentModal(ModalType.NONE);
    navigation.navigate(Routes.HELP_SUPPORT);
  }, [setCurrentModal, navigation]);

  const handleViewSwapReceipt = useCallback(() => {
    if (!swapOrderId) {
      return;
    }
    setCurrentModal(ModalType.NONE);
    navigation.navigate(Routes.SWAP_ORDER_DETAIL, { orderId: swapOrderId });
  }, [setCurrentModal, navigation, swapOrderId]);

  useNavigationBarColor(theme.colors.surfaceBackground, theme.type === 'light' ? 'dark' : 'light');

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
        return (
          <WalletTab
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
        {selectedTab === HomeTab.WALLET && (
          <AquaHeader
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
          />
        )}
        {renderTabContent()}
      </SafeAreaView>

      <AquaNavBar items={navItems} />

      <AquaModalSheet
        {...homeSheet(ModalType.WALLET_RESTORED)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeWalletRestoredTitle')}
        message={t('homeWalletRestoredMessage')}
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={() => setCurrentModal(ModalType.NONE)}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="info"
      />

      <AquaModalSheet
        {...homeSheet(ModalType.WALLET_CREATED)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeWalletCreatedTitle')}
        message={t('homeWalletCreatedMessage')}
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={() => setCurrentModal(ModalType.NONE)}
        secondaryButtonText={t('backupSeedPhrase')}
        onSecondaryButtonPress={() => {
          setCurrentModal(ModalType.NONE);
          // Not via the reminder screen: leaving that one counts as a skip.
          navigation.navigate(Routes.WALLET_PHRASE_WARNING, { isOnboarding: true });
        }}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="info"
      />

      <AquaModalSheet
        {...homeSheet(ModalType.BACKUP_VERIFIED)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeBackupVerifiedTitle')}
        message={t('homeBackupVerifiedMessage')}
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={() => setCurrentModal(ModalType.NONE)}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="info"
      />

      <AquaModalSheet
        {...homeSheet(ModalType.SWAP_INITIATED)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeSwapInitiatedTitle')}
        message={t('homeSwapInitiatedMessage')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={() => setCurrentModal(ModalType.NONE)}
        secondaryButtonText={swapOrderId ? t('commonSwapViewReceipt') : undefined}
        onSecondaryButtonPress={swapOrderId ? handleViewSwapReceipt : undefined}
        icon={<AquaIcon.pending color={theme.colors.textSecondary} size={24} />}
        iconVariant="normal"
      />

      {/* Swap Complete Modal (atomic swaps) */}
      <AquaModalSheet
        {...homeSheet(ModalType.SWAP_COMPLETE)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeSwapCompleteTitle')}
        message={t('homeSwapCompleteMessage')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={() => setCurrentModal(ModalType.NONE)}
        secondaryButtonText={swapOrderId ? t('commonSwapViewReceipt') : undefined}
        onSecondaryButtonPress={swapOrderId ? handleViewSwapReceipt : undefined}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="info"
      />

      <AquaModalSheet
        {...homeSheet(ModalType.SWAP_FAILED)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeSwapFailedTitle')}
        message={swapError ?? t('somethingWentWrongPeriod')}
        expandableDetails={swapErrorDetail || undefined}
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={handleTrySwapAgain}
        secondaryButtonText={t('commonContactSupport')}
        onSecondaryButtonPress={handleContactSupport}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />

      {/* JAN3 Account Linked Modal — shown after successful login/OTP verification */}
      <AquaModalSheet
        {...homeSheet(ModalType.JAN3_ACCOUNT_LINKED)}
        onClose={() => setCurrentModal(ModalType.NONE)}
        title={t('homeJan3AccountTitle')}
        message={t('homeJan3AccountMessage')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={() => setCurrentModal(ModalType.NONE)}
        illustration={
          <AquaIcon.jan3Logo
            size={88}
            mainColor={theme.colors.textPrimary}
            secondaryColor={theme.colors.textSecondary}
          />
        }
      />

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
});
