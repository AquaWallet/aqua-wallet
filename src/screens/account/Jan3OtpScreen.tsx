import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  type TextInputInstance,
  Platform,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAppNavigation, Routes } from '../../navigation';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography, AquaParagraphLineHeight } from '../../theme/typography';
import { AquaText, AquaIcon, AquaTopAppBar, AquaModalSheet } from '../../components';
import {
  useAccount,
  useErrorMessage,
  useLightningAddress,
  useLnAddressWalletRebindModal,
  useTranslation,
} from '../../services';
import { useReturnTo } from '../../hooks';
import { useAppSheets } from '../../contexts';
import { logger } from '../../utils/logger';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';

const LOG_TAG = 'Jan3OtpScreen';
const OTP_LENGTH = 6;

export const Jan3OtpScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.JAN3_OTP>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();

  const { email } = route.params;
  const { authState, isLoading, error, verifyOtp, sendOtp, resetAuthState } = useAccount();
  const { completeAndReturn } = useReturnTo();
  const { show } = useAppSheets();
  const isFocused = useIsFocused();
  const lnAddress = useLightningAddress();
  const lnAddressRef = useRef(lnAddress);
  lnAddressRef.current = lnAddress;

  const onRebindUnauthenticated = useCallback(() => {
    if (isFocused) {
      navigation.goBack();
    }
  }, [isFocused, navigation]);

  const onRebindActivateError = useCallback(
    (err: unknown) => Alert.alert(t('error'), formatError(err)),
    [t, formatError],
  );

  const rebindModal = useLnAddressWalletRebindModal({
    onUnauthenticated: onRebindUnauthenticated,
    onActivateError: onRebindActivateError,
  });

  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [errorDismissed, setErrorDismissed] = useState(false);
  const otp = digits.join('');
  const inputRefs = useRef<(TextInputInstance | null)[]>([]);
  const hasAutoSubmitted = useRef(false);
  const lastHandledStatus = useRef<string | null>(null);

  useEffect(() => {
    if (authState.status === lastHandledStatus.current) return;
    lastHandledStatus.current = authState.status;

    if (authState.status === 'authenticated') {
      // Skip modal if the gift box is about to open — read via ref so this
      // effect only fires once (on status change), not again when shouldPromptGiftOpen changes
      if (lnAddressRef.current?.shouldPromptGiftOpen) {
        completeAndReturn();
      } else {
        show({ type: 'jan3AccountLinked' }, { after: completeAndReturn });
      }
    }
  }, [authState.status, completeAndReturn, show]);

  useEffect(() => {
    if (error) {
      setErrorDismissed(false);
      // A rejected code otherwise leaves all 6 boxes full forever — the auto-submit guard below
      // only resets when a box empties, and backspace (onKeyPress) is unreliable on Android.
      setDigits(Array(OTP_LENGTH).fill(''));
      inputRefs.current[0]?.focus();
    }
  }, [error]);

  useEffect(() => {
    if (
      otp.length === OTP_LENGTH &&
      !isLoading &&
      !hasAutoSubmitted.current &&
      authState.status !== 'pendingWalletRebind'
    ) {
      hasAutoSubmitted.current = true;
      verifyOtp(email, otp).catch(err => logger.error(LOG_TAG, 'Failed to verify OTP', err));
    }
  }, [otp, isLoading, email, verifyOtp, authState.status]);

  useEffect(() => {
    if (otp.length < OTP_LENGTH) {
      hasAutoSubmitted.current = false;
    }
  }, [otp]);

  const handlePaste = useCallback((startIndex: number, text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '').slice(0, OTP_LENGTH - startIndex);
    if (cleaned.length <= 1) return;
    setDigits(prev => {
      const next = [...prev];
      for (let i = 0; i < cleaned.length; i++) {
        next[startIndex + i] = cleaned[i];
      }
      return next;
    });
    const focusIndex = Math.min(startIndex + cleaned.length, OTP_LENGTH - 1);
    inputRefs.current[focusIndex]?.focus();
  }, []);

  const handleDigitChange = useCallback(
    (index: number, value: string) => {
      if (isLoading) return;

      const cleaned = value.replace(/[^0-9]/g, '');

      if (cleaned.length > 1) {
        handlePaste(index, cleaned);
        return;
      }

      if (cleaned.length > 0) {
        setDigits(prev => {
          const next = [...prev];
          next[index] = cleaned;
          return next;
        });
        setErrorDismissed(true);

        if (index < OTP_LENGTH - 1) {
          inputRefs.current[index + 1]?.focus();
        }
      }
    },
    [isLoading, handlePaste],
  );

  const handleKeyPress = useCallback(
    (index: number, key: string) => {
      if (key === 'Backspace') {
        setErrorDismissed(true);
        if (digits[index]) {
          setDigits(prev => {
            const next = [...prev];
            next[index] = '';
            return next;
          });
        } else if (index > 0) {
          setDigits(prev => {
            const next = [...prev];
            next[index - 1] = '';
            return next;
          });
          inputRefs.current[index - 1]?.focus();
        }
      }
    },
    [digits],
  );

  const handleResend = useCallback(() => {
    if (isLoading) return;
    logger.log(LOG_TAG, 'Resending OTP');
    setDigits(Array(OTP_LENGTH).fill(''));
    inputRefs.current[0]?.focus();
    sendOtp(email).catch(err => logger.error(LOG_TAG, 'Failed to resend OTP', err));
  }, [email, isLoading, sendOtp]);

  const handleGoBack = () => {
    resetAuthState();
    navigation.goBack();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <AquaTopAppBar showBackButton onBackPressed={handleGoBack} />

      <View style={styles.body}>
        <View style={{ height: 16 }} />

        <AquaText.h4Medium text={t('otpScreenTitle')} />

        <View style={{ height: 12 }} />

        <AquaText.body1Medium
          text={t('jan3OtpDescription', { email })}
          color={theme.colors.textSecondary}
          style={styles.description}
        />

        <View style={{ height: 24 }} />

        <View style={styles.otpRow}>
          {Array.from({ length: OTP_LENGTH }, (_, index) => {
            return (
              <View
                key={index}
                style={[
                  styles.otpBox,
                  {
                    backgroundColor: theme.colors.surfacePrimary,
                    borderColor: focusedIndex === index ? theme.colors.accentBrand : 'transparent',
                    shadowColor: theme.boxShadow.shadowColor,
                  },
                ]}
              >
                <TextInput
                  ref={ref => {
                    inputRefs.current[index] = ref;
                  }}
                  autoFocus={index === 0}
                  style={[styles.otpInput, { color: theme.colors.accentBrand }]}
                  selectionColor={theme.colors.accentBrand}
                  value={digits[index]}
                  onChangeText={value => handleDigitChange(index, value)}
                  onKeyPress={({ nativeEvent }) => handleKeyPress(index, nativeEvent.key)}
                  onFocus={() => setFocusedIndex(index)}
                  onBlur={() => setFocusedIndex(null)}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  editable={!isLoading}
                  maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                />
              </View>
            );
          })}
        </View>

        {error && !errorDismissed && (
          <View style={styles.errorRow}>
            <AquaIcon.warning size={16} color={theme.colors.accentDanger} />
            <View style={{ width: 4 }} />
            <AquaText.body2
              text={error.message || t('jan3OtpVerificationFailed')}
              color={theme.colors.accentDanger}
            />
          </View>
        )}

        <View style={{ height: 24 }} />

        <TouchableOpacity
          onPress={handleResend}
          disabled={isLoading}
          style={{ alignSelf: 'center' }}
        >
          <AquaText.body2SemiBold text={t('jan3OtpResendCode')} color={theme.colors.accentBrand} />
        </TouchableOpacity>

        <View style={{ flex: 1 }} />

        <View style={{ height: insets.bottom + 8 }} />
      </View>

      <AquaModalSheet
        visible={rebindModal.visible}
        onClose={rebindModal.onClose}
        title={t('walletRebindTitle')}
        message={t('walletRebindMessage')}
        primaryButtonText={t('walletRebindPrimaryButton')}
        onPrimaryButtonPress={rebindModal.onPrimaryPress}
        secondaryButtonText={t('goBack')}
        onSecondaryButtonPress={rebindModal.onSecondaryPress}
        icon={<AquaIcon.infoCircle size={24} color={theme.colors.textTertiary} />}
        iconVariant="normal"
        isDismissible={rebindModal.isDismissible}
        isLoading={rebindModal.isActivating}
      />
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    flex: 1,
    paddingHorizontal: 16,
  },
  otpRow: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 8,
  },
  otpBox: {
    flex: 1,
    aspectRatio: 50.5 / 56,
    borderWidth: 1,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 8,
    elevation: 2,
  },
  otpInput: {
    ...AquaTypography.h5SemiBold,
    textAlign: 'center',
    width: '100%',
    height: '100%',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
  },
  description: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
});
