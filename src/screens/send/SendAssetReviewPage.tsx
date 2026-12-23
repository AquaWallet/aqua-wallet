/**
 * Review screen before confirming a send. Handles three fee/execution paths from
 * one screen: on-chain BTC/Liquid, Lightning (BOLT11 or LNURL-pay via Boltz
 * submarine swap), and SideSwap Taxi (paying the Liquid fee in L-USDt instead of
 * L-BTC).
 */

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import { AquaAddressText, useAquaToast } from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import { ConfirmationSlider } from '../../components/send/ConfirmationSlider';
import {
  Asset,
  AssetId,
  useExchangeRate,
  useUtils,
  useTranslation,
  useWallet,
  useSendFee,
  DisplayUnit,
  CurrencyCode,
  useLnSendFee,
  useSwap,
  useLnurl,
  SwapFlowState,
  captureFiatRateSnapshot,
  feeShortfallShownAsSheet,
  useReceiptFee,
  lnSendTotalFee,
  type LnSubmarineLockup,
  type ApprovedLnSubmarineExecution,
} from '../../services';
import { useLaunchUrl } from '../../hooks';
import type { LnurlPayParams, LnurlPayResult } from '../../services/lightning/lnurl.types';
import type { LightningInvoiceData } from '../../services';
import { AquaTransactionSummary } from '../../components/Transaction/AquaTransactionSummary';
import { AquaChip } from '../../components/Chip/Chip';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaListItem } from '../../components/ListItem/AquaListItem';
import { RetryErrorCard } from '../../components/send/RetryErrorCard';
import { AquaIcon } from '../../components/Icon';
import { logger } from '../../utils/logger';
import { JAN3_AQUA_TO_AQUA_TRANSACTIONS_INFO_URL } from '../../config/urls';
import { InsufficientBalanceSheet } from '../../components/send/InsufficientBalanceSheet';
import { SendFeeSection } from '../../components/send/SendFeeSection';
import { LightningSwapDetailsSection } from '../../components/send/LightningSwapDetailsSection';
import { InvoiceExpiryRow } from '../../components/send/InvoiceExpiryRow';
import { LightningSwapFeeRows } from '../../components/send/LightningSwapFeeRows';

const LOG_TAG = 'SendAssetReviewPage';

export interface SendAssetReviewPageProps {
  asset: Asset;
  /** Amount in smallest unit (satoshis for BTC-like, precision-based for others) */
  amount: number;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
  recipientAddress: string;
  isSendAll: boolean;
  note?: string;
  onAddNote?: () => void;
  isLightningSend?: boolean;
  lightningInvoiceData?: LightningInvoiceData;
  lnurlPayParams?: LnurlPayParams;
  /** True when Lightning resolved to a direct Boltz-to-Boltz (Aqua → Aqua) send */
  showAquaToAquaChip?: boolean;
  /** Parent runs the send and drives navigation */
  onStartProcessing: (executeFn: () => Promise<void>) => void;
  /** True while the tx is broadcasting — spins the confirm slider */
  isProcessing?: boolean;
}

export const SendAssetReviewPage: React.FC<SendAssetReviewPageProps> = ({
  asset,
  amount,
  inputUnit,
  inputCurrency,
  recipientAddress,
  isSendAll,
  note,
  onAddNote,
  isLightningSend = false,
  lightningInvoiceData,
  lnurlPayParams,
  showAquaToAquaChip = false,
  onStartProcessing,
  isProcessing = false,
}) => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const { rate, satoshiToFiat, currency: fiatCurrency } = useExchangeRate(inputCurrency);
  const { format, units } = useUtils();
  const { t } = useTranslation();

  // Boltz-to-Boltz (Aqua → Aqua): a Lightning payment resolved to a direct Liquid send.
  // Tapping the "Liquid to Liquid detected" chip opens the JAN3 Aqua-to-Aqua docs.
  const openAquaToAquaDocs = useLaunchUrl(JAN3_AQUA_TO_AQUA_TRANSACTIONS_INFO_URL);

  const lbtcAsset = Asset.fromId(AssetId.LBTC);
  const { sendTransaction, sendTaxiTransaction, saveLightningSendFiatSnapshot } = useWallet();
  // For BOLT11 invoice: use invoice amount. For LNURL: use the entered amount.
  const lightningInvoiceAmount =
    isLightningSend && (lightningInvoiceData || lnurlPayParams)
      ? lightningInvoiceData?.amount || amount || 0
      : undefined;
  const {
    sendFee: lightningFee,
    isLive: areSubmarineFeesLive,
    isLoading: isLoadingSubmarineFees,
    refresh: refreshSubmarineFees,
  } = useLnSendFee(lightningInvoiceAmount);
  const { createSubmarineSwap, executeSwap: executeSwapOrder } = useSwap();
  const { callLnurlPay } = useLnurl();

  const [timeRemaining, setTimeRemaining] = useState<number>(
    lightningInvoiceData?.timeRemaining ?? 0,
  );

  useEffect(() => {
    if (!isLightningSend || !lightningInvoiceData || timeRemaining <= 0) return;

    const interval = setInterval(() => {
      setTimeRemaining(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isLightningSend, lightningInvoiceData, timeRemaining]);

  const isUsdt = asset.isAnyUsdt();

  const isBtcAsset = asset.isBTC();

  const isLbtcAsset = asset.isLBTC();

  const fee = useSendFee({
    asset,
    address: recipientAddress,
    amount,
    sendAll: isSendAll,
    enabled: !isLightningSend,
  });
  const { quote, error, feeChoice, selectedFee, canSend, recipientAmount, selectFeeChoice, retry } =
    fee;
  // The sheet is derived from the quote, so dismissing it is a local flag; a retry re-arms it.
  const [feeSheetDismissed, setFeeSheetDismissed] = useState(false);
  const handleRetry = useCallback(() => {
    setFeeSheetDismissed(false);
    retry();
  }, [retry]);

  const receiptFee = useReceiptFee(inputUnit, inputCurrency);

  const handleCustomFeePress = useCallback(() => {
    if (quote?.vsize == null || quote.minCustomFeeRate == null) return;
    navigation.navigate(Routes.CUSTOM_FEE, {
      minFeeRate: quote.minCustomFeeRate,
      transactionVsize: quote.vsize,
      onSelectFee: feeRate => {
        logger.log(LOG_TAG, `Custom fee selected: ${feeRate} Sat/vB`);
        selectFeeChoice({ kind: 'custom', feeRate });
      },
      inputCurrency,
    });
  }, [quote, navigation, selectFeeChoice, inputCurrency]);

  const insufficientFeeSheet = feeShortfallShownAsSheet(error) ? error : null;

  const handleLightningSend = useCallback(async () => {
    // Freeze one live-cache snapshot at press time, before the async send can outrun it.
    const fiatRateSnapshot = captureFiatRateSnapshot(inputCurrency);

    let invoiceString: string;
    let invoiceAmount: number;
    // LUD-09 successAction returned by the LNURL provider (e.g. Tando's M-Pesa receipt link).
    // Only populated for LNURL sends; null for direct BOLT11 flows.
    let lnurlSuccessAction: LnurlPayResult['successAction'] = null;

    if (lnurlPayParams) {
      // LNURL flow: fetch invoice from callback.
      // The user's `note` doubles as the LUD-12 comment when the provider
      // accepts one (gated inside LnurlService by `commentAllowed`). The note is
      // entered on this page, so the invoice is fetched here (not at the earlier
      // Boltz-to-Boltz detection step) to carry the comment.
      logger.log(LOG_TAG, 'Fetching invoice from LNURL-pay callback');
      const lnurlResult = await callLnurlPay({
        payParams: lnurlPayParams,
        amountSatoshis: amount,
        comment: note,
      });
      invoiceString = lnurlResult.pr;
      lnurlSuccessAction = lnurlResult.successAction;
      invoiceAmount = amount;
    } else if (lightningInvoiceData) {
      if (timeRemaining <= 0) {
        throw new Error(t('sendInvoiceExpiredMessage'));
      }
      invoiceString = lightningInvoiceData.invoice;
      invoiceAmount = lightningInvoiceData.amount || amount || 0;
    } else {
      throw new Error(t('errorNoLightningInvoiceData'));
    }

    if (!lightningFee) {
      throw new Error(t('feeEstimationFailed'));
    }

    logger.log(LOG_TAG, 'Executing Lightning submarine swap');

    const execution: ApprovedLnSubmarineExecution = {
      invoice: invoiceString,
      approvedFees: lightningFee.approvedFees,
      ...(lnurlPayParams ? { lnurlSource: recipientAddress } : {}),
      ...(lnurlSuccessAction?.tag === 'url' && lnurlSuccessAction.url
        ? { receiptUrl: lnurlSuccessAction.url }
        : {}),
    };
    const { order } = await createSubmarineSwap(execution, invoiceAmount);
    const executedOrder = await executeSwapOrder(order.id);

    if (executedOrder.status === SwapFlowState.FAILED) {
      // Throw the typed error when the provider gave us one: it localizes into a
      // headline and keeps the native layer's raw text as the detail.
      throw executedOrder.error ?? new Error(executedOrder.errorMessage || t('errorSwapFailed'));
    }

    logger.log(LOG_TAG, 'Submarine swap executed', {
      orderId: executedOrder.serviceOrderId,
      status: executedOrder.status,
    });

    saveLightningSendFiatSnapshot(executedOrder, fiatRateSnapshot, note);

    const lockup = executedOrder.providerData as LnSubmarineLockup | undefined;
    const totalLnFee = lockup
      ? lnSendTotalFee(lockup.lockupAmount, invoiceAmount, lockup.lockupTxFee)
      : undefined;
    // The lockup is broadcast, so the fee is final.
    const receipt =
      totalLnFee != null
        ? receiptFee(totalLnFee, lbtcAsset, false, fiatRateSnapshot, { approx: false })
        : undefined;
    // The details screen truncates it; a pre-cut invoice would also be what gets copied.
    const displayAddress = lnurlPayParams ? recipientAddress : invoiceString;
    navigation.navigate(Routes.ASSET_SUCCESS, {
      transactionId: executedOrder.txHash || executedOrder.serviceOrderId || '',
      assetId: AssetId.LIGHTNING,
      amount: invoiceAmount,
      inputUnit,
      inputCurrency,
      recipientAddress: displayAddress,
      feeAmount: totalLnFee,
      ...(receipt ?? {}),
      fiatRateSnapshot,
      swapOrderId: executedOrder.serviceOrderId,
      lnurlSource: lnurlPayParams ? recipientAddress : undefined,
      receiptUrl:
        lnurlSuccessAction?.tag === 'url' && lnurlSuccessAction.url
          ? lnurlSuccessAction.url
          : undefined,
      receiptLabel: lnurlSuccessAction?.description ?? undefined,
    });
  }, [
    amount,
    note,
    lightningInvoiceData,
    lnurlPayParams,
    callLnurlPay,
    timeRemaining,
    lightningFee,
    recipientAddress,
    navigation,
    createSubmarineSwap,
    executeSwapOrder,
    saveLightningSendFiatSnapshot,
    lbtcAsset,
    inputUnit,
    inputCurrency,
    receiptFee,
    t,
  ]);

  const handleStandardSend = useCallback(async () => {
    // Freeze one live-cache snapshot at press time, before the async send can outrun it.
    const fiatRateSnapshot = captureFiatRateSnapshot(inputCurrency);
    // Refuse a selection that cannot pay (unreachable via UI: disabled tiles can't
    // be selected and the slider requires an enabled option).
    if (!selectedFee?.isEnabled) {
      throw new Error('No payable fee option selected');
    }

    let transactionId: string;
    let feeAmount: number;
    let sentAmount: number;
    if (selectedFee.build === 'taxi') {
      logger.log(LOG_TAG, 'Sending via SideSwap Taxi (USDt fee)', { amount, isSendAll });
      const {
        txId,
        assetFee,
        sentAmount: taxiSentAmount,
      } = await sendTaxiTransaction({
        address: recipientAddress,
        amount,
        assetId: asset.id,
        sendAll: isSendAll,
        memo: note,
        fiatRateSnapshot,
        approvedFee: selectedFee.feeAmount,
      });
      transactionId = txId;
      feeAmount = assetFee;
      sentAmount = taxiSentAmount;
    } else {
      logger.log(LOG_TAG, 'Sending transaction', {
        amount: recipientAmount,
        assetId: asset.id,
        feeRate: selectedFee.feeRate,
        isSendAll,
      });
      const {
        txId,
        feeAmount: actualFeeAmount,
        sentAmount: broadcastAmount,
      } = await sendTransaction({
        address: recipientAddress,
        amount: recipientAmount,
        assetId: asset.id,
        feeRate: selectedFee.feeRate,
        sendAll: isSendAll,
        memo: note,
        fiatRateSnapshot,
      });
      transactionId = txId;
      // GDK's actual fee and resolved amount win over the estimate, so the receipt matches the ghost row.
      feeAmount = actualFeeAmount ?? selectedFee.feeAmount;
      sentAmount = broadcastAmount ?? recipientAmount;
    }
    logger.log(LOG_TAG, 'Transaction broadcast successful', { transactionId });

    const isTaxiFee = selectedFee.build === 'taxi';
    const receipt = receiptFee(feeAmount, asset, isTaxiFee, fiatRateSnapshot, { approx: false });
    navigation.navigate(Routes.ASSET_SUCCESS, {
      transactionId,
      assetId: asset.id,
      amount: sentAmount,
      inputUnit,
      inputCurrency,
      recipientAddress,
      feeAmount,
      isTaxiFee,
      ...receipt,
      fiatRateSnapshot,
    });
  }, [
    selectedFee,
    recipientAmount,
    amount,
    recipientAddress,
    asset,
    isSendAll,
    note,
    navigation,
    inputUnit,
    inputCurrency,
    receiptFee,
    sendTransaction,
    sendTaxiTransaction,
  ]);

  const handleConfirm = useCallback(async () => {
    logger.log(LOG_TAG, `Confirming transaction with ${feeChoice?.kind} fee`);

    const executeFn = async () => {
      if (isLightningSend && (lightningInvoiceData || lnurlPayParams)) {
        try {
          await handleLightningSend();
        } catch (error) {
          // A retry must be approved on live fees, not stale ones.
          void refreshSubmarineFees();
          throw error;
        }
      } else {
        await handleStandardSend();
      }
    };

    onStartProcessing(executeFn);
  }, [
    feeChoice,
    isLightningSend,
    lightningInvoiceData,
    lnurlPayParams,
    handleLightningSend,
    handleStandardSend,
    refreshSubmarineFees,
    onStartProcessing,
  ]);

  const handleCopyAddress = useCallback(() => {
    Clipboard.setString(recipientAddress);
    showToast(t('addressCopied'));
  }, [recipientAddress, showToast, t]);

  const fiatAmount = useMemo(() => {
    if (!rate) return '';

    if (isLightningSend && lightningInvoiceData?.amount) {
      const fiat = satoshiToFiat(lightningInvoiceData.amount);
      return format.fiat(-fiat, fiatCurrency);
    }

    if (isUsdt) {
      // Stablecoins are already fiat-denominated, no secondary conversion needed
      return '';
    } else if (isBtcAsset || isLbtcAsset) {
      const fiat = satoshiToFiat(recipientAmount);
      return format.fiat(-fiat, fiatCurrency);
    }

    return '';
  }, [
    recipientAmount,
    rate,
    isUsdt,
    isBtcAsset,
    isLbtcAsset,
    format,
    satoshiToFiat,
    fiatCurrency,
    isLightningSend,
    lightningInvoiceData,
  ]);

  const cryptoAmount = useMemo(() => {
    // (Lightning invoice amounts are normalised to satoshis by AddressValidatorService)
    if (isLightningSend && lightningInvoiceData?.amount) {
      return format.crypto(-lightningInvoiceData.amount, asset);
    }
    return format.crypto(
      -recipientAmount,
      asset,
      inputUnit,
      { compactStablecoin: true, revealFullPrecision: true },
      inputCurrency,
    );
  }, [
    recipientAmount,
    asset,
    format,
    inputUnit,
    inputCurrency,
    isLightningSend,
    lightningInvoiceData,
  ]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.content}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <AquaTransactionSummary
            asset={isLightningSend ? Asset.fromId(AssetId.LIGHTNING) : asset}
            iconVariant={isLightningSend ? 'composite' : undefined}
            assetTicker={units.getAssetUnitLabel(
              isLightningSend ? asset.getRedirectAsset() : asset,
              inputUnit,
            )}
            amountCrypto={cryptoAmount}
            amountFiat={fiatAmount}
          />

          <View style={{ height: 16 }} />

          <AquaCard.surface borderRadius={8} elevation={0}>
            <AquaListItem
              title={t('recipient')}
              onTap={handleCopyAddress}
              contentWidget={
                <AquaAddressText
                  address={recipientAddress}
                  color={theme.colors.textSecondary}
                  truncate={isLightningSend}
                  truncateLength={64}
                  shouldWrap={!isLightningSend}
                />
              }
              iconTrailing={AquaIcon.copy({
                size: 18,
                color: theme.colors.textSecondary,
              })}
            />

            <View style={[styles.divider, { backgroundColor: theme.colors.surfaceSecondary }]} />

            {isLightningSend && lightningFee && lightningInvoiceData && (
              <>
                <InvoiceExpiryRow timeRemaining={timeRemaining} />

                <View
                  style={[styles.divider, { backgroundColor: theme.colors.surfaceSecondary }]}
                />
              </>
            )}

            {isLightningSend && lightningFee && (
              <>
                <LightningSwapFeeRows
                  totalFee={lightningFee.totalFee}
                  percentageFee={lightningFee.approvedFees.percentageFee}
                  inputUnit={inputUnit}
                  inputCurrency={inputCurrency}
                />

                <View
                  style={[styles.divider, { backgroundColor: theme.colors.surfaceSecondary }]}
                />
              </>
            )}

            <AquaListItem
              title={note || t('addNote')}
              onTap={onAddNote}
              iconLeading={AquaIcon.edit({
                size: 24,
                color: theme.colors.textPrimary,
              })}
              iconTrailing={
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              }
            />
          </AquaCard.surface>

          {isLightningSend && lightningFee && (
            <>
              <View style={{ height: 18 }} />

              <LightningSwapDetailsSection />

              <View style={{ height: 16 }} />
            </>
          )}

          {!isLightningSend && (
            <SendFeeSection
              fee={fee}
              onRetry={handleRetry}
              inputUnit={inputUnit}
              inputCurrency={inputCurrency}
              onCustomFeePress={handleCustomFeePress}
            />
          )}

          {showAquaToAquaChip && (
            <>
              <View style={{ height: 16 }} />
              {AquaChip.accent({
                label: t('aquaToAquaDetected'),
                icon: AquaIcon.infoCircle({ size: 18, color: theme.colors.accentBrand }),
                onPress: openAquaToAquaDocs,
                style: { alignSelf: 'center' },
              })}
            </>
          )}

          {/* Invoice Expired Warning — only for direct BOLT11 invoices */}
          {isLightningSend && lightningInvoiceData && timeRemaining <= 0 && (
            <AquaCard.surface borderRadius={8} elevation={0}>
              <AquaListItem
                title={t('invoiceExpired')}
                subtitle={t('sendInvoiceExpiredMessage')}
                iconLeading={AquaIcon.warning({
                  size: 24,
                  color: theme.colors.accentDanger,
                })}
              />
            </AquaCard.surface>
          )}

          {isLightningSend && !isLoadingSubmarineFees && !areSubmarineFeesLive && (
            <RetryErrorCard
              title={t('feeEstimationFailed')}
              onRetry={refreshSubmarineFees}
              style={{ marginTop: 16 }}
            />
          )}

          {/* Bottom padding for slider */}
          <View style={{ height: 100 }} />
        </ScrollView>

        <View style={[styles.sliderContainer, { backgroundColor: theme.colors.surfaceBackground }]}>
          <ConfirmationSlider
            text={t('slideToSendCta')}
            onConfirm={handleConfirm}
            enabled={
              isLightningSend
                ? !isLoadingSubmarineFees &&
                  (lnurlPayParams
                    ? lightningFee !== null // LNURL: no expiry check (invoice doesn't exist yet)
                    : timeRemaining > 0 && lightningFee !== null) // BOLT11: check expiry
                : canSend
            }
            sliderState={isProcessing ? 'inProgress' : 'initial'}
          />
        </View>
      </View>

      <InsufficientBalanceSheet
        visible={insufficientFeeSheet !== null && !feeSheetDismissed}
        onClose={() => setFeeSheetDismissed(true)}
        currentBalance={
          insufficientFeeSheet
            ? format.crypto(
                insufficientFeeSheet.balance,
                asset,
                inputUnit,
                { withTicker: true },
                inputCurrency,
              )
            : undefined
        }
        requiredAmount={
          insufficientFeeSheet?.required != null
            ? format.crypto(
                insufficientFeeSheet.required,
                asset,
                inputUnit,
                { withTicker: true, approx: insufficientFeeSheet.requiredIsEstimate },
                inputCurrency,
              )
            : undefined
        }
      />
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
    paddingBottom: 16,
  },
  divider: {
    height: 1,
  },
  sliderContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
});
