import React, { useCallback } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaButton,
  AquaListItem,
  AquaSwapTransactionSummary,
  TransactionCopyableIdRow,
  TransactionDepositAddressRow,
  TransactionDetailsCard,
  TransactionFeesCard,
  TransactionIdSection,
  TransactionNoteSection,
  TransactionMoreDetails,
  TransactionSupportRow,
  SwapFeeBreakdownCard,
  useAquaToast,
} from '../../components';
import {
  useUtils,
  useTransactionDetails,
  usePegOtherLeg,
  pegDepositAddress,
  useTranslation,
} from '../../services';
import { useAppNavigation } from '../../navigation';
import { TransactionType } from '../../services/transactions/types';
import type { Transaction } from '../../services/transactions/types';
import { TransactionDetailsLayout } from './TransactionDetailsLayout';
import { usePegLegSwitch } from './usePegLegSwitch';

interface Props {
  transaction: Transaction;
}

export const SwapTransactionDetailsScreen: React.FC<Props> = ({ transaction }) => {
  const { theme } = useAquaTheme();
  const { units, format } = useUtils();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const { leg, previousLeg, switchTo, slideStyle } = usePegLegSwitch(transaction);
  const details = useTransactionDetails({
    transaction: leg,
    showToast,
  });

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const pegOtherLeg = usePegOtherLeg(details.transaction, previousLeg);
  const { otherLeg } = pegOtherLeg;
  const handleViewOtherLeg = useCallback(() => {
    if (otherLeg) switchTo(details.transaction, otherLeg);
  }, [switchTo, otherLeg, details.transaction]);

  const fromAsset = details.transaction.fromAsset || details.transaction.asset;
  const fromAssetTicker = units.getAssetUnitLabel(fromAsset);
  const toAsset = details.transaction.toAsset || details.transaction.asset;
  const toAssetTicker = units.getAssetUnitLabel(toAsset);

  const isPeg = details.transaction.type === TransactionType.PEG;
  const { orderId } = details.transaction;

  // What reached the provider — unlike 'From', excludes the fees paid on top.
  const breakdown = details.transaction.feeBreakdown;
  const swapAmount =
    isPeg && breakdown
      ? format.crypto(breakdown.sendAmount, fromAsset, details.transaction.displayUnit, {
          withTicker: true,
        })
      : null;

  // Sign is baked in by the source (from-leg '-', to-leg '+')
  const fromAmount = details.transaction.fromAmountFormatted || '—';
  const toAmount = details.transaction.toAmountFormatted || '—';
  const depositAddress = pegDepositAddress(details.transaction, pegOtherLeg);

  return (
    <TransactionDetailsLayout title={details.title} onBack={handleBack}>
      <AquaSwapTransactionSummary
        fromAsset={fromAsset}
        fromAssetTicker={fromAssetTicker}
        fromAmountCrypto={fromAmount}
        toAsset={toAsset}
        toAssetTicker={toAssetTicker}
        toAmountCrypto={toAmount}
        isPending={details.isPending}
      />

      <View style={{ height: theme.spacing.m2 }} />

      <Animated.View style={slideStyle}>
        {otherLeg && (
          <>
            <AquaButton.primary
              text={t('transactionDetailsViewAssetTransaction', { asset: otherLeg.asset.ticker })}
              onPress={handleViewOtherLeg}
            />
            <View style={{ height: theme.spacing.m2 }} />
          </>
        )}

        <TransactionDetailsCard divided>
          <AquaListItem
            title={t('status')}
            subtitleTrailing={details.displayStatusText}
            subtitleTrailingColor={details.statusColor}
          />

          <AquaListItem title={t('dateTime')} subtitleTrailing={details.formattedDate} />

          {details.transaction.provider && (
            <AquaListItem title={t('provider')} subtitleTrailing={details.transaction.provider} />
          )}

          {swapAmount && (
            <AquaListItem
              title={t('swapTransactionDetailsSwapAmount')}
              subtitleTrailing={swapAmount}
            />
          )}

          <TransactionNoteSection
            txHash={details.transaction.id}
            asset={details.transaction.asset}
          />
        </TransactionDetailsCard>

        <View style={{ height: theme.spacing.m1 }} />

        <TransactionMoreDetails>
          <TransactionDetailsCard divided>
            {orderId && (
              <TransactionCopyableIdRow
                title={t('swapId')}
                id={orderId}
                onCopy={() => details.copyToClipboard(orderId, 'order ID')}
              />
            )}

            {depositAddress && (
              <TransactionDepositAddressRow
                address={depositAddress}
                onCopy={address => details.copyToClipboard(address, 'deposit address')}
              />
            )}

            {details.supportUrl && (
              <TransactionSupportRow
                provider={details.transaction.provider}
                onPress={details.handleContactSupport}
              />
            )}

            {/* Hidden until txHash exists; the explorer link would go nowhere */}
            {details.transaction.txHash && (
              <TransactionIdSection
                txId={details.transaction.txHash}
                onCopyTxId={details.handleCopyTxId}
                asset={details.transaction.asset}
                blindingUrl={details.transaction.blindingUrl}
                onViewInExplorer={details.handleViewInExplorer}
                onViewUnblindedTx={details.handleViewUnblindedTx}
              />
            )}
          </TransactionDetailsCard>

          {breakdown ? (
            <SwapFeeBreakdownCard
              breakdown={breakdown}
              displayUnit={details.transaction.displayUnit}
              variant="receipt"
            />
          ) : (
            // No saved order (e.g. a restored wallet): the only fee known is this transaction's own.
            <TransactionFeesCard
              feeFiat={details.transaction.feeAmountFiat}
              feeCrypto={details.transaction.feeFormatted}
              networkFeeAsset={details.transaction.asset}
            />
          )}
        </TransactionMoreDetails>
      </Animated.View>
    </TransactionDetailsLayout>
  );
};
