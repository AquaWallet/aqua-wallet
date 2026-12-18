/**
 * Payment received, claim complete and failure all come from the swap order's DB row, which
 * LightningSwapProvider keeps current from its own socket and polling, so this screen holds no socket.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import {
  Asset,
  AssetId,
  useSwap,
  useTranslation,
  useSwapOrder,
  useErrorMessage,
  SwapOrderStatus,
  SwapFlowState,
  lnReceiveAmount,
  LnSwapKind,
  type LnReverseLockup,
} from '../../services';
import { LightningInvoiceQR } from '../../components/receive/LightningInvoiceQR';
import { LnReceiveModeSwitcher } from '../../components/receive/LnReceiveModeSwitcher';
import { AquaText } from '../../components/Text/AquaText';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaIcon } from '../../components/Icon';
import { EmptyListState } from '../../components/EmptyListState/EmptyListState';
import { spacing } from '../../theme/spacing';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ReceiveLightningContent';

const GENERATING_INVOICE_TOP_INSET = 148;

type FlowState = 'generatingInvoice' | 'showQR' | 'claiming' | 'error';

/** What the error screen says; a state that is not a fault brings its own heading. */
interface FailureCopy {
  title?: string;
  message: string;
}

export interface ReceiveLightningContentProps {
  amount: number;
  autoCopy?: boolean;
  onSuccess?: (amount: number, txHash?: string) => void;
  onCancel?: () => void;
  onSwitchToAddress?: () => void;
}

export const ReceiveLightningContent: React.FC<ReceiveLightningContentProps> = ({
  amount,
  autoCopy,
  onSuccess,
  onCancel,
  onSwitchToAddress,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { getQuote, createOrder, executeSwap, getLightningAvailability } = useSwap();

  const [flowState, setFlowState] = useState<FlowState>('generatingInvoice');
  const [invoice, setInvoice] = useState<string>('');
  const [receiveAmount, setReceiveAmount] = useState(0);
  const [orderId, setOrderId] = useState<string>('');
  const [failure, setFailure] = useState<FailureCopy | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const hasFinishedRef = useRef(false);

  // Reactive subscription to the swap order's DB row — updates whenever
  // LightningSwapProvider persists a status/claim_tx_hash change for this order.
  const { order } = useSwapOrder(orderId || undefined);

  /**
   * Generate invoice on mount and on retry
   *
   * For reverse swaps, the flow is:
   * 1. getQuote - get quote from Boltz
   * 2. createOrder - create local order
   * 3. executeSwap - actually create the Lightning swap and get the invoice
   */
  useEffect(() => {
    const generateInvoice = async () => {
      logger.log(LOG_TAG, 'Generating invoice for amount', { amount, retryCount });
      setFlowState('generatingInvoice');
      setFailure(null);

      try {
        // Asked first, so an absent host reads as "unavailable" rather than as
        // a transport failure out of the quote.
        const availability = await getLightningAvailability(LnSwapKind.REVERSE);
        if (availability !== 'allowed') {
          logger.warn(LOG_TAG, `Lightning receive unavailable: ${availability}`);
          setFailure(
            availability === 'unknown'
              ? { title: t('connectionStatusOffline'), message: t('errorNoInternetConnection') }
              : {
                  title: t('receiveLightningUnavailableTitle'),
                  message: t('receiveLightningUnavailable'),
                },
          );
          setFlowState('error');
          return;
        }

        const quote = await getQuote({
          sendAsset: Asset.fromId(AssetId.LIGHTNING),
          receiveAsset: Asset.fromId(AssetId.LBTC),
          sendAmount: amount,
        });

        logger.log(LOG_TAG, 'Quote received', {
          sendAmount: quote.sendAmount,
          receiveAmount: quote.receiveAmount,
          serviceFee: quote.serviceFee,
        });

        const order = await createOrder(quote);

        logger.log(LOG_TAG, 'Order created', {
          orderId: order.id,
        });

        // Creates the reverse swap at the provider; the invoice comes back as depositAddress.
        const executedOrder = await executeSwap(order.id);
        if (executedOrder.status === SwapFlowState.FAILED) {
          // Prefer the typed error so formatError can localize it; fall back to the raw string.
          throw (
            executedOrder.error ??
            new Error(executedOrder.errorMessage || t('receiveFailedToGenerateInvoice'))
          );
        }

        logger.log(LOG_TAG, 'Swap executed', {
          orderId: executedOrder.id,
          serviceOrderId: executedOrder.serviceOrderId,
        });

        const invoiceFromOrder = executedOrder.depositAddress;
        const lockup = executedOrder.providerData as LnReverseLockup | undefined;
        if (!invoiceFromOrder || !lockup) {
          throw new Error(t('receiveNoInvoiceFromProvider'));
        }

        setInvoice(invoiceFromOrder);
        setReceiveAmount(lnReceiveAmount(lockup.lockupAmount));
        setOrderId(executedOrder.serviceOrderId || executedOrder.id);
        setFlowState('showQR');
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to create reverse swap', error);
        setFailure({ message: formatError(error) });
        setFlowState('error');
      }
    };

    generateInvoice();
  }, [
    amount,
    retryCount,
    getQuote,
    createOrder,
    executeSwap,
    getLightningAvailability,
    formatError,
    t,
  ]);

  // A reverse swap's row leaves WAITING only once the provider has seen the lockup, and the
  // provider writes COMPLETED right after broadcasting the claim.
  useEffect(() => {
    // A row from before a retry, or one still loading, says nothing about this attempt.
    if (!orderId || !order || order.orderId !== orderId) return;

    switch (order.status) {
      // The invoice is still payable, so the QR stays up even after the row moved on and back.
      case SwapOrderStatus.WAITING:
        if (invoice) {
          setFlowState('showQR');
        }
        break;
      case SwapOrderStatus.PROCESSING:
      case SwapOrderStatus.EXCHANGING:
        logger.log(LOG_TAG, 'Payment received, L-BTC claim in progress');
        setFlowState('claiming');
        break;
      case SwapOrderStatus.COMPLETED:
        logger.log(LOG_TAG, 'L-BTC claim confirmed', { claimTxHash: order.claimTxHash });
        // The row can emit COMPLETED again (e.g. a later write), which must not navigate twice.
        if (!hasFinishedRef.current) {
          hasFinishedRef.current = true;
          onSuccess?.(receiveAmount, order.claimTxHash);
        }
        break;
      // Letting an invoice lapse is an ordinary outcome, not a fault, so it
      // gets its own copy rather than the generic failure screen.
      case SwapOrderStatus.EXPIRED:
        logger.log(LOG_TAG, 'Invoice expired without payment');
        setFailure({ title: t('invoiceExpired'), message: t('receiveLightningInvoiceExpired') });
        setFlowState('error');
        break;
      case SwapOrderStatus.FAILED:
      case SwapOrderStatus.REFUNDED:
      case SwapOrderStatus.INVALID:
        logger.error(LOG_TAG, 'Swap ended without a claim', {
          status: order.status,
          error: order.errorMessage,
        });
        // The row's error_message carries provider text and internal English
        // literals, so it stays in the log and the user gets translated copy.
        setFailure({ message: t('receiveUnexpectedError') });
        setFlowState('error');
        break;
      default:
        break;
    }
  }, [order, orderId, invoice, receiveAmount, onSuccess, t]);

  const handleRetry = useCallback(() => {
    setInvoice('');
    setOrderId('');
    setFailure(null);
    setRetryCount(prev => prev + 1);
  }, []);

  const renderContent = () => {
    switch (flowState) {
      case 'generatingInvoice':
        return (
          <EmptyListState
            paddingTop={GENERATING_INVOICE_TOP_INSET}
            ringedIcon={false}
            icon={<AquaIcon.lightningLarge size={80} color={theme.colors.accentBrand} />}
            title={t('receiveGeneratingInvoice')}
            subtitle={t('receiveGeneratingInvoiceSubtitle')}
            paragraphSubtitle
          />
        );

      case 'showQR':
        return (
          <LightningInvoiceQR
            invoice={invoice}
            autoCopy={autoCopy}
            amount={amount}
            receiveAmount={receiveAmount}
            onCancel={onCancel}
            footerContent={<LnReceiveModeSwitcher mode="invoice" onPress={onSwitchToAddress} />}
          />
        );

      case 'claiming':
        return (
          <View style={styles.centerContainer}>
            <AquaIcon.lightning size={48} color={theme.colors.accentBrand} />
            <View style={{ height: 16 }} />
            <AquaText.body1SemiBold
              text={t('receivePaymentReceived')}
              style={{ color: theme.colors.textPrimary }}
            />
            <View style={{ height: 8 }} />
            <AquaText.body2
              text={t('receiveClaimingLbtc')}
              style={{ color: theme.colors.textSecondary }}
            />
          </View>
        );

      case 'error':
        return (
          <View style={styles.errorWrapper}>
            <EmptyListState
              paddingTop={spacing.xl1}
              icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
              iconVariant="warning"
              title={failure?.title ?? t('somethingWentWrongTitle')}
              subtitle={failure?.message ?? t('receiveUnexpectedError')}
            />
            <View style={styles.errorFooter}>
              <AquaButton.primary text={t('tryAgain')} onPress={handleRetry} />
              {onCancel && <AquaButton.secondary text={t('cancel')} onPress={onCancel} />}
            </View>
          </View>
        );

      default:
        return null;
    }
  };

  return (
    <View style={[styles.container, flowState !== 'error' && styles.bottomInset]}>
      {renderContent()}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  bottomInset: {
    paddingBottom: spacing.m1,
  },
  errorWrapper: {
    flex: 1,
    justifyContent: 'space-between',
  },
  errorFooter: {
    paddingBottom: 11,
    gap: spacing.m1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
});
