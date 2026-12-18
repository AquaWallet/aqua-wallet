import React, { useCallback } from 'react';
import { View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaAddressText,
  AquaListItem,
  AquaTransactionSummary,
  TransactionCopyableIdRow,
  TransactionCopyIcon,
  TransactionDetailsCard,
  TransactionIdSection,
  TransactionMoreDetails,
  TransactionNoteSection,
  TransactionProviderRow,
  TransactionSupportRow,
  useAquaToast,
} from '../../components';
import { useUtils, useTransactionDetails, useTranslation } from '../../services';
import { useAppNavigation } from '../../navigation';
import type { Transaction } from '../../services/transactions/types';
import { TransactionDetailsLayout } from './TransactionDetailsLayout';

interface Props {
  transaction: Transaction;
}

export const ReceiveTransactionDetailsScreen: React.FC<Props> = ({
  transaction: transactionProp,
}) => {
  const { theme } = useAquaTheme();
  const { units } = useUtils();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const details = useTransactionDetails({
    transaction: transactionProp,
    alwaysSuccess: true,
    showToast,
  });

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const { transaction } = details;
  const { orderId } = transaction;
  const isLightning = details.isLightning;

  const isProviderReceive = !!transaction.provider || !!orderId;
  // For a Lightning receive the order's deposit address is the invoice that was paid.
  const invoice = isLightning ? transaction.depositAddress : undefined;

  const transactionIdSection = (
    <TransactionIdSection
      txId={transaction.id}
      onCopyTxId={details.handleCopyTxId}
      asset={transaction.asset}
      blindingUrl={transaction.blindingUrl}
      onViewInExplorer={details.handleViewInExplorer}
      onViewUnblindedTx={details.handleViewUnblindedTx}
    />
  );

  return (
    <TransactionDetailsLayout title={details.title} onBack={handleBack}>
      <AquaTransactionSummary
        asset={details.iconAsset}
        iconVariant={details.iconVariant}
        assetTicker={units.getAssetUnitLabel(transaction.asset)}
        amountCrypto={transaction.amountFormatted}
        amountFiat={transaction.fiatAmount || undefined}
        isPending={details.isPending}
      />

      <View style={{ height: theme.spacing.m2 }} />

      <TransactionDetailsCard divided>
        <AquaListItem
          title={t('status')}
          subtitleTrailing={details.displayStatusText}
          subtitleTrailingColor={details.statusColor}
        />

        <AquaListItem title={t('dateTime')} subtitleTrailing={details.formattedDate} />

        {transaction.provider && (
          <TransactionProviderRow
            provider={transaction.provider}
            onViewOrder={details.hasProviderOrderUrl ? details.handleViewProviderOrder : undefined}
          />
        )}

        <TransactionNoteSection txHash={transaction.id} asset={transaction.asset} />

        {!isProviderReceive && transactionIdSection}
      </TransactionDetailsCard>

      {isProviderReceive && (
        <>
          <View style={{ height: theme.spacing.m1 }} />
          <TransactionMoreDetails>
            <TransactionDetailsCard divided>
              {invoice && (
                <AquaListItem
                  title={t('recipient')}
                  contentWidget={<AquaAddressText address={invoice} truncate truncateLength={64} />}
                  iconTrailing={<TransactionCopyIcon />}
                  onTap={() => details.copyToClipboard(invoice, 'invoice')}
                />
              )}

              {orderId && (
                <TransactionCopyableIdRow
                  title={t('swapId')}
                  id={orderId}
                  onCopy={() => details.copyToClipboard(orderId, 'swap ID')}
                />
              )}

              {isLightning && orderId && (
                <TransactionSupportRow
                  provider={transaction.provider}
                  onPress={details.handleContactSupport}
                />
              )}

              {transactionIdSection}
            </TransactionDetailsCard>
          </TransactionMoreDetails>
        </>
      )}
    </TransactionDetailsLayout>
  );
};
