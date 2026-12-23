import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaAddressText,
  AquaIcon,
  AquaListItem,
  AquaTransactionSummary,
  AquaSurface,
  AquaButton,
  AquaText,
  AquaLink,
  FeeRowsCard,
  TransactionCopyableIdRow,
  TransactionCopyIcon,
  TransactionDepositAddressRow,
  TransactionDetailsCard,
  TransactionFeesCard,
  TransactionIdSection,
  TransactionNoteSection,
  TransactionMoreDetails,
  TransactionProviderRow,
  TransactionSupportRow,
  useAquaToast,
} from '../../components';
import {
  useUtils,
  useTransactionDetails,
  useTandoReceipt,
  useProofOfPayment,
  useTranslation,
} from '../../services';
import { useLaunchUrl } from '../../hooks';
import { AQUA_ASSET_FEE_TX_INFO_URL } from '../../config/urls';
import { useAppNavigation, Routes } from '../../navigation';
import { logger } from '../../utils/logger';
import { TransactionType, type Transaction } from '../../services/transactions/types';
import { TransactionDetailsLayout } from './TransactionDetailsLayout';
import { useCrossChainSendReceiptFees } from './useCrossChainSendReceiptFees';

const LOG_TAG = 'SendTransactionDetails';

interface Props {
  transaction: Transaction;
  /** True only when reached via SendSuccessContent's "View Receipt" — see RootStackParamList. */
  isReceipt?: boolean;
}

export const SendTransactionDetailsScreen: React.FC<Props> = ({
  transaction: transactionProp,
  isReceipt,
}) => {
  const { theme } = useAquaTheme();
  const { units } = useUtils();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const details = useTransactionDetails({
    transaction: transactionProp,
    isReceipt,
    showToast,
  });

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const handleRBF = useCallback(() => {
    logger.log(LOG_TAG, `RBF requested for tx: ${transactionProp.id}`);
    navigation.navigate(Routes.RBF_FEE_INPUT, {
      transactionId: transactionProp.id,
    });
  }, [navigation, transactionProp.id]);

  const handleLearnMoreAssetFee = useLaunchUrl(AQUA_ASSET_FEE_TX_INFO_URL);

  // Sign is baked into amountFormatted/fiatAmount by useTransactions (SEND signed, FEE not)
  const amountCrypto = details.transaction.amountFormatted;
  const amountFiat = details.transaction.fiatAmount;

  const destinationAddress =
    details.transaction.receiveAddress || t('sendTransactionDetailsUnknownAddress');
  const recipientGetsFormatted = details.transaction.recipientGetsFormatted;
  const recipientGetsTicker = details.transaction.recipientGetsTicker;
  const recipientGetsDisplay =
    recipientGetsFormatted && recipientGetsTicker
      ? `${recipientGetsFormatted} ${recipientGetsTicker}`
      : recipientGetsFormatted;
  const canRBF =
    details.transaction.canRbf && details.transaction.isPending && !details.transaction.isFailed;
  const isLightning = details.isLightning;
  const { orderId, depositAddress } = details.transaction;
  // A plain on-chain send's only fee is the network's. Lightning and cross-chain sends also pay
  // a provider, which this total does not break down, so they get no single network row.
  const networkFeeAsset =
    isLightning || details.transaction.provider ? undefined : details.transaction.asset;

  // Fee mode: this L-BTC entry is the network fee for sending or receiving a non-L-BTC asset
  // (e.g. USDt). Hides "Recipient gets" + "Total fees" and shows an explanatory info card instead.
  const isFee = details.transaction.type === TransactionType.FEE;
  const feeForAsset = details.transaction.feeForAsset;
  const feeTooltipKey =
    details.transaction.feePurpose === 'receive'
      ? 'assetFeeReceiveTxTooltipText'
      : 'assetFeeTxTooltipText';

  const { receiptUrl: tandoReceiptUrl, openReceipt: openTandoReceipt } = useTandoReceipt({
    lnurlSource: details.transaction.lnurlSource,
    receiptUrl: details.transaction.receiptUrl,
  });

  const { proofUrl, openProof } = useProofOfPayment(isLightning ? orderId : undefined);
  const crossChainFees = useCrossChainSendReceiptFees(details.transaction, !!isReceipt);

  return (
    <TransactionDetailsLayout
      title={details.title}
      onBack={handleBack}
      footer={canRBF && <AquaButton.primary text={t('increaseFee')} onPress={handleRBF} />}
    >
      <AquaTransactionSummary
        asset={details.iconAsset}
        iconVariant={details.iconVariant}
        // Only the receipt carries the unit the user sent in; everything else resolves global.
        assetTicker={units.getAssetUnitLabel(
          details.transaction.asset.isLightning()
            ? details.transaction.asset.getRedirectAsset()
            : details.transaction.asset,
          details.transaction.displayUnit,
        )}
        amountCrypto={amountCrypto}
        amountFiat={amountFiat}
        isPending={details.isPending}
      />

      <View style={{ height: theme.spacing.m2 }} />

      {/* Main Details Card */}
      <TransactionDetailsCard divided>
        <AquaListItem
          title={t('status')}
          subtitleTrailing={details.displayStatusText}
          subtitleTrailingColor={details.statusColor}
        />

        <AquaListItem title={t('dateTime')} subtitleTrailing={details.formattedDate} />

        {details.valueAtTimeFiat && (
          <AquaListItem
            title={t('transactionDetailsValueAtTime')}
            subtitleTrailing={details.valueAtTimeFiat}
          />
        )}

        {/* Recipient Gets — hidden in fee mode (it would show a bogus 0 for L-BTC fees) */}
        {recipientGetsFormatted && !details.transaction.isFailed && !isFee && (
          <AquaListItem
            title={t('recipientGets')}
            subtitleTrailing={recipientGetsDisplay}
            iconTrailing={<TransactionCopyIcon />}
            onTap={() =>
              details.copyToClipboard(
                String(
                  units.convertFromSmallestUnit(
                    details.transaction.recipientGetsAmount!,
                    details.transaction.asset,
                    details.transaction.recipientGetsDisplayUnit,
                  ),
                ),
                'recipient gets amount',
              )
            }
          />
        )}

        {details.transaction.provider && (
          <TransactionProviderRow
            provider={details.transaction.provider}
            onViewOrder={details.hasProviderOrderUrl ? details.handleViewProviderOrder : undefined}
          />
        )}

        {isLightning && details.transaction.isFailed && (
          <AquaListItem
            title={t('failedLightningTransactionNotice')}
            titleColor={theme.colors.textSecondary}
          />
        )}

        <TransactionNoteSection txHash={details.transaction.id} asset={details.transaction.asset} />
      </TransactionDetailsCard>

      {isFee && feeForAsset && (
        <>
          <View style={{ height: theme.spacing.m1 }} />
          <AquaSurface elevated={true} borderRadius={8}>
            <View style={styles.assetFeeNotice}>
              {AquaIcon.infoCircle({ size: 20, color: theme.colors.textSecondary })}
              <View style={{ flex: 1 }}>
                <AquaText.body1SemiBold
                  text={t('assetTxFeeLabel', { asset: feeForAsset.ticker })}
                  style={{ color: theme.colors.textPrimary }}
                />
                <View style={{ height: theme.spacing.xs }} />
                <AquaText.body2 style={{ color: theme.colors.textSecondary }}>
                  {t(feeTooltipKey, { asset: feeForAsset.ticker })}{' '}
                  <AquaLink inline text={t('learnMore')} onPress={handleLearnMoreAssetFee} />
                </AquaText.body2>
              </View>
            </View>
          </AquaSurface>
        </>
      )}

      <View style={{ height: theme.spacing.m1 }} />

      <TransactionMoreDetails>
        <TransactionDetailsCard divided>
          <AquaListItem
            title={isLightning ? t('recipient') : t('destinationAddress')}
            contentWidget={
              <AquaAddressText
                address={destinationAddress}
                color={theme.colors.textSecondary}
                truncate={isLightning}
                truncateLength={64}
                shouldWrap={!isLightning}
              />
            }
            iconTrailing={<TransactionCopyIcon />}
            onTap={() => details.copyToClipboard(destinationAddress, 'address')}
          />

          {orderId && (
            <TransactionCopyableIdRow
              title={t('swapId')}
              id={orderId}
              onCopy={() => details.copyToClipboard(orderId, 'swap ID')}
            />
          )}

          {depositAddress && (
            <TransactionDepositAddressRow
              address={depositAddress}
              title={isLightning ? t('sendTransactionDetailsLockupAddress') : undefined}
              onCopy={address => details.copyToClipboard(address, 'deposit address')}
            />
          )}

          {/* Once the payment settles, its proof replaces the support link. */}
          {isLightning && orderId && !proofUrl && (
            <TransactionSupportRow
              provider={details.transaction.provider}
              onPress={details.handleContactSupport}
            />
          )}

          {isLightning && proofUrl && (
            <AquaListItem
              title={t('proofOfPayment')}
              titleColor={theme.colors.accentBrand}
              iconTrailing={AquaIcon.externalLink({ size: 18, color: theme.colors.accentBrand })}
              onTap={openProof}
            />
          )}

          {isLightning && tandoReceiptUrl && (
            <AquaListItem
              title={t('sendTransactionDetailsViewMpesaReceipt')}
              titleColor={theme.colors.accentBrand}
              iconTrailing={AquaIcon.externalLink({ size: 18, color: theme.colors.accentBrand })}
              onTap={openTandoReceipt}
            />
          )}

          <TransactionIdSection
            txId={details.transaction.id}
            onCopyTxId={details.handleCopyTxId}
            asset={details.transaction.asset}
            blindingUrl={details.transaction.blindingUrl}
            onViewInExplorer={details.handleViewInExplorer}
            onViewUnblindedTx={details.handleViewUnblindedTx}
          />
        </TransactionDetailsCard>

        {/* Total Fees — hidden in fee mode (the header amount already IS the fee) */}
        {!isFee &&
          (crossChainFees ? (
            <FeeRowsCard
              variant="receipt"
              totalPrimary={crossChainFees.total}
              rows={crossChainFees.rows}
            />
          ) : (
            <TransactionFeesCard
              feeFiat={details.transaction.feeAmountFiat}
              feeCrypto={details.transaction.feeFormatted}
              networkFeeAsset={networkFeeAsset}
              isTaxiFee={details.transaction.isTaxiFee}
            />
          ))}
      </TransactionMoreDetails>
    </TransactionDetailsLayout>
  );
};

const styles = StyleSheet.create({
  assetFeeNotice: { flexDirection: 'row', gap: 12 },
});
