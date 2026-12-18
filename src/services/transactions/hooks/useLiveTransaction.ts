/**
 * Live transaction data with confirmation tracking, consolidated from useTransactions
 * (the same source the transaction list uses) so list and details stay in sync.
 *
 * - Falls back to the passed-in transaction if GDK hasn't indexed it yet.
 * - If the fallback is a ghost tx (id starts with `GHOST_ID_PREFIX`) that's no longer in
 *   the list, looks up its replacement by matching `orderId` instead.
 * - Cross-chain sends are looked up under the Liquid asset (via getRedirectAsset()),
 *   not the display asset, since that's where GDK actually stores the transaction.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlockHeight } from './useBlockHeight';
import { useTransactions } from './useTransactions';
import { useSwapOrder } from '../../swap/hooks/useSwapOrders';
import { Asset } from '../../wallet/types';
import { TransactionType, type Transaction } from '../types';
import { SwapType } from '../../swap/types';
import { getStatusLabel, GHOST_ID_PREFIX } from '../../swap/swapOrderUtils';
import { REQUIRED_CONFIRMATIONS } from '../types';
import { mergeLiveTransaction } from '../mergeLiveTransaction';
import { formatConfirmations } from '../displayUtils';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useLiveTransaction';

export interface LiveTransactionState {
  transaction: Transaction;
  confirmations: number;
  requiredConfirmations: number;
  isPending: boolean;
  /** Order status label when swap-driven, otherwise "Pending" or "N Confirmation(s)" */
  statusText: string;
}

/**
 * Live transaction data with confirmation tracking, reconciling three sources:
 *
 * - The reactive transaction list (looked up via lookupAsset, which redirects cross-chain
 *   sends to the Liquid funding asset that actually carries the on-chain tx)
 * - A ghost→real match by orderId when a ghost placeholder id disappears from that list
 * - For cross-chain/Lightning SEND legs and Lightning claims, the linked SwapOrder's own
 *   lifecycle, which overrides on-chain confirmations for isPending/statusText
 *
 * @param fallbackTransaction - Uses `tx.id` and `tx.asset.id` for the live lookup.
 * @param isReceipt - true only for the send-flow receipt; see mergeLiveTransaction.
 */
export function useLiveTransaction(
  fallbackTransaction: Transaction,
  isReceipt: boolean = false,
): LiveTransactionState {
  const { t } = useTranslation();
  const txId = fallbackTransaction.id;
  const assetId = fallbackTransaction.asset.id;
  const displayAsset = Asset.fromId(assetId);

  // For cross-chain sends (e.g., ETH USDt), the GDK transaction is stored under
  // the Liquid asset (L-USDt), not the display asset. Use getRedirectAsset() to
  // derive the correct lookup asset.
  const lookupAsset = displayAsset?.getRedirectAsset() ?? displayAsset;
  const isCrossChain = lookupAsset?.id !== displayAsset?.id;
  logger.debug(
    LOG_TAG,
    `displayAsset=${displayAsset?.id}, lookupAsset=${lookupAsset?.id}, isCrossChain=${isCrossChain}`,
  );

  // Reactive block height (ticks the confirmation count live on each block)
  const currentBlockHeight = useBlockHeight(lookupAsset);
  const { transactions } = useTransactions(lookupAsset, currentBlockHeight);

  const transaction = useMemo(() => {
    let liveTransaction = transactions.find(tx => tx.id === txId);

    // Ghost → real transition: if the ghost id is gone from the list, follow what replaced
    // it (matched by orderId). That is either the indexed tx or a still-ghost row that has
    // adopted the real hash as its id — the latter has no `txHash` yet but is where the
    // re-keyed note now lives, so it must be followed too.
    if (!liveTransaction && txId.startsWith(GHOST_ID_PREFIX)) {
      const orderId = fallbackTransaction.orderId;
      if (orderId) {
        const sameOrder = transactions.filter(tx => tx.orderId === orderId);
        liveTransaction = sameOrder.find(tx => tx.txHash) ?? sameOrder[0];
      }
    }

    const isLiveEnriching = !!fallbackTransaction.orderId && !liveTransaction?.orderId;
    const lookup = `Lookup txId=${txId.substring(0, 10)}... in ${transactions.length} txs`;

    if (liveTransaction && !isLiveEnriching) {
      logger.debug(LOG_TAG, `${lookup}: FOUND`);
      return mergeLiveTransaction(liveTransaction, fallbackTransaction, isCrossChain, isReceipt);
    }

    if (liveTransaction) {
      // Keep fallback order data while updating confirmations from the live transaction.
      logger.debug(LOG_TAG, `${lookup}: FOUND, awaiting its order (fallback + live confirmations)`);
      return {
        ...fallbackTransaction,
        confirmations: liveTransaction.confirmations,
        blockHeight: liveTransaction.blockHeight,
      };
    }

    logger.debug(LOG_TAG, `${lookup}: NOT FOUND (using fallback)`);
    return fallbackTransaction;
  }, [transactions, txId, fallbackTransaction, isCrossChain, isReceipt]);

  // Determine network type and required confirmations
  // For cross-chain sends, the actual tx lives on the Liquid network
  const isLiquid = (lookupAsset ?? transaction.asset).isLiquidNetwork();
  const requiredConfirmations = isLiquid
    ? REQUIRED_CONFIRMATIONS.liquid
    : REQUIRED_CONFIRMATIONS.bitcoin;

  // Confirmations come from the same `transaction` the list uses (single source
  // of truth): mapTransaction applies the "mined → at least 1" rule and recomputes
  // when `currentBlockHeight` (reactive via useBlockHeight) advances — so the count
  // ticks live on each block while keeping list and details in sync.
  const confirmations = transaction.confirmations ?? 0;

  const { order: swapOrder } = useSwapOrder(transaction.orderId);
  const isSwapDriven =
    !!swapOrder &&
    ((transaction.type === TransactionType.SEND &&
      (swapOrder.swapType === SwapType.CROSS_CHAIN_SWAP ||
        swapOrder.swapType === SwapType.LIGHTNING_SWAP)) ||
      (swapOrder.swapType === SwapType.LIGHTNING_SWAP &&
        !!transaction.txHash &&
        transaction.txHash === swapOrder.claimTxHash));

  const isPending = isSwapDriven ? swapOrder!.isActive : confirmations < requiredConfirmations;

  const statusText = isSwapDriven
    ? getStatusLabel(swapOrder!.status)
    : isPending
    ? t('pending')
    : formatConfirmations(confirmations);

  return {
    transaction,
    confirmations,
    requiredConfirmations,
    isPending,
    statusText,
  };
}
