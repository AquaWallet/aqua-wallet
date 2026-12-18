import React, { useState, useEffect, useCallback } from 'react';
import { Alert, StyleSheet, View, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { AquaTopAppBar, AquaModalSheet, AquaIcon, AquaPager } from '../../components';
import { useBackToPreviousStep } from '../../hooks';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes, type RootStackParamList } from '../../navigation';
import {
  useWallet,
  useNativeBuys,
  useUtils,
  useTranslation,
  resolvePaymentMethod,
  useErrorMessage,
  useNativeBuysFlow,
  useAccount,
  getProviderHandler,
  parseRampProvider,
} from '../../services';
import { AssetId } from '../../services/wallet/types';
import { logger } from '../../utils/logger';
import { NativeBuysQuoteTimer } from './NativeBuysQuoteTimer';
import { NativeBuysAmountEntryPage } from './NativeBuysAmountEntryPage';
import { NativeBuysProviderSelectionPage } from './NativeBuysProviderSelectionPage';
import { RippleProcessing } from '../shared/RippleProcessing';

const LOG_TAG = 'NativeBuysScreen';

enum NativeBuysStep {
  AMOUNT = 'amount',
  PROVIDER = 'provider',
}

export const NativeBuysScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { getReceiveAddress } = useWallet();
  const { isAuthenticated } = useAccount();
  const { parse } = useUtils();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.NATIVE_BUYS>>();

  // Captured once, immutably — navigation.setParams below clears the route param so returning
  // to this screen later doesn't stick, but the skip-provider-selection behavior for this visit
  // should persist regardless.
  const [preselectedProvider] = useState(() => route.params?.preselectProvider ?? null);

  useEffect(() => {
    if (route.params?.preselectProvider == null) return;
    navigation.setParams({ preselectProvider: undefined });
  }, [route.params, navigation]);

  const [currentStep, setCurrentStep] = useState(NativeBuysStep.AMOUNT);
  const [rawAmount, setRawAmount] = useState('');
  const [btcAddress, setBtcAddress] = useState<string | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<string | null>(preselectedProvider);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    getReceiveAddress(AssetId.BTC)
      .then(result => {
        if (!cancelled) setBtcAddress(result?.address ?? null);
      })
      .catch(err => logger.error(LOG_TAG, 'Failed to get BTC address', err));
    return () => {
      cancelled = true;
    };
  }, [getReceiveAddress]);

  const inputFloat = parse.rawFiat(rawAmount);

  const {
    fiatCurrency,
    quotes,
    activeQuote,
    isLoadingQuote,
    quoteError,
    secondsRemaining,
    payoutAmount,
    verificationRequiredByProvider,
    loginRequiredByProvider,
  } = useNativeBuys(inputFloat);

  // Re-select same provider after quote refresh; fall back to best offer
  const selectedQuote = quotes.find(q => q.provider === selectedProvider) ?? quotes[0] ?? null;

  useEffect(() => {
    setSelectedPaymentMethod(prev => resolvePaymentMethod(selectedQuote, prev));
  }, [selectedQuote]);

  // Only skip the provider-selection screen once quotes have loaded AND the preselected
  // provider genuinely has a quote — if it doesn't (e.g. not offered in this region/currency),
  // fall through to the normal provider-selection screen instead of stranding the user.
  const preselectedQuoteReady = preselectedProvider
    ? quotes.some(q => q.provider === preselectedProvider)
    : false;
  const shouldSkipProviderStep =
    preselectedProvider !== null && !isLoadingQuote && preselectedQuoteReady;

  const {
    handleContinue,
    isVerifying,
    blockedReason,
    blockedDetail,
    dismissModal,
    error,
    dismissError,
  } = useNativeBuysFlow({
    selectedQuote,
    btcAddress,
    fiatCurrency,
    fiatAmount: inputFloat,
    paymentMethod: selectedPaymentMethod,
  });

  useEffect(() => {
    if (error) {
      Alert.alert(t('error'), formatError(error), [{ text: t('ok'), onPress: dismissError }]);
    }
  }, [error, formatError, t, dismissError]);

  const blockedProvider = selectedQuote ? parseRampProvider(selectedQuote.provider) : null;
  const blockedHandler = blockedProvider ? getProviderHandler(blockedProvider) : null;
  const blockedMessageKeys = blockedReason
    ? blockedHandler?.getBlockedMessageKeys(blockedReason, blockedDetail) ?? {
        titleKey: 'nativeBuysVerificationBlockedTitle',
        messageKey: 'nativeBuysVerificationBlockedMessage',
      }
    : null;

  const stepTitle =
    currentStep === NativeBuysStep.AMOUNT
      ? t('nativeBuysBuyTitle')
      : t('nativeBuysConfirmPurchaseTitle');

  const goToAmountStep = useCallback(() => setCurrentStep(NativeBuysStep.AMOUNT), []);

  const handleBack = useCallback(() => {
    if (currentStep === NativeBuysStep.PROVIDER) {
      goToAmountStep();
      return;
    }
    if (navigation.canGoBack()) {
      navigation.pop();
      return;
    }
    navigation.navigate(Routes.HOME);
  }, [currentStep, navigation, goToAmountStep]);

  const leaveFlow = useCallback(() => navigation.popToTop(), [navigation]);

  useBackToPreviousStep(currentStep === NativeBuysStep.PROVIDER && !isVerifying, goToAmountStep);
  // While verifying, back leaves like the overlay's X; stepping the pager would leave proceed() running.
  useBackToPreviousStep(isVerifying, leaveFlow);

  const handleAmountContinue = useCallback(() => {
    if (shouldSkipProviderStep) {
      handleContinue();
    } else {
      setCurrentStep(NativeBuysStep.PROVIDER);
    }
  }, [shouldSkipProviderStep, handleContinue]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        title={stepTitle}
        showBackButton
        onBackPressed={handleBack}
        // Order history comes from the JAN3 backend, so it needs a session.
        actions={
          isAuthenticated
            ? [
                <TouchableOpacity
                  key="orders"
                  onPress={() => navigation.navigate(Routes.NATIVE_BUYS_ORDERS)}
                >
                  <AquaIcon.loans color={theme.colors.textPrimary} size={24} />
                </TouchableOpacity>,
              ]
            : undefined
        }
      />
      <NativeBuysQuoteTimer secondsRemaining={secondsRemaining} />
      <View style={styles.spacer} />

      <AquaPager currentStep={currentStep === NativeBuysStep.AMOUNT ? 0 : 1} numSteps={2}>
        <NativeBuysAmountEntryPage
          key="amount"
          rawAmount={rawAmount}
          onRawAmountChange={setRawAmount}
          fiatCurrency={fiatCurrency}
          activeQuote={activeQuote}
          isLoadingQuote={isLoadingQuote}
          quoteError={quoteError}
          payoutAmount={payoutAmount}
          btcAddress={btcAddress}
          onContinue={handleAmountContinue}
        />
        <NativeBuysProviderSelectionPage
          key="provider"
          fiatCurrency={fiatCurrency}
          fiatAmount={inputFloat}
          quotes={quotes}
          payoutAmount={payoutAmount}
          isLoadingQuote={isLoadingQuote}
          selectedQuote={selectedQuote}
          selectedPaymentMethod={selectedPaymentMethod}
          onPaymentMethodChange={setSelectedPaymentMethod}
          verificationRequiredByProvider={verificationRequiredByProvider}
          loginRequiredByProvider={loginRequiredByProvider}
          onSelectQuote={quote => setSelectedProvider(quote.provider)}
          onContinue={handleContinue}
        />
      </AquaPager>
      {isVerifying && (
        <View style={StyleSheet.absoluteFill}>
          <RippleProcessing title={t('loadingTitleVerifying')} onClose={leaveFlow} />
        </View>
      )}
      <AquaModalSheet
        visible={blockedMessageKeys !== null}
        onClose={dismissModal}
        title={blockedMessageKeys ? t(blockedMessageKeys.titleKey) : ''}
        message={
          blockedMessageKeys ? blockedMessageKeys.message ?? t(blockedMessageKeys.messageKey) : ''
        }
        primaryButtonText={t('ok')}
        onPrimaryButtonPress={dismissModal}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  spacer: {
    height: 24,
  },
});
