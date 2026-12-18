import { swapOrderStorage } from '../../swap/SwapOrderStorage';
import { transactionMetadataStorage } from '../../transactions/TransactionMetadataStorage';
import { logger } from '../../../utils/logger';
import type { DatabaseMigrationPlan } from '../types';

const LOG_TAG = 'DatabaseWriter';

export interface DatabaseWriteResult {
  ordersWritten: number;
  /** Order ids aqua-neo already held; left as they were. */
  ordersKept: string[];
  transactionsWritten: number;
  /** Records aqua-neo held that gained fields they lacked. */
  transactionsFilled: number;
  /** Records aqua-neo held that Flutter had nothing to add to. */
  transactionsUnchanged: number;
}

/**
 * Orders first: they are what a claim or refund needs, so a crash between the two tables leaves
 * those rows in place, and the next attempt adds the rest (a key already there is never rewritten).
 */
export async function writeDatabasePlan(plan: DatabaseMigrationPlan): Promise<DatabaseWriteResult> {
  const orders = await swapOrderStorage.insertMissing(plan.swapOrders);
  const transactions = await transactionMetadataStorage.mergeMissing(plan.transactions);
  logger.log(
    LOG_TAG,
    `Wrote ${orders.inserted.length} order(s), kept ${orders.existing.length}; transaction records: wrote ${transactions.inserted}, filled ${transactions.filled}, unchanged ${transactions.unchanged}`,
  );
  return {
    ordersWritten: orders.inserted.length,
    ordersKept: orders.existing,
    transactionsWritten: transactions.inserted,
    transactionsFilled: transactions.filled,
    transactionsUnchanged: transactions.unchanged,
  };
}
