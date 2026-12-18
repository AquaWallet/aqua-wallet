import React from 'react';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { Routes, type RootStackParamList } from '../../navigation/types';
import { logger } from '../../utils/logger';
import { TransactionType } from '../../services/transactions/types';
import { SendTransactionDetailsScreen } from './SendTransactionDetailsScreen';
import { ReceiveTransactionDetailsScreen } from './ReceiveTransactionDetailsScreen';
import { SwapTransactionDetailsScreen } from './SwapTransactionDetailsScreen';
import { RedepositTransactionDetailsScreen } from './RedepositTransactionDetailsScreen';

const LOG_TAG = 'TransactionDetails';

export const TransactionDetailsRouter: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.ASSET_TRANSACTION_DETAILS>>();
  const { transaction, isReceipt } = route.params;

  logger.log(LOG_TAG, `Routing to ${transaction.type} details for tx: ${transaction.id}`);

  switch (transaction.type) {
    case TransactionType.SEND:
      return <SendTransactionDetailsScreen transaction={transaction} isReceipt={isReceipt} />;

    // L-BTC network-fee entry for a non-L-BTC send or receive (e.g. USDt); reuses the send
    // details screen in "fee mode".
    case TransactionType.FEE:
      return <SendTransactionDetailsScreen transaction={transaction} isReceipt={isReceipt} />;

    case TransactionType.RECEIVE:
      return <ReceiveTransactionDetailsScreen transaction={transaction} />;

    case TransactionType.SWAP:
      return <SwapTransactionDetailsScreen transaction={transaction} />;

    case TransactionType.PEG:
      return <SwapTransactionDetailsScreen transaction={transaction} />;

    case TransactionType.REDEPOSIT:
      return <RedepositTransactionDetailsScreen transaction={transaction} />;

    default:
      logger.warn(LOG_TAG, `Unknown transaction type: ${transaction.type}`);
      return <ReceiveTransactionDetailsScreen transaction={transaction} />;
  }
};
