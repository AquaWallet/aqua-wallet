import {
  Asset,
  AssetId,
  crossChainSendFeesFromOrder,
  getOrderProviderName,
  useSwapOrder,
} from '../../services';
import { TransactionType, type Transaction } from '../../services/transactions/types';
import {
  useCrossChainSendFeeRows,
  type CrossChainSendFeeRows,
} from '../../components/send/useCrossChainSendFeeRows';

export function useCrossChainSendReceiptFees(
  transaction: Transaction,
  isReceipt: boolean,
): CrossChainSendFeeRows | null {
  const { order } = useSwapOrder(
    transaction.type === TransactionType.SEND ? transaction.orderId : undefined,
  );

  const providerSide = order ? crossChainSendFeesFromOrder(order) : null;

  const feeRows = useCrossChainSendFeeRows(
    order && providerSide
      ? {
          ...providerSide,
          sendFeeAmount: transaction.feeAmount ?? null,
          isTaxiFee: transaction.isTaxiFee ?? false,
          serviceType: order.serviceType,
          providerName: getOrderProviderName(order),
          deliverAsset: Asset.fromId(order.toAsset as AssetId),
          currency: isReceipt ? transaction.fiatRateSnapshot?.currency : undefined,
        }
      : null,
  );
  return feeRows?.total ? feeRows : null;
}
