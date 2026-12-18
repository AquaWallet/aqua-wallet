/** Unified pending + confirmed transaction-list model for AssetTransactionsScreen. */

import type { Transaction } from '../../services/transactions/types';

export interface TxRowEntry {
  tx: Transaction;
  group: 'pending' | 'confirmed';
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
}

export interface GapEntry {
  gap: true;
}

export type ListEntry = TxRowEntry | GapEntry;

/** Stable FlatList key for the single gap cell between the two groups. */
export const GAP_KEY = 'pending-gap';

const GAP_ENTRY: GapEntry = { gap: true };

export function isGap(entry: ListEntry): entry is GapEntry {
  return 'gap' in entry;
}

/** Build the unified pending + confirmed + gap array that feeds the single animated FlatList. `settlingIds` hold their pending-group position until their settle timer fires. */
export function buildTransactionRows(
  pendingTransactions: Transaction[],
  confirmedTransactions: Transaction[],
  settlingIds: ReadonlySet<string>,
): ListEntry[] {
  const settling = settlingIds.size
    ? confirmedTransactions.filter(tx => settlingIds.has(tx.id))
    : [];
  const confirmed = settling.length
    ? confirmedTransactions.filter(tx => !settlingIds.has(tx.id))
    : confirmedTransactions;
  const pendingGroup = settling.length
    ? [...pendingTransactions, ...settling]
    : pendingTransactions;

  const out: ListEntry[] = [];
  pendingGroup.forEach((tx, i) =>
    out.push({
      tx,
      group: 'pending',
      isFirstInGroup: i === 0,
      isLastInGroup: i === pendingGroup.length - 1,
    }),
  );
  if (pendingGroup.length > 0 && confirmed.length > 0) {
    out.push(GAP_ENTRY);
  }
  confirmed.forEach((tx, i) =>
    out.push({
      tx,
      group: 'confirmed',
      isFirstInGroup: i === 0,
      isLastInGroup: i === confirmed.length - 1,
    }),
  );
  return out;
}
