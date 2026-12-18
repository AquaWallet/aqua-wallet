import type { RouteProp } from '@react-navigation/native';
import { useRoute } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaTextField } from '../../components/TextField/AquaTextField';
import { ModalType } from '../../contexts';
import { useBlockNavigation, useNavigationBarColor } from '../../hooks';
import { Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useApp, useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { logger } from '../../utils/logger';

const LOG_TAG = 'EditWalletScreen';

const MAX_WALLET_NAME_LENGTH = 14;
const MIN_WALLET_NAME_LENGTH = 3;

export const EditWalletScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.EDIT_WALLET>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { wallets, updateWalletName, isWalletNameTaken } = useApp();
  const { t } = useTranslation();

  const isPostRestore = route.params?.isPostRestore ?? false;
  const isPostCreate = route.params?.isPostCreate ?? false;
  const isForcedNaming = isPostRestore || isPostCreate;
  const prefillName = route.params?.prefillName;
  const allowExit = useBlockNavigation(isForcedNaming);

  useNavigationBarColor(theme.colors.surfaceBackground, theme.type === 'light' ? 'dark' : 'light');

  const wallet = wallets.find(w => w.id === route.params?.walletId);

  const [walletName, setWalletName] = useState(
    isForcedNaming ? prefillName ?? '' : wallet?.name ?? '',
  );
  const [isLoading, setIsLoading] = useState(false);

  const trimmedName = walletName.trim();
  const isValidLength =
    trimmedName.length >= MIN_WALLET_NAME_LENGTH && trimmedName.length <= MAX_WALLET_NAME_LENGTH;
  const isTaken = !isLoading && isValidLength && isWalletNameTaken(trimmedName, wallet?.id);
  const canSave = isValidLength && !isTaken;

  const handleSave = useCallback(async () => {
    if (!canSave || isLoading || !wallet) return;

    Keyboard.dismiss();
    setIsLoading(true);

    try {
      logger.log(LOG_TAG, `Updating wallet ${wallet.id} name to: ${trimmedName}`);
      await updateWalletName(wallet.id, trimmedName);
      logger.log(LOG_TAG, `✓ Wallet name updated successfully`);

      if (isForcedNaming) {
        const pendingModal = isPostRestore ? ModalType.WALLET_RESTORED : ModalType.WALLET_CREATED;
        allowExit();
        navigation.navigate(Routes.SELECT_REGION_ONBOARDING, { pendingModal });
      } else {
        navigation.goBack();
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to save wallet:', error);
      const errorMessage = error instanceof Error ? error.message : t('unknownErrorOccurred');
      Alert.alert(t('error'), t('editWalletUpdateFailed', { error: errorMessage }), [
        { text: t('ok') },
      ]);
    } finally {
      setIsLoading(false);
    }
  }, [
    canSave,
    isLoading,
    isPostRestore,
    isForcedNaming,
    trimmedName,
    wallet,
    navigation,
    updateWalletName,
    allowExit,
    t,
  ]);

  const title = isForcedNaming ? t('editWalletNameYourWallet') : t('editWallet');

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <StatusBar barStyle={theme.type === 'light' ? 'dark-content' : 'light-content'} />
      <AquaTopAppBar
        title={title}
        showBackButton={!isForcedNaming}
        showCloseButton={!isForcedNaming}
        onBackPressed={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <AquaTextField
            label={t('walletName')}
            value={walletName}
            onChangeText={setWalletName}
            error={trimmedName.length > 0 && (!isValidLength || isTaken)}
            assistiveText={
              trimmedName.length > 0 && trimmedName.length < MIN_WALLET_NAME_LENGTH
                ? t('editWalletMinChars', { count: MIN_WALLET_NAME_LENGTH })
                : isTaken
                ? t('editWalletNameTaken')
                : t('editWalletMaxChars', { count: MAX_WALLET_NAME_LENGTH })
            }
            maxLength={MAX_WALLET_NAME_LENGTH}
            showClearInputButton
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={handleSave}
            editable={!isLoading}
            autoFocus={true}
            debounceTime={100}
          />
        </ScrollView>

        <View style={styles.buttonContainer}>
          <AquaButton.primary
            text={t('save')}
            onPress={handleSave}
            disabled={!canSave}
            isLoading={isLoading}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  buttonContainer: {
    padding: 16,
  },
});
