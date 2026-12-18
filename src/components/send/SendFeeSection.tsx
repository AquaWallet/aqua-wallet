import React from 'react';
import { View } from 'react-native';
import {
  AssetId,
  sendFeeCard,
  useErrorMessage,
  useTranslation,
  type CurrencyCode,
  type DisplayUnit,
  type UseSendFeeResult,
} from '../../services';
import { RetryErrorCard } from './RetryErrorCard';
import { SendFeeTiles } from './SendFeeTiles';

export interface SendFeeSectionProps {
  fee: Pick<UseSendFeeResult, 'status' | 'quote' | 'error' | 'selectedFee' | 'selectFeeChoice'> &
    Partial<Pick<UseSendFeeResult, 'taxiWait'>>;
  /** Tap on the "fee estimation failed" card. */
  onRetry: () => void;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
  /** Opens the custom-rate screen; shown only when the quote offers a custom rate. */
  onCustomFeePress?: () => void;
}

export const SendFeeSection: React.FC<SendFeeSectionProps> = ({
  fee: { status, quote, error, selectedFee, selectFeeChoice, taxiWait = null },
  onRetry,
  inputUnit,
  inputCurrency,
  onCustomFeePress,
}) => {
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();

  const card = status === 'ready' ? sendFeeCard({ error, selectedFee, taxiWait }) : null;
  const cardText =
    card === null
      ? null
      : card.kind === 'taxiSyncFailed'
      ? { title: t('sendFeeUsdtUnavailableTitle'), message: t('sendFeeUsdtUnavailableMessage') }
      : {
          title: t('feeEstimationFailed'),
          message:
            card.kind === 'estimateFailed'
              ? formatError(card.cause)
              : t('insufficientBalanceToCoverFees'),
        };

  // On a failed estimate the tiles stay only where there is something to choose from: Liquid
  // still shows both options (disabled) above the error card.
  const tilesQuote =
    status === 'ready' && quote && (!error || quote.options.length > 0) ? quote : null;

  if (tilesQuote === null && cardText === null) return null;

  return (
    <>
      {tilesQuote && (
        <>
          <View style={{ height: 16 }} />
          <SendFeeTiles
            options={tilesQuote.options}
            selectedFee={selectedFee}
            onSelect={selectFeeChoice}
            isBitcoin={tilesQuote.networkFeeAssetId === AssetId.BTC}
            taxiWait={taxiWait}
            onCustomFeePress={tilesQuote.minCustomFeeRate !== null ? onCustomFeePress : undefined}
            inputUnit={inputUnit}
            inputCurrency={inputCurrency}
          />
        </>
      )}

      {cardText !== null && (
        <RetryErrorCard
          title={cardText.title}
          message={cardText.message}
          onRetry={onRetry}
          style={{ marginTop: 16 }}
        />
      )}
    </>
  );
};
