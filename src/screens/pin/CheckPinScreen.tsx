import React, { useCallback, useState } from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { BiometricPromptBlur, PinEntryView, useAquaToast } from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import { usePinAuth, useTranslation } from '../../services';
import { useBlockNavigation, useNavigationBarColor } from '../../hooks';
import { AquaPrimitiveColors } from '../../theme/colors';
import { logger } from '../../utils/logger';

const LOG_TAG = 'CheckPin';

export const CheckPinScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.CHECK_PIN>>();
  const {
    mode = 'verify',
    onSuccess,
    canCancel = true,
    onCancel,
    fadeInContent,
    allowBiometricUnlock = false,
  } = route.params ?? {};

  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { showToast } = useAquaToast();
  const { removePin, biometricState, authenticateWithBiometric } = usePinAuth();

  const [isVerifying, setIsVerifying] = useState(false);
  const [isBiometricPending, setIsBiometricPending] = useState(false);

  const showBiometricKey =
    allowBiometricUnlock && biometricState.isEnabled && biometricState.isAvailable;

  // Prevent exit during verification so a late success cannot unlock after leaving.
  const allowExit = useBlockNavigation(!canCancel || isVerifying);

  useNavigationBarColor(AquaPrimitiveColors.aquaBlue300, 'light');

  const handleSuccess = useCallback(async () => {
    allowExit();

    try {
      switch (mode) {
        case 'verify':
          if (onSuccess) {
            onSuccess();
          } else {
            navigation.goBack();
          }
          break;

        case 'remove':
          await removePin();
          showToast(t('pinScreenPasscodeRemoved'));
          navigation.goBack();
          break;
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Post-verification step failed', error);
    }
  }, [mode, onSuccess, navigation, allowExit, removePin, showToast, t]);

  const handleBiometricUnlock = useCallback(async () => {
    setIsBiometricPending(true);
    const success = await authenticateWithBiometric();
    setIsBiometricPending(false);
    if (!success) {
      logger.log(LOG_TAG, 'Biometric retry cancelled/failed, staying on passcode');
      return;
    }
    handleSuccess();
  }, [authenticateWithBiometric, handleSuccess]);

  const handleRecover = useCallback(() => {
    // The phrase check finishes with a reset that removes this screen, which the block would stop.
    allowExit();
    navigation.navigate(Routes.WALLET_RESTORE_INPUT, { mode: 'unlockPin' });
  }, [allowExit, navigation]);

  const handleBack = useCallback(() => {
    if (!canCancel) return;
    allowExit();
    if (onCancel) {
      onCancel();
      return;
    }
    navigation.goBack();
  }, [canCancel, allowExit, onCancel, navigation]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <PinEntryView
        onSuccess={handleSuccess}
        onCancel={canCancel ? handleBack : undefined}
        onBiometricUnlock={showBiometricKey ? handleBiometricUnlock : undefined}
        biometricUnlockEnabled={!isBiometricPending}
        onVerifyingChange={setIsVerifying}
        fadeInContent={fadeInContent}
        // Only the gate in front of Home: a cancelable check runs inside an unlocked session,
        // where leaving for the seed entry would switch off auto-lock and lead to Home.
        onRecover={canCancel ? undefined : handleRecover}
      />
      {isBiometricPending && <BiometricPromptBlur />}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.aquaBlue300,
  },
});
