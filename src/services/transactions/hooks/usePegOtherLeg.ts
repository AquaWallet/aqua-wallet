/**
 * Finds the other peg leg in wallet history using the order ID.
 * Atomic swaps have no separate leg since both assets share one Liquid transaction.
 *
 * `otherLeg` is null when the other leg isn't in wallet history.
 * `isResolved` is false while the lookup is still in progress.
 */
import { useEffect, useMemo, useState } from 'react';
import { Asset, AssetId } from '../../wallet/types';
import { TransactionType, type Transaction } from '../types';
import { useBlockHeight } from './useBlockHeight';
import { useTransactions } from './useTransactions';

export interface PegOtherLeg {
  otherLeg: Transaction | null;
  isResolved: boolean;
}

export function usePegOtherLeg(transaction: Transaction, previousLeg?: Transaction): PegOtherLeg {
  const { type, asset, fromAsset, toAsset, orderId } = transaction;

  const otherAsset =
    type !== TransactionType.PEG || orderId === undefined
      ? undefined
      : asset.id === fromAsset?.id
      ? toAsset
      : asset.id === toAsset?.id
      ? fromAsset
      : undefined;

  // Use UNKNOWN to keep hooks unconditional without loading another transaction history.
  const lookupAsset = otherAsset ?? Asset.fromId(AssetId.UNKNOWN);
  const blockHeight = useBlockHeight(lookupAsset);
  const { transactions, isEnrichmentLoaded } = useTransactions(lookupAsset, blockHeight);

  const listed = useMemo(
    () =>
      otherAsset
        ? transactions.find(
            tx => tx.asset.id === otherAsset.id && !tx.isRefund && tx.orderId === orderId,
          )
        : undefined,
    [transactions, otherAsset, orderId],
  );

  // Once a leg appears in history, don't fall back to it if it later disappears.
  // Track this per switch to avoid showing stale ghost transactions.
  const [switchWithListedLeg, setSwitchWithListedLeg] = useState<Transaction>();
  useEffect(() => {
    if (listed && previousLeg) setSwitchWithListedLeg(previousLeg);
  }, [listed, previousLeg]);
  const hasListedOtherLeg = previousLeg !== undefined && switchWithListedLeg === previousLeg;

  if (!otherAsset) return { otherLeg: null, isResolved: true };
  if (listed) return { otherLeg: listed, isResolved: true };
  // Reuse the previous leg while the transaction list catches up after a switch.
  const isPreviousOtherLeg =
    previousLeg?.orderId === orderId && previousLeg?.asset.id === otherAsset.id;
  if (isPreviousOtherLeg && !hasListedOtherLeg) {
    return { otherLeg: previousLeg, isResolved: true };
  }
  return { otherLeg: null, isResolved: isEnrichmentLoaded };
}

/**
 * On the deposit leg, receiveAddress can be used as a fallback.
 * On the payout leg, show depositAddress only when the other leg
 * is confirmed missing. Never use receiveAddress as a fallback there.
 */
export function pegDepositAddress(
  transaction: Transaction,
  { otherLeg, isResolved }: PegOtherLeg,
): string | undefined {
  if (transaction.type !== TransactionType.PEG) return undefined;
  const isDepositLeg = transaction.asset.id === (transaction.fromAsset ?? transaction.asset).id;
  if (isDepositLeg) return transaction.depositAddress || transaction.receiveAddress;
  return !otherLeg && isResolved ? transaction.depositAddress || undefined : undefined;
}
