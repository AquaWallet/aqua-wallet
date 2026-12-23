import React, { useCallback } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import type { SendSuccessParams } from '../../navigation/types';
import { AquaLink } from '../../components/Link/AquaLink';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaIcon } from '../../components/Icon';
import { useAppNavigation, Routes } from '../../navigation';
import {
  useUtils,
  useTandoReceipt,
  useTranslation,
  useSwapOrder,
  Asset,
  SwapOrderStatus,
  buildGhostSendTransaction,
  GiftCardProviderId,
} from '../../services';
import { logger } from '../../utils/logger';
import { TxSuccessLayout, TX_SUCCESS_DARK_BLUE } from '../shared/TxSuccessLayout';

const LOG_TAG = 'SendSuccessContent';

interface SendSuccessContentProps {
  params: SendSuccessParams;
  onDone: () => void;
}

export const SendSuccessContent: React.FC<SendSuccessContentProps> = ({ params, onDone }) => {
  const navigation = useAppNavigation();
  const { format, displayUnit } = useUtils();
  const { t } = useTranslation();

  const {
    transactionId: txId,
    assetId,
    amount,
    sentAmount,
    inputUnit,
    inputCurrency,
    recipientAddress,
    feeAmount,
    isTaxiFee,
    feeFormatted,
    feeAmountFiat,
    fiatRateSnapshot,
    swapOrderId,
    lnurlSource,
    receiptUrl,
    receiptLabel,
    giftCardOrder,
  } = params;

  const { receiptUrl: safeReceiptUrl, openReceipt: handleReceiptPress } = useTandoReceipt({
    lnurlSource,
    receiptUrl,
  });

  const asset = Asset.fromId(assetId);

  const { order: swapOrder } = useSwapOrder(swapOrderId);
  // A broadcast lockup does not mean the provider has paid the invoice.
  const headline =
    asset.isLightning() && swapOrder?.status !== SwapOrderStatus.COMPLETED
      ? t('youAreSending')
      : t('commonSuccessfullySent');

  const handleViewReceipt = useCallback(() => {
    if (!txId || !asset) {
      logger.warn(LOG_TAG, 'No transaction ID or asset available');
      return;
    }

    // Pending fallback shown until GDK indexes the tx (shared with the list ghost row).
    const transaction = buildGhostSendTransaction({
      txHash: txId,
      asset,
      recipientAmount: amount,
      sentAmount,
      address: recipientAddress,
      timestamp: Date.now(),
      // Receipt keeps the unit the user sent in, which may differ from the global one.
      displayUnit: inputUnit ?? displayUnit,
      rate: null,
      feeAmount,
      isTaxiFee,
      feeFormatted,
      feeAmountFiat,
      fiatRateSnapshot,
      orderId: swapOrderId,
    });

    // transaction.id + asset.id drive the details live lookup
    navigation.reset({
      index: 1,
      routes: [
        { name: Routes.HOME },
        { name: Routes.ASSET_TRANSACTION_DETAILS, params: { transaction, isReceipt: true } },
      ],
    });
  }, [
    navigation,
    txId,
    asset,
    amount,
    sentAmount,
    recipientAddress,
    feeAmount,
    isTaxiFee,
    feeFormatted,
    feeAmountFiat,
    fiatRateSnapshot,
    swapOrderId,
    displayUnit,
    inputUnit,
  ]);

  const handleViewGiftCard = useCallback(() => {
    if (!giftCardOrder) {
      return;
    }
    // Back from Card Details goes to the bought cards, then to wherever the purchase started.
    const routes = [
      { name: Routes.HOME },
      ...(giftCardOrder.provider === GiftCardProviderId.USEBITCOIN
        ? [{ name: Routes.GIFT_CARDS_USEBITCOIN }]
        : []),
      {
        name: Routes.GIFT_CARDS,
        params: { provider: giftCardOrder.provider, initialTab: 'your' as const },
      },
      { name: Routes.GIFT_CARDS_ORDER_DETAILS, params: giftCardOrder },
    ];
    navigation.reset({ index: routes.length - 1, routes });
  }, [navigation, giftCardOrder]);

  // Match the unit + currency the send flow used, not the global display unit.
  const formattedAmount = format.crypto(
    amount,
    asset,
    inputUnit,
    { withTicker: true, compactStablecoin: true, revealFullPrecision: true },
    inputCurrency,
  );

  return (
    <TxSuccessLayout
      asset={asset}
      label={headline}
      formattedAmount={formattedAmount}
      onDone={onDone}
      primaryAction={
        giftCardOrder ? { text: t('giftCardViewDetails'), onPress: handleViewGiftCard } : undefined
      }
      ctaAccessory={
        // Provider-supplied receipt link (e.g. Tando's M-Pesa receipt).
        safeReceiptUrl ? (
          <TouchableOpacity
            style={styles.successActionRow}
            onPress={handleReceiptPress}
            accessibilityRole="link"
            accessibilityLabel={receiptLabel ?? t('commonSwapViewReceipt')}
          >
            <AquaIcon.externalLink size={18} color={TX_SUCCESS_DARK_BLUE} />
            <View style={styles.successActionTextWrap}>
              <AquaLink
                variant="body1Medium"
                text={receiptLabel || t('commonSwapViewReceipt')}
                color={TX_SUCCESS_DARK_BLUE}
              />
            </View>
          </TouchableOpacity>
        ) : null
      }
      secondaryAction={
        giftCardOrder ? undefined : (
          <AquaButton.tertiary
            text={t('commonSwapViewReceipt')}
            onPress={handleViewReceipt}
            textColor={TX_SUCCESS_DARK_BLUE}
            borderColor={TX_SUCCESS_DARK_BLUE}
          />
        )
      }
    />
  );
};

const styles = StyleSheet.create({
  successActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 16,
  },
  successActionTextWrap: {
    flexShrink: 1,
  },
});
