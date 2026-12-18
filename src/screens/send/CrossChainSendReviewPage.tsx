import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaAddressText,
  useAquaToast,
  AquaTransactionSummary,
  AquaCard,
  AquaListItem,
  AquaIcon,
  AquaText,
  AquaSkeleton,
  AquaDivider,
  AquaInfoSheet,
  FeeRowsCard,
  type FeeRow,
} from '../../components';
import { ConfirmationSlider } from '../../components/send/ConfirmationSlider';
import { RetryErrorCard } from '../../components/send/RetryErrorCard';
import { SendFeeSection } from '../../components/send/SendFeeSection';
import { useServiceFeePercentDisplay } from '../../components/swap/useSwapProviderRows';
import { useAppNavigation, Routes } from '../../navigation';
import {
  Asset,
  AssetId,
  useUtils,
  useTranslation,
  useWallet,
  useCrossChainSend,
  useSendFee,
  DisplayUnit,
  CurrencyCode,
  ServiceType,
  getServiceDisplayName,
  captureFiatRateSnapshot,
  useReceiptFee,
  useExchangeRate,
  buildCrossChainSendFees,
} from '../../services';
import { useLaunchUrl } from '../../hooks';
// imperative storage in the post-broadcast handler; move into the swap service later
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { swapOrderStorage, SwapOrderStatus } from '../../services/swap/SwapOrderStorage';
import { getServiceSupportUrl } from '../../config/urls';
import { logger } from '../../utils/logger';

const LOG_TAG = 'CrossChainSendReviewPage';

const USDT_DISPLAY_STEP = 0.01;

export interface CrossChainSendReviewPageProps {
  deliverAsset: Asset;
  /** Amount in L-USDt smallest unit */
  amount: number;
  recipientAddress: string;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
  serviceType?: ServiceType;
  note?: string;
  onAddNote?: () => void;
  /** Hands off executeFn for the parent to invoke — the parent runs the actual send */
  onStartProcessing: (executeFn: () => Promise<void>) => void;
  /** True while the tx is broadcasting — spins the confirm slider */
  isProcessing?: boolean;
}

// The on-chain L-USDt transaction (GDK, or SideSwap Taxi when the fee is paid in USDt)
// broadcasts to `crossChain.depositAddress` (the swap provider's deposit address) — not
// `recipientAddress`. `recipientAddress` is the external destination on the other chain:
// `useCrossChainSend` sends it to the provider as the order's `settleAddress` (where the
// swapped funds get delivered), and this screen uses it for display/copy and as the
// address shown in history.
export const CrossChainSendReviewPage: React.FC<CrossChainSendReviewPageProps> = ({
  deliverAsset,
  amount,
  recipientAddress,
  inputUnit,
  inputCurrency,
  serviceType: serviceTypeProp,
  note,
  onAddNote,
  onStartProcessing,
  isProcessing = false,
}) => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const { format, units } = useUtils();
  const { t } = useTranslation();
  const { sendTransaction, sendTaxiTransaction } = useWallet();
  const receiptFee = useReceiptFee(inputUnit, inputCurrency);
  const { rate: usdRate, satoshiToFiat: satoshiToUsd } = useExchangeRate(CurrencyCode.USD);

  const lusdtAsset = Asset.fromId(AssetId.USDT_LIQUID);

  const crossChain = useCrossChainSend({
    deliverAsset,
    amount,
    recipientAddress,
    serviceType: serviceTypeProp,
  });
  const isLoading = crossChain.state === 'resolving' || crossChain.state === 'creatingOrder';
  const isReady = crossChain.state === 'ready';

  // Priced against the provider's deposit address, so only once the order exists. Never a sweep:
  // the deposit is a fixed output, and a Taxi sweep would take its fee out of it and underpay the
  // provider.
  const fee = useSendFee({
    asset: lusdtAsset,
    address: crossChain.depositAddress,
    amount: crossChain.depositAmount,
    sendAll: false,
    enabled: isReady,
  });

  const cryptoAmount = useMemo(() => {
    return format.crypto(
      -amount,
      lusdtAsset,
      inputUnit,
      { compactStablecoin: true, revealFullPrecision: true },
      inputCurrency,
    );
  }, [amount, lusdtAsset, format, inputUnit, inputCurrency]);

  const providerName = crossChain.serviceType ? getServiceDisplayName(crossChain.serviceType) : '—';
  const serviceFeePercentDisplay = useServiceFeePercentDisplay(crossChain.feePercent);
  const [isFeeInfoVisible, setFeeInfoVisible] = useState(false);

  // What the provider keeps (deposit − settle) plus the network fee of the picked option, in
  // L-USDt. An L-BTC fee is priced in USD and taken 1:1 as USDt. `total` is null while still
  // loading, including the USD rate for an L-BTC fee.
  const getTotalFees = (): {
    total: string | null;
    rows: FeeRow[];
    info: { title: string; message: string } | null;
  } => {
    if (crossChain.state === 'error') return { total: '—', rows: [], info: null };
    if (!isReady) return { total: null, rows: [], info: null };
    if (crossChain.receiveAmount <= 0) return { total: '—', rows: [], info: null };

    const selectedFee = fee.status === 'ready' ? fee.selectedFee : null;
    let sendNetworkFee: number | null = null;
    if (selectedFee?.build === 'taxi') {
      sendNetworkFee = selectedFee.feeAmount;
    } else if (selectedFee && usdRate !== null) {
      sendNetworkFee = units.convertToSmallestUnit(satoshiToUsd(selectedFee.feeAmount), lusdtAsset);
    }

    const formatUsdt = (value: number) =>
      format.crypto(
        value,
        lusdtAsset,
        undefined,
        { withTicker: true, compactStablecoin: true, revealSubCent: true },
        inputCurrency,
      );
    const breakdown = buildCrossChainSendFees({
      serviceFee: crossChain.serviceFee,
      networkFee: crossChain.networkFee,
      sendNetworkFee: sendNetworkFee ?? 0,
      displayStep: units.convertToSmallestUnit(USDT_DISPLAY_STEP, lusdtAsset),
    });
    const network = deliverAsset.getNetworkDisplayName();
    const providerReportsNetworkFee = crossChain.serviceType === ServiceType.CHANGELLY;
    const networkFeeShown = breakdown.rows.some(row => row.kind === 'destinationNetwork');
    const titles = {
      provider: t('crossChainSendProviderFee', { provider: providerName }),
      destinationNetwork: t('crossChainSendNetworkFee', { network }),
      sendNetwork: t('liquidNetworkFee'),
    };
    const explainedRow = !providerReportsNetworkFee
      ? 'provider'
      : networkFeeShown
      ? 'destinationNetwork'
      : null;

    const amountRows = breakdown.rows.map(
      (row): FeeRow => ({
        key: row.kind,
        title: titles[row.kind],
        amount: formatUsdt(row.amount),
        emphasized: true,
        onInfoPress: row.kind === explainedRow ? () => setFeeInfoVisible(true) : undefined,
      }),
    );
    const rateRows: FeeRow[] =
      providerReportsNetworkFee && crossChain.feePercent > 0
        ? [
            {
              key: 'rate',
              title: t('crossChainSendProviderFeeRate', { provider: providerName }),
              amount: serviceFeePercentDisplay,
              emphasized: true,
            },
          ]
        : [];

    const feePending =
      fee.status !== 'ready' ||
      fee.taxiWait?.kind === 'syncing' ||
      (selectedFee !== null && sendNetworkFee === null);
    return {
      total: sendNetworkFee !== null ? formatUsdt(breakdown.total) : feePending ? null : '—',
      rows: [...rateRows, ...amountRows],
      info: explainedRow
        ? {
            title: titles[explainedRow],
            message:
              explainedRow === 'destinationNetwork'
                ? t('crossChainSendNetworkFeeInfo', { network })
                : t('crossChainSendProviderFeeInfo', { provider: providerName, network }),
          }
        : null,
    };
  };
  const totalFees = getTotalFees();

  const handleCopyAddress = useCallback(() => {
    Clipboard.setString(recipientAddress);
    showToast(t('addressCopied'));
  }, [recipientAddress, showToast, t]);

  const handleCopyOrderId = useCallback(() => {
    if (crossChain.orderId) {
      Clipboard.setString(crossChain.orderId);
      showToast(t('copiedToClipboard'));
    }
  }, [crossChain.orderId, showToast, t]);

  const providerLinkUrl = crossChain.serviceType
    ? getServiceSupportUrl(crossChain.serviceType, crossChain.orderId)
    : null;
  const handleOpenProviderLink = useLaunchUrl(providerLinkUrl);

  const handleConfirm = useCallback(async () => {
    const selectedFee = fee.selectedFee;

    const executeFn = async () => {
      // Freeze one live-cache snapshot at press time, before the async send can outrun it.
      const fiatRateSnapshot = captureFiatRateSnapshot(inputCurrency);
      // Unreachable via UI: disabled tiles can't be selected and the slider requires an enabled option.
      if (!selectedFee?.isEnabled) {
        throw new Error('No payable fee option selected');
      }
      logger.log(LOG_TAG, `Confirming cross-chain send with ${selectedFee.choice.kind} fee`);

      const params = {
        address: crossChain.depositAddress,
        amount: crossChain.depositAmount,
        assetId: AssetId.USDT_LIQUID,
        sendAll: false,
        memo: note,
        fiatRateSnapshot,
        destinationAddress: recipientAddress,
      };
      let txId: string;
      let feeAmount: number;
      let sentAmount: number;
      if (selectedFee.build === 'taxi') {
        logger.log(LOG_TAG, 'Sending via SideSwap Taxi (USDt fee)', { amount: params.amount });
        const taxi = await sendTaxiTransaction({ ...params, approvedFee: selectedFee.feeAmount });
        txId = taxi.txId;
        feeAmount = taxi.assetFee;
        sentAmount = taxi.sentAmount;
      } else {
        logger.log(LOG_TAG, 'Sending transaction', {
          amount: params.amount,
          feeRate: selectedFee.feeRate,
        });
        const sent = await sendTransaction({ ...params, feeRate: selectedFee.feeRate });
        txId = sent.txId;
        // GDK's actual fee and amount win over the request, so the receipt matches the ghost row.
        feeAmount = sent.feeAmount ?? selectedFee.feeAmount;
        sentAmount = sent.sentAmount ?? params.amount;
      }

      logger.log(LOG_TAG, 'L-USDt transaction broadcast', { txId });

      // Link txHash→order immediately so receipt enrichment doesn't wait for
      // provider polling (~30–60s) to populate onchainTxHash.
      if (crossChain.orderId) {
        try {
          const order = await swapOrderStorage.getByOrderId(crossChain.orderId);
          if (order) {
            await swapOrderStorage.updateStatus(order.orderId, order.status as SwapOrderStatus, {
              onchainTxHash: txId,
            });
          }
        } catch (e) {
          logger.warn(LOG_TAG, 'Failed to link onchainTxHash to SwapOrder', e);
        }
      }

      const feeInAsset = selectedFee.build === 'taxi';
      const receipt = receiptFee(feeAmount, lusdtAsset, feeInAsset, fiatRateSnapshot, {
        approx: false,
      });
      navigation.navigate(Routes.ASSET_SUCCESS, {
        transactionId: txId,
        assetId: deliverAsset.id,
        amount,
        sentAmount,
        inputUnit,
        inputCurrency,
        recipientAddress,
        feeAmount,
        feeInAsset,
        ...receipt,
        fiatRateSnapshot,
      });
    };

    onStartProcessing(executeFn);
  }, [
    fee.selectedFee,
    crossChain.depositAddress,
    crossChain.depositAmount,
    crossChain.orderId,
    note,
    deliverAsset,
    amount,
    recipientAddress,
    lusdtAsset,
    navigation,
    sendTransaction,
    sendTaxiTransaction,
    inputUnit,
    inputCurrency,
    receiptFee,
    onStartProcessing,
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
            asset={deliverAsset}
            assetTicker={units.getAssetUnitLabel(lusdtAsset, inputUnit)}
            amountCrypto={cryptoAmount}
          />

          <View style={{ height: 16 }} />

          <AquaCard.surface borderRadius={8} elevation={1}>
            <AquaListItem
              title={t('recipient')}
              onTap={handleCopyAddress}
              contentWidget={
                <AquaAddressText address={recipientAddress} color={theme.colors.textSecondary} />
              }
              iconTrailing={AquaIcon.copy({
                size: 18,
                color: theme.colors.textSecondary,
              })}
            />

            <AquaDivider color={theme.colors.surfaceSecondary} />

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

          <View style={{ height: 16 }} />

          <FeeRowsCard totalPrimary={totalFees.total} rows={totalFees.rows} elevation={1} />

          <View style={{ height: 18 }} />

          <View style={styles.sectionHeader}>
            <AquaText.body1SemiBold
              text={t('serviceSwapDetails', { serviceName: deliverAsset.getNetworkDisplayName() })}
            />
            {AquaIcon.infoCircle({
              size: 20,
              color: theme.colors.textPrimary,
            })}
          </View>

          <View style={{ height: 16 }} />

          <AquaCard.surface borderRadius={8} elevation={1}>
            <AquaListItem
              title={t('provider')}
              onTap={handleOpenProviderLink}
              subtitleTrailing={providerName}
              subtitleTrailingColor={theme.colors.accentBrand}
              iconTrailing={AquaIcon.externalLink({
                size: 18,
                color: theme.colors.textSecondary,
              })}
            />

            <AquaDivider color={theme.colors.surfaceSecondary} />

            <AquaListItem
              title={t('swapId')}
              onTap={handleCopyOrderId}
              contentWidget={
                isLoading ? (
                  <AquaSkeleton.Text width={140} />
                ) : (
                  <AquaText.body2
                    text={crossChain.orderId || '—'}
                    style={{ color: theme.colors.textSecondary }}
                  />
                )
              }
              iconTrailing={
                crossChain.orderId
                  ? AquaIcon.copy({
                      size: 18,
                      color: theme.colors.textSecondary,
                    })
                  : undefined
              }
            />
          </AquaCard.surface>

          {isReady && (
            <SendFeeSection
              fee={fee}
              onRetry={fee.retry}
              inputUnit={inputUnit}
              inputCurrency={inputCurrency}
            />
          )}

          {crossChain.state === 'error' && (
            <RetryErrorCard
              title={t('orderCreationFailed')}
              message={crossChain.errorMessage}
              onRetry={crossChain.retry}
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
            enabled={isReady && fee.canSend}
            sliderState={isProcessing ? 'inProgress' : 'initial'}
          />
        </View>
      </View>

      <AquaInfoSheet
        visible={isFeeInfoVisible}
        onClose={() => setFeeInfoVisible(false)}
        leading={{ kind: 'icon' }}
        title={totalFees.info?.title ?? ''}
        intro={totalFees.info?.message ?? ''}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={() => setFeeInfoVisible(false)}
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
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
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
