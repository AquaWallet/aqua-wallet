/**
 * LUD-03 voucher redemption, from scan to settled sats.
 *
 * The redeem is two independent halves and the UI hinges on the gap between them: we create a
 * reverse swap to get an invoice, hand that invoice to the voucher's callback, and the callback
 * answering "OK" only means the service accepted it. Whether the sats actually arrived is known
 * from the swap order's claim being broadcast, which is why the processing state waits on the order
 * row rather than on the HTTP response, and why a slow redeem ends in `pending` (still going,
 * claim continues in the background) instead of the failure sheet.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaText } from '../../components/Text/AquaText';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaModalSheet } from '../../components/Modal/AquaModalSheet';
import { AquaSkeleton } from '../../components/AquaSkeleton';
import { AquaIcon, AquaAssetIcon } from '../../components/Icon';
import { AmountInput } from '../../components/send/AmountInput';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import { UnitCurrencyChip } from '../../components/send/UnitCurrencyChip';
import { RippleProcessing } from '../shared/RippleProcessing';
import { useAppNavigation, Routes } from '../../navigation';
import {
  Asset,
  AssetId,
  DisplayUnit,
  SwapOrderStatus,
  getLnurlWithdrawLimits,
  useAmountInput,
  useAmountValidation,
  useLnReceiveLimits,
  useErrorMessage,
  useExchangeRate,
  useLnurl,
  useSwap,
  useSwapOrder,
  useTranslation,
  useUtils,
} from '../../services';
import type { CurrencyCode } from '../../services';
import { logger } from '../../utils/logger';
import type { RootStackParamList } from '../../navigation/types';

const LOG_TAG = 'LnurlWithdrawScreen';

/**
 * How long to watch the swap order before telling the user it is still going. Generous because
 * the withdrawing service pays on its own schedule; expiring the wait never cancels the swap.
 */
const CLAIM_WAIT_TIMEOUT_MS = 90_000;

type FlowState = 'amount' | 'processing' | 'success' | 'pending' | 'error';

export const LnurlWithdrawScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.LNURL_WITHDRAW>>();
  const { withdrawParams } = route.params;

  const navigation = useAppNavigation();
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { format, units } = useUtils();
  const { formatError, formatErrorDetail } = useErrorMessage();
  const { rate } = useExchangeRate();
  const { limits: reverseLimits, isLoading: isLoadingLimits } = useLnReceiveLimits();
  const { getQuote, createOrder, executeSwap } = useSwap();
  const { callLnurlWithdraw } = useLnurl();

  // Sats land as L-BTC, so every amount on this screen is denominated in the claim asset.
  const asset = Asset.fromId(AssetId.LBTC);

  const [flowState, setFlowState] = useState<FlowState>('amount');
  const [orderId, setOrderId] = useState('');
  const [redeemError, setRedeemError] = useState<unknown>(null);
  const hasHandledClaimRef = useRef(false);
  /**
   * Whether the callback took the invoice. `k1` is single-use, so once it has, retrying would
   * spend a token the service already consumed and strand a second reverse swap doing it —
   * a failure after this point is final, however it reads.
   */
  const isVoucherSpentRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const { order } = useSwapOrder(orderId || undefined);

  const limits = useMemo(
    () => getLnurlWithdrawLimits(reverseLimits, withdrawParams),
    [reverseLimits, withdrawParams],
  );

  // An empty intersection means no amount could satisfy both the voucher and the swap.
  const isVoucherUnusable = !isLoadingLimits && limits.minSats > limits.maxSats;

  const amountInput = useAmountInput({ asset });
  const {
    displayAmount,
    amount: enteredAmount,
    conversionAmount,
    selection,
    decimalAllowed,
    selectedUnit,
    selectedCurrency,
    decimalSeparator,
    inputMode,
    handleNumpadKey,
    handleClear,
    handleSelectionChange,
    handleToggleInputMode,
    handleUnitChange,
  } = amountInput;

  // A fixed voucher has nothing to enter, so its single amount stands in for the input.
  const amount = withdrawParams.isFixedAmount ? withdrawParams.maxWithdrawableSats : enteredAmount;

  // An unusable voucher is a dead end rather than a correctable input, so it skips validation
  // entirely and gets a sheet; bounds are only meaningful once they intersect.
  const boundsApply = !isLoadingLimits && !isVoucherUnusable;

  const {
    isValid: amountIsValid,
    error: amountError,
    balanceOverride: limitLabel,
  } = useAmountValidation({
    amount,
    min: boundsApply ? limits.minSats : null,
    max: boundsApply ? limits.maxSats : null,
    target: {
      kind: 'crypto',
      asset,
      displayUnit: selectedUnit,
      currency: selectedCurrency,
    },
  });

  const handleClose = useCallback(() => navigation.goBack(), [navigation]);

  /**
   * Create the reverse swap, then hand its invoice to the voucher. Ordering is forced: the
   * callback needs an invoice to pay, so a failure after the swap exists leaves an unpaid swap
   * that expires on its own.
   */
  const handleRedeem = useCallback(async () => {
    logger.log(LOG_TAG, 'Redeeming voucher', { amount });
    setFlowState('processing');
    setRedeemError(null);
    hasHandledClaimRef.current = false;

    try {
      const quote = await getQuote({
        sendAsset: Asset.fromId(AssetId.LIGHTNING),
        receiveAsset: asset,
        sendAmount: amount,
      });

      const createdOrder = await createOrder(quote);
      const executedOrder = await executeSwap(createdOrder.id);

      // Reverse swaps carry their invoice in depositAddress — the address the payer pays to.
      const invoice = executedOrder.depositAddress;
      if (!invoice) {
        throw new Error(t('receiveNoInvoiceFromProvider'));
      }

      setOrderId(executedOrder.serviceOrderId || executedOrder.id);

      await callLnurlWithdraw({ withdrawParams, invoice });
      isVoucherSpentRef.current = true;
      logger.log(LOG_TAG, 'Voucher accepted, waiting on the claim');
    } catch (err) {
      logger.error(LOG_TAG, 'Redeem failed', err);
      if (!isMountedRef.current) return;
      setRedeemError(err);
      setFlowState('error');
    }
  }, [amount, asset, getQuote, createOrder, executeSwap, callLnurlWithdraw, withdrawParams, t]);

  useEffect(() => {
    if (flowState !== 'processing' || hasHandledClaimRef.current) return;

    if (order?.status === SwapOrderStatus.CLAIMING || order?.status === SwapOrderStatus.COMPLETED) {
      hasHandledClaimRef.current = true;
      logger.log(LOG_TAG, `Claim ${order.status}`, { claimTxHash: order.claimTxHash });
      setFlowState('success');
      return;
    }

    if (order?.status === SwapOrderStatus.FAILED || order?.status === SwapOrderStatus.EXPIRED) {
      hasHandledClaimRef.current = true;
      logger.warn(LOG_TAG, `Swap ended as ${order.status}`);
      setRedeemError(new Error(t('lnurlWithdrawFailedMessage')));
      setFlowState('error');
    }
  }, [flowState, order, t]);

  // The swap keeps running past this timer; only the waiting UI gives up.
  useEffect(() => {
    if (flowState !== 'processing') return;

    const timer = setTimeout(() => {
      if (hasHandledClaimRef.current) return;
      hasHandledClaimRef.current = true;
      logger.warn(LOG_TAG, 'Claim still pending when the wait expired');
      setFlowState('pending');
    }, CLAIM_WAIT_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [flowState]);

  // Reset rather than goBack: the voucher's k1 is spent, so this screen must not be revisited.
  const handleDone = useCallback(() => {
    navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] });
  }, [navigation]);

  /**
   * Sats arrive as L-BTC, so the receipt is that asset's history. It stops at the list rather
   * than the detail screen because opening details needs a Transaction, and no receive-side
   * equivalent of buildGhostSendTransaction exists yet.
   */
  const handleViewReceipt = useCallback(() => {
    navigation.reset({
      index: 1,
      routes: [
        { name: Routes.HOME },
        { name: Routes.ASSET_TRANSACTIONS, params: { assetId: AssetId.LBTC } },
      ],
    });
  }, [navigation]);

  const handleContactSupport = useCallback(() => {
    navigation.navigate(Routes.HELP_SUPPORT);
  }, [navigation]);

  const handleUnitCurrencyTap = useCallback(() => {
    navigation.navigate(Routes.UNIT_CURRENCY_SELECTION, {
      asset,
      currentUnit: selectedUnit,
      currentCurrency: selectedCurrency,
      onSelect: (unit: DisplayUnit, currencyCode: CurrencyCode) =>
        handleUnitChange(unit, currencyCode),
    });
  }, [navigation, asset, selectedUnit, selectedCurrency, handleUnitChange]);

  const handleRetry = useCallback(() => {
    setRedeemError(null);
    setOrderId('');
    setFlowState('amount');
  }, []);

  // Safe to read during render: every path into the error state also sets flowState, so the
  // render that shows the sheet always follows the write.
  const canRetry = !isVoucherSpentRef.current;

  // Only the crypto label: AmountInput's own chip substitutes the currency in fiat mode.
  const ticker = units.getAssetUnitLabel(asset, selectedUnit);

  // Leaving mid-redeem is safe: the claim is driven by the swap order, not by this screen.
  if (flowState === 'processing') {
    return <RippleProcessing title={t('loadingTitleProcessing')} onClose={handleDone} />;
  }

  const isRedeemEnabled = boundsApply && amountIsValid && amount > 0;

  // The disabled button carries the reason, as it does in Send.
  const ctaText =
    amountError ??
    (withdrawParams.isFixedAmount ? t('lnurlWithdrawFixedButton') : t('lnurlWithdrawRedeemButton'));

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar showBackButton={false} onClose={handleClose} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* A fixed voucher has no input, so its message centres in the empty content area; the
            range variant gives that space back to the limits row instead. */}
        <View
          style={[
            styles.messageModule,
            withdrawParams.isFixedAmount ? styles.messageModuleFill : styles.messageModuleCompact,
          ]}
        >
          <AquaAssetIcon asset={Asset.fromId(AssetId.LIGHTNING)} size={48} />

          <AquaText.h4Medium
            text={
              withdrawParams.isFixedAmount
                ? t('lnurlWithdrawFixedTitle', {
                    amount: format.crypto(withdrawParams.maxWithdrawableSats, asset, selectedUnit, {
                      withTicker: true,
                    }),
                  })
                : t('lnurlWithdrawRedeemTitle')
            }
            style={{ ...styles.centered, color: theme.colors.textPrimary }}
          />

          <AquaText.body1
            text={
              withdrawParams.isFixedAmount
                ? t('lnurlWithdrawFixedSubtitle')
                : t('lnurlWithdrawRedeemSubtitle')
            }
            style={{ ...styles.centered, color: theme.colors.textSecondary }}
          />
        </View>

        {!withdrawParams.isFixedAmount && (
          <>
            <View style={styles.topRow}>
              <UnitCurrencyChip
                asset={asset}
                currencyCode={selectedCurrency}
                selectedUnit={selectedUnit}
                showUnit
                onTap={handleUnitCurrencyTap}
              />
            </View>

            <AquaCard.surface elevation={4} borderRadius={8}>
              <AmountInput
                value={displayAmount}
                asset={asset}
                ticker={ticker}
                conversionAmount={conversionAmount}
                balanceOverride={limitLabel}
                error={amountError ?? undefined}
                isSwapable={rate !== null}
                inputMode={inputMode}
                currencyCode={selectedCurrency}
                selection={selection}
                onSelectionChange={handleSelectionChange}
                onClear={handleClear}
                onInputTypeSwap={handleToggleInputMode}
              />
            </AquaCard.surface>
          </>
        )}

        {/* In the scroll area rather than pinned: at 360x780 the message module, the card and the
            numpad come to more than the screen, and pinning the numpad pushed the card's own
            second row (conversion line, limit, crypto/fiat toggle) below the fold. */}
        <View style={styles.controls}>
          {!withdrawParams.isFixedAmount &&
            !isVoucherUnusable &&
            (isLoadingLimits ? (
              <AquaSkeleton.Group>
                <AquaSkeleton.Text width={240} />
              </AquaSkeleton.Group>
            ) : (
              <AquaText.body2Medium
                text={t('lnurlWithdrawRange', {
                  from: format.crypto(limits.minSats, asset, selectedUnit),
                  to: format.crypto(limits.maxSats, asset, selectedUnit),
                  ticker: units.getAssetUnitLabel(asset, selectedUnit),
                })}
                style={{ color: theme.colors.textTertiary }}
              />
            ))}

          {!withdrawParams.isFixedAmount && (
            <AquaNumpad
              onKeyPress={handleNumpadKey}
              decimalAllowed={decimalAllowed}
              decimalSeparator={decimalSeparator}
            />
          )}

          <AquaButton.primary text={ctaText} onPress={handleRedeem} disabled={!isRedeemEnabled} />
        </View>
      </ScrollView>

      <AquaModalSheet
        visible={flowState === 'success'}
        onClose={handleDone}
        title={t('lnurlWithdrawSuccessTitle')}
        message={t('lnurlWithdrawSuccessMessage')}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="normal"
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={handleDone}
        secondaryButtonText={t('commonSwapViewReceipt')}
        onSecondaryButtonPress={handleViewReceipt}
      />

      <AquaModalSheet
        visible={flowState === 'pending'}
        onClose={handleDone}
        title={t('lnurlWithdrawPendingTitle')}
        message={t('lnurlWithdrawPendingMessage')}
        icon={<AquaIcon.pending color={theme.colors.textInverse} size={24} />}
        iconVariant="normal"
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={handleDone}
      />

      <AquaModalSheet
        visible={flowState === 'error'}
        onClose={canRetry ? handleRetry : handleDone}
        title={t('lnurlWithdrawFailedTitle')}
        message={redeemError ? formatError(redeemError) : t('lnurlWithdrawFailedMessage')}
        expandableDetails={redeemError ? formatErrorDetail(redeemError) : undefined}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
        primaryButtonText={canRetry ? t('tryAgain') : t('gotIt')}
        onPrimaryButtonPress={canRetry ? handleRetry : handleDone}
        secondaryButtonText={t('commonContactSupport')}
        onSecondaryButtonPress={handleContactSupport}
      />

      <AquaModalSheet
        visible={isVoucherUnusable}
        onClose={handleClose}
        title={t('lnurlWithdrawFailedTitle')}
        message={t('lnurlWithdrawUnusableVoucher')}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={handleClose}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  messageModule: {
    alignItems: 'center',
    gap: 24,
    paddingVertical: 24,
  },
  messageModuleFill: {
    flex: 1,
    justifyContent: 'center',
  },
  messageModuleCompact: {
    paddingTop: 8,
    paddingBottom: 32,
  },
  centered: {
    textAlign: 'center',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 8,
  },
  controls: {
    gap: 16,
  },
});
