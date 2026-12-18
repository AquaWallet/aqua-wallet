/** List-animation orchestration for AssetTransactionsScreen: owns the settle/regroup state machine and the "genuinely new row" tracking. */

import { useState, useRef, useMemo, useEffect } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { CONFIRM_CONTENT_DURATION } from '../../components';
import type { Transaction } from '../../services/transactions/types';
import { buildTransactionRows, isGap, type ListEntry } from './transactionRows';

const EMPTY_NEW_IDS: ReadonlySet<string> = new Set();

/** Ids of transactions that just confirmed and are "settling" (hold pending position until `delayMs` elapses, then regroup). */
function useSettlingIds(
  pendingTransactions: Transaction[],
  confirmedTransactions: Transaction[],
  delayMs: number,
): ReadonlySet<string> {
  const [settlingIds, setSettlingIds] = useState<ReadonlySet<string>>(() => new Set());
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const prevPendingIdsRef = useRef<ReadonlySet<string>>(new Set());
  const reducedMotion = useReducedMotion();

  const prevPendingIds = prevPendingIdsRef.current;
  const justConfirmed = reducedMotion
    ? []
    : confirmedTransactions.filter(tx => prevPendingIds.has(tx.id) && !settlingIds.has(tx.id));
  if (justConfirmed.length > 0) {
    setSettlingIds(prev => {
      const next = new Set(prev);
      justConfirmed.forEach(tx => next.add(tx.id));
      return next;
    });
  }
  prevPendingIdsRef.current = useMemo(
    () => new Set(pendingTransactions.map(tx => tx.id)),
    [pendingTransactions],
  );

  useEffect(() => {
    for (const id of settlingIds) {
      if (timersRef.current.has(id)) {
        continue;
      }
      timersRef.current.set(
        id,
        setTimeout(() => {
          timersRef.current.delete(id);
          setSettlingIds(prev => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }, delayMs),
      );
    }
  }, [settlingIds, delayMs]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  return settlingIds;
}

/** Assemble the unified pending + confirmed list model and the set of rows that should animate in. Rows must stay keyed by `tx.id` — `useGhostSwapTransactions` relies on that identity for ghost → real tx reconciliation. */
export function useTransactionRowAnimations(
  pendingTransactions: Transaction[],
  confirmedTransactions: Transaction[],
): { rows: ListEntry[]; newIds: ReadonlySet<string> } {
  const settlingIds = useSettlingIds(
    pendingTransactions,
    confirmedTransactions,
    CONFIRM_CONTENT_DURATION,
  );

  const rows = useMemo<ListEntry[]>(
    () => buildTransactionRows(pendingTransactions, confirmedTransactions, settlingIds),
    [pendingTransactions, confirmedTransactions, settlingIds],
  );

  const seenIdsRef = useRef<Set<string> | null>(null);
  const newIds = useMemo(() => {
    const seen = seenIdsRef.current;
    if (!seen) {
      return EMPTY_NEW_IDS;
    }
    const ids = new Set<string>();
    for (const entry of rows) {
      if (!isGap(entry) && !seen.has(entry.tx.id)) {
        ids.add(entry.tx.id);
      }
    }
    return ids;
  }, [rows]);

  useEffect(() => {
    if (rows.length === 0) {
      return;
    }
    if (!seenIdsRef.current) {
      seenIdsRef.current = new Set(rows.flatMap(entry => (isGap(entry) ? [] : [entry.tx.id])));
      return;
    }
    for (const entry of rows) {
      if (!isGap(entry)) {
        seenIdsRef.current.add(entry.tx.id);
      }
    }
  }, [rows]);

  return { rows, newIds };
}
