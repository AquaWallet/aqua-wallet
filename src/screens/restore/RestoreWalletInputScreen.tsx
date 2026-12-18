import type { RouteProp } from '@react-navigation/native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import React, { useCallback, useState, useMemo, useRef, useEffect } from 'react';
import { Alert, View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaText,
  AquaButton,
  AquaTopAppBar,
  SeedInputField,
  WordSuggestions,
  MnemonicKeyboard,
  AquaIcon,
} from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
// pure, stateless BIP39 helpers — no state to warrant a hook
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { mnemonicService, ValidationState, useApp, useTranslation } from '../../services';
import { useErrorMessage, usePinAuth, useSecureScreen } from '../../services';
import { useScanResult } from '../../contexts';
import { useBackToPreviousStep } from '../../hooks';
import { useAquaTheme } from '../../theme/theme';

const WORDS_PER_PAGE = 4;
const TOTAL_WORDS = 12;
const TOTAL_PAGES = Math.ceil(TOTAL_WORDS / WORDS_PER_PAGE);
const PAGE_TRANSITION_FOCUS_DELAY = 150;

const isLastFieldInPage = (index: number): boolean => index % WORDS_PER_PAGE === WORDS_PER_PAGE - 1;

export const RestoreWalletInputScreen: React.FC = () => {
  useSecureScreen();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { currentWallet, wallets } = useApp();
  const { resetUnreadablePin } = usePinAuth();
  const hasExistingWallet = currentWallet !== null;
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.WALLET_RESTORE_INPUT>>();
  const { returnTo, returnParams, mode = 'restore' } = route.params ?? {};
  const isUnlockPin = mode === 'unlockPin';
  const { result: scanResult, clear: clearScanResult } = useScanResult();

  const [words, setWords] = useState<string[]>(Array(TOTAL_WORDS).fill(''));
  const [currentPage, setCurrentPage] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const isUnlockingRef = useRef(false);
  const isMountedRef = useRef(true);
  useEffect(
    () => () => {
      isMountedRef.current = false;
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      if (scanResult?.kind === 'seed' && scanResult.words.length === TOTAL_WORDS) {
        const { words: scannedWords } = scanResult;
        clearScanResult();
        navigation.navigate(Routes.WALLET_RESTORE_REVIEW, {
          words: scannedWords,
          returnTo,
          returnParams,
        });
      }
    }, [scanResult, clearScanResult, navigation, returnTo, returnParams]),
  );

  // Drop any scanner result this screen never consumed (e.g. user navigated
  // forward from the scanner without returning here).
  useEffect(() => () => clearScanResult(), [clearScanResult]);

  const openSeedScanner = useCallback(() => {
    navigation.navigate(Routes.QR_SCANNER, { source: 'restore' });
  }, [navigation]);

  const focusedIndexRef = useRef(focusedIndex);
  const currentPageRef = useRef(currentPage);

  useEffect(() => {
    focusedIndexRef.current = focusedIndex;
  }, [focusedIndex]);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  const validationStates = useMemo<ValidationState[]>(
    () =>
      words.map(word => {
        if (!word) {
          return 'none';
        }
        return mnemonicService.validateWord(word) ? 'valid' : 'invalid';
      }),
    [words],
  );

  const maybeAdvanceFocus = useCallback((index: number, value: string) => {
    if (!isLastFieldInPage(index) && mnemonicService.isUniqueCompletion(value)) {
      setTimeout(() => setFocusedIndex(index + 1), 0);
    }
  }, []);

  const updateWord = useCallback(
    (index: number, value: string) => {
      const normalized = value.toLowerCase().trim();
      const next = [...words];
      next[index] = normalized;
      setWords(next);
      maybeAdvanceFocus(index, normalized);
    },
    [words, maybeAdvanceFocus],
  );

  // No exact-match filter: getSuggestions() puts the fully-typed word first so
  // it can be tapped to confirm and advance to the next field.
  const suggestions = useMemo(() => {
    const currentWord = words[focusedIndex];
    if (!currentWord || currentWord.length === 0) return [];

    return mnemonicService.getSuggestions(currentWord);
  }, [words, focusedIndex]);

  const availableKeys = useMemo(() => {
    const currentWord = words[focusedIndex];
    return mnemonicService.getNextAvailableChars(currentWord || '');
  }, [words, focusedIndex]);

  const unlockWithPhrase = useCallback(
    async (phraseWords: string[]) => {
      if (isUnlockingRef.current) return;
      isUnlockingRef.current = true;
      setIsUnlocking(true);
      // Let the loading state paint before the wallet-ID PBKDF2 blocks the JS thread.
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

      try {
        const unlocked = await resetUnreadablePin(
          phraseWords.join(' '),
          wallets.map(w => w.id),
        );
        if (!isMountedRef.current) return;

        if (unlocked) {
          navigation.reset({
            index: 1,
            routes: [{ name: Routes.HOME }, { name: Routes.SETUP_PIN }],
          });
        } else {
          Alert.alert(t('error'), t('pinUnlockWithSeedMismatch'));
        }
      } catch (error) {
        if (isMountedRef.current) Alert.alert(t('error'), formatError(error));
      } finally {
        isUnlockingRef.current = false;
        if (isMountedRef.current) setIsUnlocking(false);
      }
    },
    [resetUnreadablePin, wallets, navigation, formatError, t],
  );

  const submitWords = useCallback(
    (reviewWords: string[]) => {
      if (isUnlockPin) {
        void unlockWithPhrase(reviewWords);
        return;
      }
      navigation.navigate(Routes.WALLET_RESTORE_REVIEW, {
        words: reviewWords,
        returnTo,
        returnParams,
      });
    },
    [isUnlockPin, unlockWithPhrase, navigation, returnTo, returnParams],
  );

  const goToPreviousPage = useCallback(() => {
    setCurrentPage(prev => prev - 1);
    const lastFieldIndex = (currentPage - 1) * WORDS_PER_PAGE + (WORDS_PER_PAGE - 1);
    setTimeout(() => setFocusedIndex(lastFieldIndex), PAGE_TRANSITION_FOCUS_DELAY);
  }, [currentPage]);

  const handleBack = useCallback(() => {
    if (isUnlocking) return;
    if (currentPage === 0) {
      navigation.goBack();
      return;
    }
    goToPreviousPage();
  }, [isUnlocking, currentPage, navigation, goToPreviousPage]);

  useBackToPreviousStep(currentPage > 0, goToPreviousPage);

  const handleKeyPress = useCallback(
    (key: string) => {
      const index = focusedIndexRef.current;
      const currentValue = words[index] || '';

      if (key === 'BACKSPACE') {
        if (currentValue.length > 0) {
          const next = [...words];
          next[index] = currentValue.slice(0, -1);
          setWords(next);
        } else {
          const firstIndexOnCurrentPage = currentPageRef.current * WORDS_PER_PAGE;
          if (index > firstIndexOnCurrentPage) {
            setFocusedIndex(index - 1);
          }
        }
        return;
      }

      const newValue = (currentValue + key).toLowerCase().trim();
      const next = [...words];
      next[index] = newValue;
      setWords(next);
      maybeAdvanceFocus(index, newValue);
    },
    [words, maybeAdvanceFocus],
  );

  const handleSuggestionSelect = useCallback(
    (word: string) => {
      const index = focusedIndexRef.current;
      const normalized = word.toLowerCase().trim();
      const updatedWords = [...words];
      updatedWords[index] = normalized;
      setWords(updatedWords);
      if (index === TOTAL_WORDS - 1) {
        if (updatedWords.every(w => mnemonicService.validateWord(w))) {
          submitWords(updatedWords);
        }
        return;
      }

      if (isLastFieldInPage(index)) {
        setCurrentPage(prev => prev + 1);
        setTimeout(() => setFocusedIndex(index + 1), PAGE_TRANSITION_FOCUS_DELAY);
      } else {
        setFocusedIndex(index + 1);
      }
    },
    [words, submitWords],
  );

  const handleNext = useCallback(() => {
    if (currentPage === TOTAL_PAGES - 1) {
      submitWords(words);
    } else {
      setCurrentPage(prev => prev + 1);
      const firstFieldIndex = (currentPage + 1) * WORDS_PER_PAGE;
      setTimeout(() => setFocusedIndex(firstFieldIndex), PAGE_TRANSITION_FOCUS_DELAY);
    }
  }, [currentPage, words, submitWords]);

  const pageStartIndex = currentPage * WORDS_PER_PAGE;
  const pageEndIndex = Math.min((currentPage + 1) * WORDS_PER_PAGE, TOTAL_WORDS);
  const isPageComplete = words
    .slice(pageStartIndex, pageEndIndex)
    .every((word, i) => word.length > 0 && validationStates[pageStartIndex + i] === 'valid');

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <AquaTopAppBar
        title={isUnlockPin ? t('pinUnlockWithSeedTitle') : t('restoreWallet')}
        onBackPressed={handleBack}
        // Back during the check only steps a page (useBackToPreviousStep), but close pops the route,
        // and a match would then remove the PIN without the reset that opens the wallet.
        showCloseButton={hasExistingWallet && !isUnlocking}
        actions={
          // The scanner is an ordinary lockable route, and a lock over it could not be passed.
          isUnlockPin
            ? undefined
            : [
                <TouchableOpacity
                  key="scan-qr"
                  onPress={openSeedScanner}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('restoreInputScanSeedQrLabel')}
                >
                  <AquaIcon.qrIcon size={24} color={theme.colors.textPrimary} />
                </TouchableOpacity>,
              ]
        }
      />

      <SafeAreaView style={styles.content} edges={{ bottom: 'maximum' }}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <AquaText.body1SemiBold text={t('enterSeedWords')} />
          </View>

          <View style={styles.gap24} />

          <View
            style={[
              styles.inputContainer,
              theme.boxShadow,
              { backgroundColor: theme.colors.surfaceBackground },
            ]}
          >
            {Array.from({ length: WORDS_PER_PAGE }, (_, i) => {
              const actualIndex = currentPage * WORDS_PER_PAGE + i;
              if (actualIndex >= TOTAL_WORDS) return null;

              return (
                <SeedInputField
                  key={actualIndex}
                  index={actualIndex + 1}
                  value={words[actualIndex]}
                  validationState={validationStates[actualIndex]}
                  onChangeText={value => updateWord(actualIndex, value)}
                  onFocus={() => setFocusedIndex(actualIndex)}
                  autoFocus={actualIndex === focusedIndex}
                />
              );
            })}
          </View>
        </ScrollView>

        <View>
          <View style={styles.buttonContainer}>
            <AquaButton.primary
              text={t('next')}
              onPress={handleNext}
              disabled={!isPageComplete || isUnlocking}
              isLoading={isUnlocking}
              style={styles.button}
            />
          </View>

          <WordSuggestions suggestions={suggestions} onSelectWord={handleSuggestionSelect} />

          <MnemonicKeyboard onKeyPress={handleKeyPress} enabledKeys={availableKeys} />
        </View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingBottom: 39,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  header: {
    alignItems: 'flex-start',
  },
  gap24: {
    height: 24,
  },
  inputContainer: {
    borderRadius: 8,
    overflow: 'hidden',
    gap: 1,
  },
  buttonContainer: {
    padding: 16,
  },
  button: {
    width: '100%',
  },
});
