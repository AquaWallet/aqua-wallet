/**
 * AQUA - React Native App
 *
 * A React Native application for AQUA with Aqua UI components
 */

// Plugin registry must be imported before navigation setup so plugin screens
// are registered before routes.tsx is evaluated.
import './src/plugins/registry';

import React, { useEffect } from 'react';

import { StatusBar, Platform, Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import RNBootSplash from 'react-native-bootsplash';
import SystemNavigationBar from 'react-native-system-navigation-bar';
import { AquaThemeProvider, AquaToastProvider, useAquaTheme, useAquaToast } from './src';
import { RootNavigator } from './src/navigation';
import { AquaPrimitiveColors } from './src/theme/colors';
import {
  AppLockProvider,
  ModalProvider,
  ScanResultProvider,
  SweepKeyProvider,
} from './src/contexts';
import { I18nSync } from './src/i18n/I18nSync';
import { logger } from './src/utils/logger';
import { FlagPngCapturer } from './src/components/CountryFlag';
import { RippleProcessing } from './src/screens/shared';
import { LockedWalletModal } from './src/screens/auth/LockedWalletModal';
import {
  useRegions,
  useApp,
  deepLinkService,
  backupReminderService,
  useTranslation,
} from './src/services';
import { useWalletSettings } from './src/services';
import { getCurrencyIsoCodes } from './src/services/price';

const LOG_TAG = 'App';

/**
 * App Content Component
 * Must be inside AquaThemeProvider to access theme
 */
const AppContent: React.FC = () => {
  const { setThemeMode, setThemeSkin } = useAquaTheme();
  const { currentWallet, initStatus, clearElectrumFallbackNotice } = useApp();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();
  const walletId = currentWallet?.id || '';
  const { themeMode: savedThemeMode, themeSkin: savedThemeSkin } = useWalletSettings(walletId);

  // Get region ISO codes for flag PNG capture
  const { isoCodes: regionIsoCodes, isLoading: regionsLoading } = useRegions();

  // Combine region codes with currency codes (e.g., 'EU' for EUR)
  const isoCodes = [...new Set([...regionIsoCodes, ...getCurrencyIsoCodes()])];

  // Sync saved theme from database to context on load
  // Note: useWalletSettings uses sync access pattern, settings are available immediately
  useEffect(() => {
    if (walletId) {
      logger.log(LOG_TAG, `Applying saved theme: mode=${savedThemeMode} skin=${savedThemeSkin}`);
      setThemeMode(savedThemeMode);
      setThemeSkin(savedThemeSkin);
    }
  }, [savedThemeMode, savedThemeSkin, walletId, setThemeMode, setThemeSkin]);

  // Match the splash screen: light status bar icons over its blue, and the navigation bar in
  // the same blue. The window is edge-to-edge, so the bar backgrounds are the screens' own.
  useEffect(() => {
    StatusBar.setBarStyle('light-content');

    // Set Android navigation bar to aqua blue
    if (Platform.OS === 'android') {
      SystemNavigationBar.setBarColor(AquaPrimitiveColors.aquaBlue300, {
        bar: 'navigation',
        style: 'light',
      });
    }
  }, []);

  // Listen for incoming deep links (bitcoin:, lightning:, liquidnetwork:, aqua://)
  useEffect(() => {
    backupReminderService.init();
    deepLinkService.init();
    return () => deepLinkService.dispose();
  }, []);

  // Surface a one-time notice if a broken custom Electrum server forced an
  // automatic revert to the default server during startup.
  useEffect(() => {
    if (initStatus.electrumFallbackNotice) {
      showToast(t(initStatus.electrumFallbackNotice));
      clearElectrumFallbackNotice();
    }
  }, [initStatus.electrumFallbackNotice, showToast, clearElectrumFallbackNotice, t]);

  // Hide native splash screen when navigation is ready
  const handleNavigationReady = () => {
    // Small delay to ensure smooth transition
    setTimeout(() => {
      RNBootSplash.hide({ fade: true });
      logger.log(LOG_TAG, 'Native splash hidden');
    }, 50);
  };

  return (
    <>
      {/* Capture flag SVGs to PNG cache in background */}
      {!regionsLoading && isoCodes.length > 0 && <FlagPngCapturer isoCodes={isoCodes} />}
      <RootNavigator onReady={handleNavigationReady} />
      {/* Blocking overlay for the whole duration of an automatic GDK cache
          recovery — can start at any moment during normal use, not just an
          explicit action, so touches must be absorbed rather than queued.
          Uses RN's native Modal (like AquaModalSheet) rather than a plain
          sibling View, since a modal-presented screen elsewhere in the app
          renders on its own native layer that a simple zIndex won't beat.
          The same overlay covers the one-time Flutter data migration on first launch. */}
      <Modal
        visible={!!initStatus.isRecoveringGdkCache || !!initStatus.isMigratingFlutterData}
        animationType="fade"
        statusBarTranslucent
      >
        {/* A Modal renders in its own native tree, outside the navigator's safe-area provider. */}
        <SafeAreaProvider>
          <RippleProcessing
            title={
              initStatus.isMigratingFlutterData
                ? t('loadingTitleMigrating')
                : t('loadingTitleLoading')
            }
          />
        </SafeAreaProvider>
      </Modal>
      <LockedWalletModal />
    </>
  );
};

/**
 * Main App Component
 * Wraps content with theme provider
 */
const App: React.FC = () => {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AquaThemeProvider themeMode="system" themeSkin="default">
        <AquaToastProvider>
          <ModalProvider>
            <ScanResultProvider>
              <AppLockProvider>
                <SweepKeyProvider>
                  <I18nSync />
                  <AppContent />
                </SweepKeyProvider>
              </AppLockProvider>
            </ScanResultProvider>
          </ModalProvider>
        </AquaToastProvider>
      </AquaThemeProvider>
    </GestureHandlerRootView>
  );
};

export default App;
