import React, { useRef, useState } from 'react';
import { Alert, Animated, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaButton, AquaIcon, AquaLink, AquaModalSheet, AquaText } from '../../components';
import { Routes, useAppNavigation } from '../../navigation';
import { AQUA_PRIVACY_URL, AQUA_TERMS_OF_SERVICE_URL } from '../../config/urls';
import { useApp, useErrorMessage, useFlutterMigration, useTranslation } from '../../services';
import { useAfterTransitionOut, useBlockNavigation, useLaunchUrl } from '../../hooks';
import { spacing } from '../../theme';
import { AquaPrimitiveColors } from '../../theme/colors';
import { useAquaTheme } from '../../theme/theme';
import { logger } from '../../utils/logger';
import { WalletProcessingScreen, WalletProcessType, useWalletSwitchPhase } from '../shared';
import type { WaterFillHandle } from '../shared';
import { routeIntoWallet } from '../shared/routeIntoWallet';

const LOG_TAG = 'OnboardingCtas';

const legalTextProps = {
  color: AquaPrimitiveColors.palatinateBlue750,
  height: 16,
} as const;

const legalLinkTextStyle = { lineHeight: legalTextProps.height };

interface OnboardingCtasProps {
  opacity: Animated.Value;
}

export const OnboardingCtas: React.FC<OnboardingCtasProps> = ({ opacity }) => {
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { createWallet, generateUniqueWalletName, retryFlutterMigration } = useApp();
  const { formatError } = useErrorMessage();
  const { switchPhase, runSwitch, clearSwitchPhase } = useWalletSwitchPhase();
  const [isCreatingWallet, setIsCreatingWallet] = useState(false);
  const fillRef = useRef<WaterFillHandle>(null);
  const [isRetryingMigration, setIsRetryingMigration] = useState(false);
  const { theme } = useAquaTheme();
  const { secureFailureKind, secureNoticeKind, acknowledgeSecureFailureNotice } =
    useFlutterMigration();

  const allowExit = useBlockNavigation(
    isCreatingWallet || isRetryingMigration || switchPhase !== null,
  );
  const afterTransitionOut = useAfterTransitionOut();

  const clearCreatingWallet = () => {
    setIsCreatingWallet(false);
    clearSwitchPhase();
  };

  const handleCreateWallet = async () => {
    if (isCreatingWallet || switchPhase !== null) return;
    setIsCreatingWallet(true);
    try {
      const { walletId } = await createWallet(generateUniqueWalletName(t('walletDefaultName')));
      await runSwitch(walletId);
      await fillRef.current?.finish();
      // The armed blocker must not cancel the region screen's later reset-to-Home.
      allowExit();
      // Clearing now would show the onboarding page under the incoming push.
      afterTransitionOut(clearCreatingWallet);
      navigation.navigate(Routes.EDIT_WALLET, { walletId, isPostCreate: true, prefillName: '' });
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to create wallet', error);
      clearCreatingWallet();
      Alert.alert(t('error'), formatError(error), [{ text: t('ok') }]);
    }
  };

  const handleRetryMigration = async () => {
    if (isRetryingMigration) return;
    acknowledgeSecureFailureNotice();
    setIsRetryingMigration(true);
    let opened = false;
    try {
      // null when no wallet came over; a failed retry brings the sheet back by itself.
      const walletId = await retryFlutterMigration();
      if (walletId !== null) {
        try {
          await runSwitch(walletId);
        } catch (error) {
          // The moved wallets and passcode are loaded by now, so this page must not stay open on them.
          logger.error(LOG_TAG, 'Failed to open the moved wallet', error);
        }
        allowExit();
        await routeIntoWallet(navigation, { walletId });
        opened = true;
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to retry moving the wallets', error);
      Alert.alert(t('error'), formatError(error), [{ text: t('ok') }]);
    } finally {
      // Once routed, the processing screen keeps covering this page until the route replaces it.
      if (!opened) {
        setIsRetryingMigration(false);
        clearSwitchPhase();
      }
    }
  };

  const handleTermsPress = useLaunchUrl(AQUA_TERMS_OF_SERVICE_URL);
  const handlePrivacyPress = useLaunchUrl(AQUA_PRIVACY_URL);

  const handleRestoreWallet = () => {
    navigation.navigate(Routes.WALLET_RESTORE);
  };

  const restoreFromNotice = () => {
    acknowledgeSecureFailureNotice();
    handleRestoreWallet();
  };

  // Keyed on the failure kind, not the notice kind: that one clears while the sheet still slides out.
  const noticeContent =
    secureFailureKind === 'unreadable'
      ? {
          title: t('migrationFailedTitle'),
          message: t('migrationFailedMessage'),
          primaryButtonText: t('migrationFailedRestoreButton'),
          onPrimaryButtonPress: restoreFromNotice,
        }
      : {
          title: t('migrationNotMovedTitle'),
          message: t('migrationNotMovedMessage'),
          primaryButtonText: t('tryAgain'),
          onPrimaryButtonPress: handleRetryMigration,
          secondaryButtonText: t('migrationFailedRestoreButton'),
          onSecondaryButtonPress: restoreFromNotice,
        };

  if (isCreatingWallet) {
    return <WalletProcessingScreen type={WalletProcessType.CREATE} fillRef={fillRef} />;
  }

  if (isRetryingMigration) {
    return <WalletProcessingScreen type={WalletProcessType.MIGRATE} />;
  }

  return (
    <>
      <SafeAreaView style={styles.safeArea} edges={['bottom']} pointerEvents="box-none">
        <Animated.View style={[styles.buttonContainer, { opacity }]}>
          <AquaButton.primary
            text={t('createWallet')}
            onPress={handleCreateWallet}
            backgroundColor={AquaPrimitiveColors.white}
            textColor={AquaPrimitiveColors.palatinateBlue750}
          />

          <View style={styles.buttonSpacer} />

          <AquaButton.tertiary
            text={t('restoreWallet')}
            onPress={handleRestoreWallet}
            textColor={AquaPrimitiveColors.palatinateBlue750}
            borderColor={AquaPrimitiveColors.palatinateBlue750}
          />

          <View style={styles.disclaimerTopSpacer} />

          <View style={styles.disclaimerContainer}>
            <AquaText.body2Medium
              {...legalTextProps}
              text={t('welcomeScreenToSDescription')}
              textAlign="center"
            />
            <View style={styles.disclaimerLinks}>
              <AquaLink
                variant="body2SemiBold"
                color={legalTextProps.color}
                textStyle={legalLinkTextStyle}
                text={t('welcomeScreenToSDescriptionBold')}
                onPress={handleTermsPress}
              />
              <AquaText.body2Medium {...legalTextProps} text={` ${t('and')} `} />
              <AquaLink
                variant="body2SemiBold"
                color={legalTextProps.color}
                textStyle={legalLinkTextStyle}
                text={t('privacyPolicy')}
                onPress={handlePrivacyPress}
              />
              <AquaText.body2Medium {...legalTextProps} text="." />
            </View>
          </View>
        </Animated.View>
      </SafeAreaView>
      <AquaModalSheet
        visible={secureNoticeKind !== null}
        onClose={acknowledgeSecureFailureNotice}
        {...noticeContent}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  buttonContainer: {
    width: '100%',
    paddingHorizontal: spacing.m1,
  },
  buttonSpacer: {
    height: spacing.m1,
  },
  disclaimerTopSpacer: {
    height: spacing.m3,
  },
  disclaimerContainer: {
    alignItems: 'center',
    opacity: 0.8,
    paddingBottom: 13,
  },
  disclaimerLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
