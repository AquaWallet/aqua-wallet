import React, { useState, useCallback, useRef } from 'react';
import { Alert, View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import {
  AquaButton,
  AquaTopAppBar,
  SeedListItem,
  AquaModalSheet,
  AquaIcon,
} from '../../components';
import { useAquaTheme } from '../../theme/theme';
import type { RootStackParamList } from '../../navigation/types';
import { Routes, useAppNavigation } from '../../navigation';
import {
  useApp,
  useErrorMessage,
  useSecureScreen,
  useTranslation,
  WalletAlreadyExistsError,
} from '../../services';
import { useBlockNavigation, useReturnTo } from '../../hooks';
import { logger } from '../../utils/logger';
import { WalletProcessingScreen, WalletProcessType, useWalletSwitchPhase } from '../shared';
import type { WaterFillHandle } from '../shared';

const LOG_TAG = 'RestoreWalletReviewScreen';

export const RestoreWalletReviewScreen: React.FC = () => {
  useSecureScreen();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.WALLET_RESTORE_REVIEW>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { words } = route.params;
  const { restoreWallet, generateUniqueWalletName, currentWallet } = useApp();
  const hasExistingWallet = currentWallet !== null;
  const { hasReturnTo, completeAndReturn } = useReturnTo();
  const { formatErrorWithDetail } = useErrorMessage();
  const { switchPhase, runSwitch, clearSwitchPhase } = useWalletSwitchPhase();

  const [isRestoring, setIsRestoring] = useState(false);
  const fillRef = useRef<WaterFillHandle>(null);
  const [showError, setShowError] = useState(false);
  const [showAlreadyExists, setShowAlreadyExists] = useState(false);

  const allowExit = useBlockNavigation(isRestoring || switchPhase !== null);

  const handleRestoreWallet = useCallback(async () => {
    setIsRestoring(true);

    // Let the processing screen paint (two frames) before the wallet-ID PBKDF2
    // blocks the JS thread — otherwise its layout lands as a visible jump.
    await new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    try {
      const mnemonic = words.join(' ');

      logger.log(LOG_TAG, `Restoring wallet with ${words.length} words...`);

      const walletName = generateUniqueWalletName(t('walletDefaultNameRestored'));
      const result = await restoreWallet(walletName, mnemonic);

      logger.log(LOG_TAG, `✓ Wallet restored successfully: ${result.walletId}`);

      // Switch behind the same animation — naming afterwards is an instant rename.
      try {
        await runSwitch(result.walletId);
      } catch (switchError) {
        clearSwitchPhase();
        logger.error(LOG_TAG, 'Post-restore switch failed:', switchError);
        Alert.alert(t('error'), formatErrorWithDetail(switchError), [{ text: t('ok') }]);
        return;
      }

      await fillRef.current?.finish();

      // switchPhase keeps the processing screen covering us; the armed blocker
      // must not cancel the region screen's later reset-to-Home.
      allowExit();

      if (hasReturnTo) {
        completeAndReturn({
          walletId: result.walletId,
          isPostRestore: true,
          prefillName: walletName,
        });
      } else {
        navigation.navigate(Routes.EDIT_WALLET, {
          walletId: result.walletId,
          isPostRestore: true,
          prefillName: '',
        });
      }
    } catch (error) {
      // A mistyped word and an already-added wallet are both handled outcomes with their own
      // modal — logging them at error level buries real failures and raises a dev banner over
      // the modal's own buttons.
      logger.warn(LOG_TAG, 'Restoration rejected:', error);

      if (error instanceof WalletAlreadyExistsError) {
        setShowAlreadyExists(true);
      } else {
        setShowError(true);
      }
    } finally {
      setIsRestoring(false);
    }
  }, [
    words,
    navigation,
    restoreWallet,
    runSwitch,
    clearSwitchPhase,
    generateUniqueWalletName,
    hasReturnTo,
    completeAndReturn,
    allowExit,
    formatErrorWithDetail,
    t,
  ]);

  const handleAlreadyExistsDismiss = useCallback(() => {
    setShowAlreadyExists(false);

    // Land on a clean stack instead of leaving the user to navigate back
    // through the entire restore flow. No active wallet to switch to yet
    // (rare pure-onboarding edge case) — just go to Stored Wallets.
    if (hasExistingWallet) {
      navigation.reset({
        index: 1,
        routes: [{ name: Routes.HOME }, { name: Routes.STORED_WALLETS }],
      });
    } else {
      navigation.navigate(Routes.STORED_WALLETS);
    }
  }, [hasExistingWallet, navigation]);

  if (isRestoring || switchPhase !== null) {
    return <WalletProcessingScreen type={WalletProcessType.RESTORE} fillRef={fillRef} />;
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <AquaTopAppBar
        title={t('restoreWallet')}
        onBackPressed={() => navigation.goBack()}
        showCloseButton={hasExistingWallet}
      />

      <SafeAreaView style={styles.content} edges={['bottom']}>
        <View style={styles.scrollContainer}>
          <View style={[styles.listContainer, theme.boxShadow]}>
            <ScrollView
              style={styles.scrollView}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {words.map((word, index) => (
                <React.Fragment key={index}>
                  {index > 0 && (
                    <View
                      style={[
                        styles.separator,
                        { backgroundColor: theme.colors.surfaceBackground },
                      ]}
                    />
                  )}

                  <View style={{ backgroundColor: theme.colors.surfacePrimary }}>
                    <SeedListItem
                      index={index + 1}
                      word={word}
                      isFirst={index === 0}
                      isLast={index === words.length - 1}
                    />
                  </View>
                </React.Fragment>
              ))}
            </ScrollView>
          </View>
        </View>

        <View style={styles.buttonContainer}>
          <AquaButton.primary
            text={t('restoreWallet')}
            onPress={handleRestoreWallet}
            style={styles.button}
          />
        </View>
      </SafeAreaView>

      <AquaModalSheet
        visible={showError}
        onClose={() => setShowError(false)}
        title={t('restoreReviewInvalidMnemonicTitle')}
        message={t('restoreReviewInvalidMnemonicMessage')}
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={() => setShowError(false)}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />

      <AquaModalSheet
        visible={showAlreadyExists}
        onClose={handleAlreadyExistsDismiss}
        title={t('restoreReviewWalletAlreadyAddedTitle')}
        message={t('restoreReviewWalletAlreadyAddedMessage')}
        primaryButtonText={t('ok')}
        onPrimaryButtonPress={handleAlreadyExistsDismiss}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="success"
        isDismissible={false}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  scrollContainer: {
    flex: 1,
    margin: 16,
  },
  listContainer: {
    flex: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  separator: {
    height: 1,
  },
  buttonContainer: {
    padding: 16,
  },
  button: {
    width: '100%',
  },
});
