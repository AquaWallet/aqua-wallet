import React, { useCallback } from 'react';
import { AquaButton } from '../../components/Button/AquaButton';
import { useAppNavigation, Routes } from '../../navigation';
import type { ReceiveSuccessParams } from '../../navigation/types';
import { useUtils, useTranslation, useTransactions, Asset } from '../../services';
import { TxSuccessLayout, TX_SUCCESS_DARK_BLUE } from '../shared/TxSuccessLayout';

interface ReceiveSuccessContentProps {
  params: ReceiveSuccessParams;
  onDone: () => void;
}

export const ReceiveSuccessContent: React.FC<ReceiveSuccessContentProps> = ({ params, onDone }) => {
  const { format } = useUtils();
  const { t } = useTranslation();
  const { transactionId, assetId, amount, inputUnit, inputCurrency } = params;
  const asset = Asset.fromId(assetId);

  // Match the unit + currency the receive flow used, not the global display unit.
  const formattedAmount = format.crypto(
    amount,
    asset,
    inputUnit,
    { withTicker: true, compactStablecoin: true },
    inputCurrency,
  );

  return (
    <TxSuccessLayout
      asset={asset}
      label={t('commonYouReceived')}
      formattedAmount={formattedAmount}
      onDone={onDone}
      secondaryAction={
        transactionId ? <ReceivedReceiptButton txHash={transactionId} asset={asset} /> : null
      }
    />
  );
};

const ReceivedReceiptButton: React.FC<{ txHash: string; asset: Asset }> = ({ txHash, asset }) => {
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { transactions, isEnrichmentLoaded } = useTransactions(asset.getRedirectAsset());
  // Wait for the swap-order enrichment so the details open as the Lightning receive.
  const transaction = isEnrichmentLoaded ? transactions.find(tx => tx.id === txHash) : undefined;

  const handlePress = useCallback(() => {
    if (!transaction) return;
    navigation.reset({
      index: 1,
      routes: [
        { name: Routes.HOME },
        { name: Routes.ASSET_TRANSACTION_DETAILS, params: { transaction } },
      ],
    });
  }, [navigation, transaction]);

  return (
    <AquaButton.tertiary
      text={t('commonSwapViewReceipt')}
      onPress={handlePress}
      isLoading={!transaction}
      textColor={TX_SUCCESS_DARK_BLUE}
      borderColor={TX_SUCCESS_DARK_BLUE}
    />
  );
};
