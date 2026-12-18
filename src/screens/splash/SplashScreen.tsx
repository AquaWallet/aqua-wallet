import React, { useEffect, useRef, useState } from 'react';
import { Alert, View, StyleSheet, Animated, StatusBar } from 'react-native';
import {
  initialWindowMetrics,
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import type { RouteProp } from '@react-navigation/native';
import { useAppNavigation, useRoute, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useNavigationBarColor } from '../../hooks';
import { useApp, useErrorMessage, useTranslation } from '../../services';
import { spacing } from '../../theme';
import { AquaPrimitiveColors } from '../../theme/colors';
import { logger } from '../../utils/logger';
import { AquaIcon } from '../../components';
import { routeIntoWallet } from '../shared/routeIntoWallet';
import {
  WalletProcessingScreen,
  WalletProcessType,
  type WaterFillHandle,
} from '../shared/WalletProcessingScreen';
import { OnboardingCtas } from './OnboardingCtas';
import {
  SPLASH_LOGO_HEIGHT,
  SPLASH_LOGO_WIDTH,
  logoTransitionTiming,
  splashLogoWindowTop,
} from './splashLogo';

const LOG_TAG = 'SplashScreen';

const MIN_SPLASH_MS = 300;

const MAX_INIT_WAIT_MS = 7000;

export const SplashScreen: React.FC = () => {
  const navigation = useAppNavigation();
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SPLASH>>();
  const deleteWalletId = route.params?.deleteWalletId;
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { initialize, deleteWallet, initStatus, currentWallet, wallets } = useApp();
  const [logoTranslateY] = useState(() => new Animated.Value(0));
  const [ctaOpacity] = useState(() => new Animated.Value(0));
  const [minDelayComplete, setMinDelayComplete] = useState(false);
  const [maxTimeoutReached, setMaxTimeoutReached] = useState(false);
  const [isOnboarding, setIsOnboarding] = useState(false);
  const [deleteAttempt, setDeleteAttempt] = useState(0);
  const [walletDeletion, setWalletDeletion] = useState<'none' | 'running' | 'failed'>(
    deleteWalletId === undefined ? 'none' : 'running',
  );
  const routeDecidedRef = useRef(false);
  const deleteInFlightRef = useRef(false);
  const isMountedRef = useRef(true);
  const fillRef = useRef<WaterFillHandle>(null);

  // Centre against the full app window to match the native splash on Android <= 34,
  // where the RN root is laid out between the system bars.
  const windowInsets = initialWindowMetrics?.insets ?? insets;
  const isInsideSystemBars = frame.y >= windowInsets.top;
  const windowHeight = frame.y + frame.height + (isInsideSystemBars ? windowInsets.bottom : 0);
  const splashLogoTop = splashLogoWindowTop(windowHeight) - frame.y;
  const topLogoTranslateY = insets.top + spacing.xl1 - splashLogoTop;

  useNavigationBarColor(AquaPrimitiveColors.aquaBlue300, isOnboarding ? 'dark' : 'light');

  useEffect(() => {
    initialize().catch(error => {
      logger.error(LOG_TAG, 'Initialization error:', error);
    });

    const minTimer = setTimeout(() => {
      setMinDelayComplete(true);
    }, MIN_SPLASH_MS);

    const maxTimer = setTimeout(() => {
      if (routeDecidedRef.current) {
        return;
      }
      setMaxTimeoutReached(true);
      logger.warn(
        LOG_TAG,
        `Maximum timeout (${MAX_INIT_WAIT_MS}ms) reached, proceeding without complete initialization`,
      );
    }, MAX_INIT_WAIT_MS);

    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, [initialize]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // The delete always runs to completion; only its state updates stop once the splash is gone.
  useEffect(() => {
    if (deleteWalletId === undefined || walletDeletion !== 'running' || deleteInFlightRef.current) {
      return;
    }
    deleteInFlightRef.current = true;

    deleteWallet(deleteWalletId)
      .then(async () => {
        await fillRef.current?.finish();
        if (isMountedRef.current) setWalletDeletion('none');
      })
      .catch(error => {
        logger.error(LOG_TAG, 'Failed to delete wallet', error);
        if (!isMountedRef.current) return;
        // A failed delete can leave the wallet listed without its seed, so never route back into it.
        setWalletDeletion('failed');
        Alert.alert(
          t('error'),
          formatError(error),
          [
            {
              text: t('tryAgain'),
              onPress: () => {
                setDeleteAttempt(attempt => attempt + 1);
                setWalletDeletion('running');
              },
            },
          ],
          { cancelable: false },
        );
      })
      .finally(() => {
        deleteInFlightRef.current = false;
      });
  }, [deleteWalletId, walletDeletion, deleteWallet, t, formatError]);

  useEffect(() => {
    if (!minDelayComplete || walletDeletion !== 'none' || routeDecidedRef.current) {
      return;
    }

    // Every route waits for wallet presence, or an existing wallet reads as absent and a funded
    // user lands on Create/Restore. appService determines it before it reports an init error.
    const shouldProceed =
      initStatus.walletCheckComplete === true &&
      (initStatus.isComplete || maxTimeoutReached || initStatus.error != null);
    if (!shouldProceed) {
      return;
    }

    routeDecidedRef.current = true;
    const hasWallet = currentWallet !== null || wallets.length > 0;

    logger.log(LOG_TAG, `hasWallet: ${hasWallet}`);

    if (hasWallet) {
      routeIntoWallet(navigation, {
        walletId: currentWallet?.id,
        alignLogoWithPasscode: () =>
          new Promise(resolve =>
            logoTransitionTiming(logoTranslateY, topLogoTranslateY).start(() => resolve()),
          ),
      }).catch(error => logger.error(LOG_TAG, 'Failed to open the wallet', error));
    } else {
      setIsOnboarding(true);
    }
  }, [
    initStatus,
    currentWallet,
    wallets,
    minDelayComplete,
    walletDeletion,
    maxTimeoutReached,
    navigation,
    logoTranslateY,
    topLogoTranslateY,
  ]);

  useEffect(() => {
    if (!isOnboarding) {
      return;
    }

    Animated.parallel([
      logoTransitionTiming(logoTranslateY, topLogoTranslateY),
      logoTransitionTiming(ctaOpacity, 1),
    ]).start();
  }, [isOnboarding, topLogoTranslateY, logoTranslateY, ctaOpacity]);

  // Keep visible on failure; remount on retry to restart the drain animation.
  if (walletDeletion !== 'none') {
    return (
      <WalletProcessingScreen
        key={deleteAttempt}
        type={WalletProcessType.DELETE}
        fillRef={fillRef}
      />
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: AquaPrimitiveColors.aquaBlue300 }]}>
      <StatusBar barStyle={isOnboarding ? 'dark-content' : 'light-content'} />
      <Animated.View
        style={[styles.logo, { top: splashLogoTop, transform: [{ translateY: logoTranslateY }] }]}
      >
        <AquaIcon.aquaLogoText
          width={SPLASH_LOGO_WIDTH}
          height={SPLASH_LOGO_HEIGHT}
          color={AquaPrimitiveColors.palatinateBlue750}
        />
      </Animated.View>
      {isOnboarding && (
        <View style={StyleSheet.absoluteFill}>
          <OnboardingCtas opacity={ctaOpacity} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
  },
  logo: {
    position: 'absolute',
  },
});
