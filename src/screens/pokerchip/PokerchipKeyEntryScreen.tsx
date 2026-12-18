import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useFocusEffect, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AquaButton, AquaText, AquaTextField, AquaTopAppBar } from '../../components';
import { useSweepKey } from '../../contexts';
import { Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useErrorMessage, useSecureScreen, useTranslation } from '../../services';
import { parseChipKey } from '../../services/pokerchip';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { logger } from '../../utils/logger';

const LOG_TAG = 'PokerchipKeyEntryScreen';

// A key the sweep can read still fits typed in groups as short as two characters (a WIF in pairs is
// 77), so it reaches the parser whole instead of being cut short.
const MAX_KEY_LENGTH = 80;

export const PokerchipKeyEntryScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.POKERCHIP_KEY_ENTRY>>();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { put: putSweepKey } = useSweepKey();
  const [typedKey, setTypedKey] = useState('');
  const [refusalMessage, setRefusalMessage] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const exitTo = useRef<(() => void) | undefined>(undefined);

  useSecureScreen();

  const { chipAddress } = route.params;
  const trimmedKey = typedKey.trim();

  // A popped screen is unmounted by the very render that pops it, so a field emptied in that
  // render is never drawn: the exit animation shows the last drawn one, key included. The field
  // is hidden and emptied first, and the screen navigates from the effect of that render.
  useEffect(() => {
    if (leaving) exitTo.current?.();
  }, [leaving]);

  const leave = useCallback((navigateAway: () => void) => {
    Keyboard.dismiss();
    exitTo.current = navigateAway;
    setLeaving(true);
    setTypedKey('');
    setRefusalMessage(undefined);
  }, []);

  // The system back would otherwise pop the screen without going through `leave`.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        leave(() => navigation.goBack());
        return true;
      });
      return () => subscription.remove();
    }, [leave, navigation]),
  );

  // Past the scanner too. popTo replaces the balance route's params, so it is handed back the
  // address it was opened with, which is the chip's.
  const leaveToBalance = () =>
    leave(() => navigation.popTo(Routes.POKERCHIP_BALANCE, { address: chipAddress }));

  const handleChangeText = (text: string) => {
    setTypedKey(text);
    setRefusalMessage(undefined);
  };

  const handleContinue = () => {
    // The keyboard's Done also lands here, and it is never disabled.
    if (trimmedKey.length === 0) return;
    try {
      putSweepKey(parseChipKey(typedKey, chipAddress));
    } catch (error) {
      logger.warn(LOG_TAG, 'Typed key was refused');
      setRefusalMessage(formatError(error));
      return;
    }

    leaveToBalance();
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('bitcoinChipKeyEntryTitle')}
        onBackPressed={() => leave(() => navigation.goBack())}
        onClose={leaveToBalance}
      />

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <AquaText.body1Medium
            text={t('bitcoinChipKeyEntryHint')}
            color={theme.colors.textSecondary}
            style={styles.hint}
          />

          <AquaTextField
            value={typedKey}
            onChangeText={handleChangeText}
            placeholder={t('bitcoinChipKeyEntryPlaceholder')}
            error={refusalMessage !== undefined}
            assistiveText={refusalMessage}
            debounceTime={0}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            importantForAutofill="no"
            textContentType="none"
            keyboardType="visible-password"
            contextMenuHidden
            multiline={false}
            maxLength={MAX_KEY_LENGTH}
            returnKeyType="done"
            onSubmitEditing={handleContinue}
            style={leaving ? styles.hiddenField : undefined}
          />
        </ScrollView>

        <View style={styles.buttonContainer}>
          <AquaButton.primary
            text={t('continueLabel')}
            onPress={handleContinue}
            disabled={trimmedKey.length === 0}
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
  scrollContent: {
    gap: 16,
    padding: 16,
  },
  hint: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
  // Opacity rather than secureTextEntry: on Android the latter's input-type bits can be
  // overridden by keyboardType="visible-password".
  hiddenField: {
    opacity: 0,
  },
  buttonContainer: {
    padding: 16,
  },
});
