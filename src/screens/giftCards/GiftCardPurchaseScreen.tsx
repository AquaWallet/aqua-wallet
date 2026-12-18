import React, { useCallback } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RouteProp } from '@react-navigation/native';
import { AquaIcon, AquaPager, AquaTopAppBar, GiftCardContactForm } from '../../components';
import { useBackToPreviousStep } from '../../hooks';
import { Routes, useAppNavigation, useRoute, type RootStackParamList } from '../../navigation';
import { GiftCardPurchaseStep, useGiftCardPurchase, useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { GiftCardAmountPage } from './GiftCardAmountPage';
import { GiftCardConfirmPurchasePage } from './GiftCardConfirmPurchasePage';
import { GiftCardDetailsPage } from './GiftCardDetailsPage';
import { GiftCardPaymentPage } from './GiftCardPaymentPage';

const HEART_SIZE = 24;

export const GiftCardPurchaseScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.GIFT_CARDS_PURCHASE>>();
  const { provider, cardId } = route.params;

  const {
    step,
    stepIndex,
    steps,
    isFirstStep,
    storesOrdersOnDevice,
    intent,
    product,
    isLoading,
    error,
    retry,
    priceRange,
    region,
    isSaved,
    toggleFavorite,
    amount,
    setAmount,
    isEnteringOtherAmount,
    setEnteringOtherAmount,
    contact,
    setContactField,
    paymentAsset,
    selectPaymentAsset,
    payableAssetIds,
    checkout,
    retryCheckout,
    onBuy,
    onSendAsGift,
    goToPreviousStep,
    confirmAmount,
    confirmContact,
    fee,
    isPaying,
    payError,
    confirmPay,
  } = useGiftCardPurchase(provider, cardId);

  const handleConfirmPay = useCallback(async () => {
    // Read before paying: later checkout state can't be trusted to still name this order.
    const orderId = checkout.status === 'ready' ? checkout.order.uuid : null;
    const result = await confirmPay();
    if (!result) {
      return;
    }
    navigation.navigate(Routes.ASSET_SUCCESS, {
      transactionId: result.txId,
      assetId: result.assetId,
      amount: result.amount,
      recipientAddress: result.recipient,
      feeAmount: result.feeAmount,
      swapOrderId: result.swapOrderId,
      giftCardOrder: storesOrdersOnDevice && orderId ? { provider, orderId } : undefined,
    });
  }, [checkout, confirmPay, navigation, storesOrdersOnDevice, provider]);

  const goToPreviousStepDismissingKeyboard = useCallback(() => {
    Keyboard.dismiss();
    goToPreviousStep();
  }, [goToPreviousStep]);

  const handleBack = useCallback(() => {
    if (isFirstStep) {
      navigation.goBack();
      return;
    }
    goToPreviousStepDismissingKeyboard();
  }, [isFirstStep, navigation, goToPreviousStepDismissingKeyboard]);

  useBackToPreviousStep(!isFirstStep, goToPreviousStepDismissingKeyboard);

  const stepTitles: Partial<Record<GiftCardPurchaseStep, string>> = {
    [GiftCardPurchaseStep.Amount]:
      product?.amounts.fixed.length && !isEnteringOtherAmount
        ? t('giftCardChooseAmount')
        : t('giftCardEnterAmount'),
    [GiftCardPurchaseStep.Contact]:
      intent === 'gift' ? t('giftCardRecipientTitle') : t('giftCardContactTitle'),
    [GiftCardPurchaseStep.Payment]: t('lnAddressEditPayWith'),
    [GiftCardPurchaseStep.Confirm]: t('giftCardConfirmPurchaseTitle'),
  };
  const title = stepTitles[step];

  const saveAction =
    step === GiftCardPurchaseStep.Details ? (
      <TouchableOpacity
        key="save"
        onPress={toggleFavorite}
        disabled={!product}
        accessibilityRole="button"
        accessibilityLabel={t(isSaved ? 'giftCardRemoveFromSaved' : 'giftCardSaveToFavorites')}
      >
        {isSaved ? (
          <AquaIcon.heartFilled size={HEART_SIZE} color={theme.colors.accentDanger} />
        ) : (
          <AquaIcon.heart size={HEART_SIZE} color={theme.colors.textPrimary} />
        )}
      </TouchableOpacity>
    ) : null;

  const pageByStep: Record<GiftCardPurchaseStep, React.ReactElement> = {
    [GiftCardPurchaseStep.Details]: (
      <GiftCardDetailsPage
        key="details"
        product={product}
        isLoading={isLoading}
        error={error}
        retry={retry}
        priceRange={priceRange}
        region={region}
        onBuy={onBuy}
        onSendAsGift={onSendAsGift}
      />
    ),
    [GiftCardPurchaseStep.Amount]: (
      <GiftCardAmountPage
        key="amount"
        product={product}
        amount={amount}
        onAmountChange={setAmount}
        isEnteringOtherAmount={isEnteringOtherAmount}
        onEnteringOtherAmountChange={setEnteringOtherAmount}
        onContinue={confirmAmount}
      />
    ),
    // Keyed by intent so switching between Buy and Send as Gift starts with a clean form.
    [GiftCardPurchaseStep.Contact]: (
      <GiftCardContactForm
        key={`contact-${intent ?? 'buy'}`}
        intent={intent ?? 'buy'}
        contact={contact}
        onChange={setContactField}
        onContinue={confirmContact}
      />
    ),
    [GiftCardPurchaseStep.Payment]: (
      <GiftCardPaymentPage
        key="payment"
        payableAssetIds={payableAssetIds}
        onAssetSelected={selectPaymentAsset}
      />
    ),
    [GiftCardPurchaseStep.Confirm]: (
      <GiftCardConfirmPurchasePage
        key="confirm"
        product={product}
        amount={amount}
        paymentAsset={paymentAsset}
        checkout={checkout}
        onRetryCheckout={retryCheckout}
        fee={fee}
        isPaying={isPaying}
        payError={payError}
        onConfirmPay={handleConfirmPay}
      />
    ),
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={title}
        onBackPressed={handleBack}
        actions={saveAction ? [saveAction] : undefined}
      />
      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <AquaPager currentStep={stepIndex} numSteps={steps.length}>
          {steps.map(step => pageByStep[step])}
        </AquaPager>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardAvoid: {
    flex: 1,
  },
});
