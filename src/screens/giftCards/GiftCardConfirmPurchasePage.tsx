import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaListItem } from '../../components/ListItem/AquaListItem';
import { AquaTransactionSummary } from '../../components/Transaction/AquaTransactionSummary';
import {
  ConfirmationSlider,
  SLIDER_DEFAULT_THUMB_SIZE,
} from '../../components/send/ConfirmationSlider';
import { InsufficientBalanceSheet } from '../../components/send/InsufficientBalanceSheet';
import { LightningSwapDetailsSection } from '../../components/send/LightningSwapDetailsSection';
import { InvoiceExpiryRow } from '../../components/send/InvoiceExpiryRow';
import { LightningSwapFeeRows } from '../../components/send/LightningSwapFeeRows';
import { RetryErrorCard } from '../../components/send/RetryErrorCard';
import { SendFeeSection } from '../../components/send/SendFeeSection';
import {
  AquaButton,
  AquaIndefiniteProgressIndicator,
  AquaSkeleton,
  AquaText,
  EmptyListState,
  GiftCardBrandLogo,
  AquaIcon,
  AquaDivider,
} from '../../components';
import { useCountdown } from '../../hooks';
import { Routes, useAppNavigation } from '../../navigation';
import {
  type Asset,
  feeShortfallShownAsSheet,
  formatGiftCardAmount,
  useErrorMessage,
  useExchangeRate,
  useTranslation,
  useUtils,
  type GiftCardCheckoutState,
  type GiftCardPaymentFee,
  type GiftCardProduct,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';

/** AquaListItem only reserves leading space when iconLeading is set, so every
 * row in a card needs one of this same width or their titles won't line up. */
const LEADING_ICON_SIZE = 40;

export interface GiftCardConfirmPurchasePageProps {
  product: GiftCardProduct | null;
  amount: number | null;
  paymentAsset: Asset | null;
  checkout: GiftCardCheckoutState;
  onRetryCheckout: () => void;
  fee: GiftCardPaymentFee;
  isPaying: boolean;
  payError: unknown;
  onConfirmPay: () => void;
}

export const GiftCardConfirmPurchasePage: React.FC<GiftCardConfirmPurchasePageProps> = ({
  product,
  amount,
  paymentAsset,
  checkout,
  onRetryCheckout,
  fee,
  isPaying,
  payError,
  onConfirmPay,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { format, units } = useUtils();
  const { formatError } = useErrorMessage();
  const { rate, satoshiToFiat, currency: fiatCurrency } = useExchangeRate();

  const sendFee = fee.kind === 'onChain' ? fee.sendFee : null;
  const [feeSheetDismissed, setFeeSheetDismissed] = useState(false);
  const insufficientFeeSheet =
    sendFee && feeShortfallShownAsSheet(sendFee.error) ? sendFee.error : null;

  const { secondsRemaining, start: startCountdown, stop: stopCountdown } = useCountdown();
  const invoiceExpiresAt =
    checkout.status === 'ready' || checkout.status === 'paid'
      ? checkout.order.payment.expiresAt
      : undefined;
  useEffect(() => {
    if (invoiceExpiresAt == null) {
      stopCountdown();
      return;
    }
    startCountdown(Math.max(0, Math.ceil((invoiceExpiresAt - Date.now()) / 1000)));
  }, [invoiceExpiresAt, startCountdown, stopCountdown]);

  const handleCustomFeePress = useCallback(() => {
    const feeQuote = sendFee?.quote;
    if (!sendFee || feeQuote?.vsize == null || feeQuote.minCustomFeeRate == null) return;
    navigation.navigate(Routes.CUSTOM_FEE, {
      minFeeRate: feeQuote.minCustomFeeRate,
      transactionVsize: feeQuote.vsize,
      onSelectFee: feeRate => sendFee.selectFeeChoice({ kind: 'custom', feeRate }),
    });
  }, [sendFee, navigation]);

  if (checkout.status === 'error') {
    return (
      <View style={styles.container}>
        <EmptyListState
          style={styles.errorState}
          icon={<AquaIcon.warning size={32} color={theme.colors.accentDanger} />}
          title={t('giftCardCheckoutErrorTitle')}
          subtitle={formatError(checkout.error)}
        />
        <View style={styles.footer}>
          <AquaButton.secondary text={t('tryAgain')} onPress={onRetryCheckout} />
        </View>
      </View>
    );
  }

  const quote =
    checkout.status === 'creatingOrder' || checkout.status === 'ready' || checkout.status === 'paid'
      ? checkout.quote
      : null;

  if (!product || amount == null || !paymentAsset || !quote) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <AquaSkeleton.Group gap={spacing.m1}>
            <AquaSkeleton.Box width="100%" height={80} borderRadius={16} />
            <AquaSkeleton.Box width="100%" height={100} borderRadius={8} />
          </AquaSkeleton.Group>
        </ScrollView>
      </View>
    );
  }

  // What the slider pays; can differ slightly from the cached quote.
  const payAmount =
    checkout.status === 'ready' || checkout.status === 'paid'
      ? checkout.order.payment.amount
      : quote.amount;
  const discountFiat = formatGiftCardAmount(quote.discountFiat, product, 2);
  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaTransactionSummary
          asset={paymentAsset}
          assetTicker={units.getAssetUnitLabel(paymentAsset)}
          amountCrypto={format.crypto(-payAmount, paymentAsset)}
          amountFiat={rate ? format.fiat(-satoshiToFiat(payAmount), fiatCurrency) : undefined}
          iconVariant={paymentAsset.isLightning() ? 'composite' : undefined}
        />

        <View style={styles.spacer} />
        <AquaCard.surface borderRadius={8} elevation={0}>
          <AquaListItem
            iconLeading={
              <GiftCardBrandLogo
                name={product.name}
                imageUrl={product.squareImageUrl}
                style={styles.brandLogo}
              />
            }
            title={product.name}
            titleMaxLines={0}
            contentWidget={
              <View style={styles.giftCardAmount}>
                <AquaText.body2Medium
                  text={formatGiftCardAmount(amount, product)}
                  color={theme.colors.textSecondary}
                />
              </View>
            }
            iconTrailing={
              <AquaText.body2Medium
                text={t('giftCardQuantity', { count: 1 })}
                color={theme.colors.textSecondary}
              />
            }
          />
          {quote.discount > 0 ? (
            <>
              <AquaDivider color={theme.colors.surfaceSecondary} />
              <AquaListItem
                title={t('giftCardDiscount')}
                iconTrailing={
                  <View style={styles.discountTrailing}>
                    <AquaText.body2Medium
                      text={format.crypto(quote.discount, paymentAsset, undefined, {
                        sign: 'always',
                        withTicker: true,
                      })}
                      color={theme.colors.textSecondary}
                    />
                    <AquaText.body2Medium
                      text={
                        product.discountPercentage != null
                          ? t('giftCardDiscountFiatPercent', {
                              amount: discountFiat,
                              percent: product.discountPercentage,
                            })
                          : discountFiat
                      }
                      color={theme.colors.textSecondary}
                    />
                  </View>
                }
              />
            </>
          ) : null}
          {fee.kind === 'lightning' && secondsRemaining != null ? (
            <>
              <AquaDivider color={theme.colors.surfaceSecondary} />
              <InvoiceExpiryRow timeRemaining={secondsRemaining} />
            </>
          ) : null}
        </AquaCard.surface>

        {sendFee ? (
          <SendFeeSection
            fee={sendFee}
            onRetry={sendFee.retry}
            onCustomFeePress={handleCustomFeePress}
          />
        ) : null}

        {fee.kind === 'lightning' ? (
          <>
            <View style={styles.spacer} />
            <AquaCard.surface borderRadius={8} elevation={0}>
              {fee.swapFee ? (
                <LightningSwapFeeRows {...fee.swapFee} />
              ) : (
                <AquaSkeleton.Box width="100%" height={150} borderRadius={8} />
              )}
            </AquaCard.surface>
            {fee.problem ? (
              <RetryErrorCard
                title={fee.problem}
                onRetry={fee.feesUnavailable ? fee.refreshFees : undefined}
                style={styles.warningCard}
              />
            ) : null}
            <View style={styles.sectionSpacer} />
            <LightningSwapDetailsSection />
          </>
        ) : null}

        {payError ? (
          <RetryErrorCard
            title={t('somethingWentWrong')}
            message={formatError(payError)}
            style={styles.warningCard}
          />
        ) : null}
      </ScrollView>

      <View style={styles.sliderContainer}>
        {checkout.status === 'creatingOrder' ? (
          <View style={styles.preparing}>
            <AquaIndefiniteProgressIndicator />
            <AquaText.body2
              text={t('giftCardPreparingOrder')}
              style={{ color: theme.colors.textSecondary }}
            />
          </View>
        ) : (
          <ConfirmationSlider
            text={t('nativeBuysSlideToBuy')}
            onConfirm={onConfirmPay}
            enabled={checkout.status === 'ready' && fee.canPay && !isPaying}
            sliderState={
              checkout.status === 'paid' ? 'completed' : isPaying ? 'inProgress' : 'initial'
            }
          />
        )}
      </View>

      <InsufficientBalanceSheet
        visible={insufficientFeeSheet !== null && !feeSheetDismissed}
        onClose={() => setFeeSheetDismissed(true)}
        currentBalance={
          insufficientFeeSheet
            ? format.crypto(insufficientFeeSheet.balance, paymentAsset, undefined, {
                withTicker: true,
              })
            : undefined
        }
        requiredAmount={
          insufficientFeeSheet
            ? format.crypto(insufficientFeeSheet.required, paymentAsset, undefined, {
                withTicker: true,
              })
            : undefined
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  errorState: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.m1,
  },
  spacer: {
    height: spacing.m1,
  },
  sectionSpacer: {
    height: 18,
  },
  warningCard: {
    marginTop: spacing.m1,
  },
  giftCardAmount: {
    marginTop: spacing.xs,
  },
  discountTrailing: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  brandLogo: {
    width: LEADING_ICON_SIZE,
    height: LEADING_ICON_SIZE,
    borderRadius: spacing.s,
  },
  footer: {
    paddingHorizontal: spacing.m1,
    paddingBottom: spacing.m1,
  },
  sliderContainer: {
    paddingTop: spacing.m1,
    paddingHorizontal: spacing.m1,
    paddingBottom: 12,
  },
  preparing: {
    minHeight: SLIDER_DEFAULT_THUMB_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.s,
  },
});
