import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAppNavigation, Routes } from '../../navigation';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import {
  AquaText,
  AquaLink,
  AquaButton,
  AquaTextField,
  AquaTopAppBar,
  AquaIcon,
} from '../../components';
import { useAccount, useErrorMessage, useLightningAddress, useTranslation } from '../../services';
import { useLaunchUrl, useReturnTo } from '../../hooks';
import { useAppSheets } from '../../contexts';
import { JAN3_TERMS_OF_SERVICE_URL, JAN3_PRIVACY_POLICY_URL } from '../../config/urls';
import { logger } from '../../utils/logger';
import { isValidEmail } from '../../utils/isValidEmail';

const LOG_TAG = 'Jan3LoginScreen';

export const Jan3LoginScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.JAN3_LOGIN>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();

  const { completeAndReturn } = useReturnTo();
  const { authState, isLoading, error, sendOtp, clearError } = useAccount();
  const { show } = useAppSheets();
  const lnAddress = useLightningAddress();
  const lnAddressRef = useRef(lnAddress);
  lnAddressRef.current = lnAddress;

  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);

  const isEmailValid = isValidEmail(email);
  const showValidationError = touched && email.length > 0 && !isEmailValid;
  const showApiError = !!error && !showValidationError;

  // Tracks the last authState.status this effect acted on, so each status
  // transition is handled at most once. Prevents re-navigation when other
  // deps (email, focus) change without a real status transition.
  const lastHandledStatus = useRef<string | null>(null);

  useEffect(() => {
    if (authState.status === lastHandledStatus.current) return;
    lastHandledStatus.current = authState.status;

    if (authState.status === 'pendingOtpVerification') {
      navigation.navigate(Routes.JAN3_OTP, {
        email: email.trim(),
        returnTo: route.params?.returnTo,
        returnParams: route.params?.returnParams,
      });
    } else if (authState.status === 'authenticated' && navigation.isFocused()) {
      // Imperative isFocused() check: when OTP is on top, OTP owns success
      // navigation (pop(2)) and modal. Without this guard Login and OTP would
      // both navigate in the same render cycle.
      logger.log(LOG_TAG, 'Already authenticated, completing return');
      if (lnAddressRef.current?.shouldPromptGiftOpen) {
        completeAndReturn();
      } else {
        show({ type: 'jan3AccountLinked' }, { after: completeAndReturn });
      }
    }
  }, [authState.status, email, navigation, completeAndReturn, route.params, show]);

  const handleEmailChange = (text: string) => {
    setEmail(text);
    if (error) clearError();
  };

  const handleContinue = useCallback(() => {
    setTouched(true);
    if (!isEmailValid || isLoading) return;
    sendOtp(email.trim()).catch(err => logger.error(LOG_TAG, 'Failed to send OTP', err));
  }, [email, isEmailValid, isLoading, sendOtp]);

  const handleOpenTerms = useLaunchUrl(JAN3_TERMS_OF_SERVICE_URL);
  const handleOpenPrivacyPolicy = useLaunchUrl(JAN3_PRIVACY_POLICY_URL);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <AquaTopAppBar showBackButton onBackPressed={navigation.goBack} />

      <KeyboardAvoidingView
        style={styles.body}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={{ height: 16 }} />

        <AquaIcon.jan3TextLogo size={77} color={theme.colors.textPrimary} />

        <View style={{ height: 24 }} />

        <AquaText.h4Medium text={t('loginScreenTitle')} />

        <View style={{ height: 8 }} />

        <AquaText.body1Medium
          text={t('jan3LoginDescription')}
          color={theme.colors.textSecondary}
          style={{ lineHeight: AquaParagraphLineHeight.body1 }}
        />

        <View style={{ height: 16 }} />

        <AquaTextField
          value={email}
          onChangeText={handleEmailChange}
          onBlur={() => setTouched(true)}
          placeholder={t('jan3LoginEmailPlaceholder')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          returnKeyType="done"
          onSubmitEditing={handleContinue}
          enabled={!isLoading}
          error={showValidationError || showApiError}
          showClearInputButton
          assistiveText={
            showValidationError
              ? t('jan3LoginInvalidEmail')
              : showApiError
              ? formatError(error)
              : undefined
          }
          debounceTime={0}
        />

        <View style={{ flex: 1 }} />

        <AquaButton.primary
          text={t('jan3LoginGetCode')}
          onPress={handleContinue}
          disabled={!isEmailValid || isLoading}
          isLoading={isLoading}
        />

        <View style={{ height: spacing.m1 }} />
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        <View style={{ height: spacing.m1 }} />

        <View style={styles.terms}>
          <AquaText.body2Medium
            text={t('jan3LoginTermsPrefix').trim()}
            textAlign="center"
            style={{ lineHeight: AquaParagraphLineHeight.body2 }}
          />
          <View style={styles.termsRow}>
            <AquaLink
              variant="body2SemiBold"
              text={t('welcomeScreenToSDescriptionBold')}
              textStyle={{ lineHeight: AquaParagraphLineHeight.body2 }}
              onPress={handleOpenTerms}
            />
            <AquaText.body2Medium
              text={t('jan3LoginTermsAnd')}
              style={{ lineHeight: AquaParagraphLineHeight.body2 }}
            />
            <AquaLink
              variant="body2SemiBold"
              text={t('privacyPolicy')}
              textStyle={{ lineHeight: AquaParagraphLineHeight.body2 }}
              onPress={handleOpenPrivacyPolicy}
            />
            <AquaText.body2Medium
              text={t('jan3LoginTermsPeriod')}
              style={{ lineHeight: AquaParagraphLineHeight.body2 }}
            />
          </View>
        </View>

        <View style={{ height: insets.bottom + 10 }} />
      </View>
    </View>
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
  footer: {
    paddingHorizontal: spacing.m1,
  },
  terms: {
    alignItems: 'center',
  },
  termsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
});
