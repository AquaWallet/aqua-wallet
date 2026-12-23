import React, { useState } from 'react';
import { View, StyleSheet, Platform, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaListItem,
  AquaToggle,
  AquaIcon,
  AquaModalSheet,
} from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import { usePinAuth } from '../../services/pin/hooks/usePinAuth';
import { useAppSettings, useTranslation, useUtils } from '../../services';
import { useAfterHidden } from '../../hooks';

export const SecuritySettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const [isAddPasscodeWarningVisible, setIsAddPasscodeWarningVisible] = useState(false);
  const { afterHidden, onHidden: handleWarningHidden } = useAfterHidden();
  const { isPinEnabled, biometricState, toggleBiometric } = usePinAuth();
  const { autoLockDuration } = useAppSettings();
  const { date } = useUtils();

  const handleBiometricToggle = async () => {
    if (biometricState.isAvailable) {
      await toggleBiometric();
    } else {
      // Biometrics not enrolled — open device settings
      if (Platform.OS === 'android') {
        Linking.sendIntent('android.settings.SECURITY_SETTINGS').catch(() =>
          Linking.openSettings(),
        );
      } else {
        Linking.openSettings();
      }
    }
  };

  const handlePinToggle = () => {
    if (!isPinEnabled) {
      setIsAddPasscodeWarningVisible(true);
    } else {
      navigation.navigate(Routes.CHECK_PIN, {
        mode: 'remove',
        canCancel: true,
      });
    }
  };

  const handleCloseWarning = () => {
    setIsAddPasscodeWarningVisible(false);
  };

  const handleViewSeedPhrase = () => {
    afterHidden(() => navigation.navigate(Routes.WALLET_PHRASE_WARNING, { isOnboarding: false }));
    handleCloseWarning();
  };

  const handleSavedSeedPhrase = () => {
    afterHidden(() => navigation.navigate(Routes.SETUP_PIN));
    handleCloseWarning();
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('securitySettingsTitle')} onBackPressed={() => navigation.goBack()} />

      <View style={styles.mainContent}>
        <View
          style={[
            styles.listContainer,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          {biometricState.isDeviceSupported && (
            <AquaListItem
              title={t('settingsScreenItemBiometricAuth')}
              subtitle={!isPinEnabled ? t('securitySettingsBiometricRequiresPasscode') : undefined}
              iconLeading={
                <AquaIcon.biometricFingerprint size={24} color={theme.colors.textSecondary} />
              }
              iconTrailing={
                <AquaToggle
                  value={biometricState.isEnabled}
                  onValueChange={handleBiometricToggle}
                  disabled={!isPinEnabled}
                />
              }
              onTap={isPinEnabled ? handleBiometricToggle : undefined}
              backgroundColor={theme.colors.surfacePrimary}
              showSeparator
            />
          )}

          <AquaListItem
            title={t('settingsScreenItemPin')}
            iconLeading={<AquaIcon.passcode color={theme.colors.textSecondary} />}
            iconTrailing={<AquaToggle value={isPinEnabled} onValueChange={handlePinToggle} />}
            onTap={handlePinToggle}
            backgroundColor={theme.colors.surfacePrimary}
            showSeparator={isPinEnabled}
          />

          {isPinEnabled && (
            <AquaListItem
              title={t('autoLockSettingsTitle')}
              iconLeading={<AquaIcon.lock color={theme.colors.textSecondary} />}
              subtitleTrailing={date.autoLockDuration(autoLockDuration)}
              iconTrailing={
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              }
              onTap={() => navigation.navigate(Routes.AUTO_LOCK_SETTINGS)}
              backgroundColor={theme.colors.surfacePrimary}
            />
          )}
        </View>
      </View>

      <AquaModalSheet
        visible={isAddPasscodeWarningVisible}
        onClose={handleCloseWarning}
        onHidden={handleWarningHidden}
        icon={<AquaIcon.warning color={theme.colors.textInverse} />}
        iconVariant="warning"
        title={t('settingsSecurityAddPasscode')}
        message={t('securitySettingsAddPasscodeWarningMessage')}
        primaryButtonText={t('settingsScreenItemPhrase')}
        onPrimaryButtonPress={handleViewSeedPhrase}
        secondaryButtonText={t('pinScreenSavedSeed')}
        onSecondaryButtonPress={handleSavedSeedPhrase}
        isDismissible={true}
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
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
