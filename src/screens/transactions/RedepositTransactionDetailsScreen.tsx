/**
 * - Redeposit is GDK's transaction-type classification (`GA_create_redeposit_transaction`,
 *   see `ios/AquaNeo/GdkBridge/include/gdk.h`) for a transaction that moves a user's own
 *   multisig UTXOs back to themselves to extend two-factor-protection expiry — not
 *   Liquid-specific in GDK.
 * - Rendered here as an internal, always-successful transfer (`alwaysSuccess: true`).
 */

import React, { useCallback } from 'react';
import { View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaListItem,
  AquaTransactionSummary,
  TransactionDetailsCard,
  TransactionIdSection,
  TransactionNoteSection,
  useAquaToast,
} from '../../components';
import { useUtils, useTransactionDetails, useTranslation } from '../../services';
import { useAppNavigation } from '../../navigation';
import type { Transaction } from '../../services/transactions/types';
import { TransactionDetailsLayout } from './TransactionDetailsLayout';

interface Props {
  transaction: Transaction;
}

export const RedepositTransactionDetailsScreen: React.FC<Props> = ({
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

  return (
    <TransactionDetailsLayout title={details.title} onBack={handleBack}>
      <AquaTransactionSummary
        asset={details.transaction.asset}
        assetTicker={units.getAssetUnitLabel(details.transaction.asset)}
        amountCrypto={details.transaction.amountFormatted}
        amountFiat={details.transaction.fiatAmount}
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

        <TransactionNoteSection txHash={details.transaction.id} asset={details.transaction.asset} />

        <AquaListItem
          title={t('transactionType')}
          subtitleTrailing={t('transactionTypeRedeposit')}
        />

        <TransactionIdSection
          txId={details.transaction.id}
          onCopyTxId={details.handleCopyTxId}
          asset={details.transaction.asset}
          blindingUrl={details.transaction.blindingUrl}
          onViewInExplorer={details.handleViewInExplorer}
          onViewUnblindedTx={details.handleViewUnblindedTx}
        />
      </TransactionDetailsCard>
    </TransactionDetailsLayout>
  );
};
