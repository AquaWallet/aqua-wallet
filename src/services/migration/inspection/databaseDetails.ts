import { FLUTTER_COLLECTIONS } from '../mappers/databaseExport';
import type {
  DatabaseCounts,
  DatabaseMigrationPlan,
  FlutterCollection,
  FlutterDatabaseExport,
  OrderRowOutcome,
  OrderSkipReason,
} from '../types';

export type OrderPresence = 'present' | 'absent' | 'notMigrated';

export interface DatabaseOrderDetail extends OrderRowOutcome {
  /** `present` when aqua-neo holds a row under this id, its own or an imported one. */
  presence: OrderPresence;
  facts: string[];
}

export interface DatabaseExportDetails {
  exportedAt: number;
  rowsInFile: Record<FlutterCollection, number>;
  orders: DatabaseOrderDetail[];
  transactions: { planned: number; inAquaNeo: number };
  counts: DatabaseCounts;
}

export interface DatabaseDetailInput {
  source: FlutterDatabaseExport;
  plan: DatabaseMigrationPlan;
  ordersInAquaNeo: ReadonlySet<string>;
  transactionsInAquaNeo: number;
}

/**
 * Transaction counters for data that did not come over; the others describe rows that did, or
 * records with nothing aqua-neo keeps.
 */
const TX_LOSSES: ReadonlySet<string> = new Set([
  'txNoHash',
  'txNoWallet',
  'txMalformed',
  'txNoteConflict',
  'txBlindingMalformed',
  'txRateCurrencyMissing',
]);

/** Non-zero transaction counters as `name=n`, split into what was lost and what is for info. */
export function splitTransactionCounts(counts: DatabaseCounts): { lost: string[]; info: string[] } {
  const lines = Object.entries(counts).filter(([key, value]) => key.startsWith('tx') && value > 0);
  const format = ([key, value]: [string, number]): string => `${key}=${value}`;
  return {
    lost: lines.filter(([key]) => TX_LOSSES.has(key)).map(format),
    info: lines.filter(([key]) => !TX_LOSSES.has(key)).map(format),
  };
}

const SKIP_FACTS: Record<OrderSkipReason, string> = {
  duplicateOrder: 'not migrated: the same order id appears earlier in the file',
  noWallet: 'not migrated: no wallet it could belong to',
  orderMalformed: 'not migrated: a required field is missing or unreadable',
  orderServiceUnknown: 'not migrated: a swap service aqua-neo does not know',
  orderAssetUnknown: 'not migrated: an asset aqua-neo does not know',
  boltzMalformed: 'not migrated: its swap data is incomplete',
  boltzV0: 'not migrated: a 2023-24 swap aqua-neo cannot restore',
  boltzChain: 'not migrated: a chain swap, which aqua-neo does not offer',
  boltzNotLiquid: 'not migrated: not a Liquid swap, which is all aqua-neo can restore',
  boltzNeverFunded: 'not migrated: a Lightning send that was never paid',
  boltzNoSecrets:
    'not migrated: its keys are not in aqua-neo, so it could not be claimed or refunded',
  pegMalformed: 'not migrated: a required field is missing or unreadable',
};

export function describeDatabaseExport({
  source,
  plan,
  ordersInAquaNeo,
  transactionsInAquaNeo,
}: DatabaseDetailInput): DatabaseExportDetails {
  const rowsInFile = {} as Record<FlutterCollection, number>;
  for (const name of FLUTTER_COLLECTIONS) rowsInFile[name] = source.collections[name].length;
  return {
    exportedAt: source.exportedAt,
    rowsInFile,
    orders: plan.rows.map(row => {
      const inAquaNeo = ordersInAquaNeo.has(row.id);
      // The plan is redone against today's keychain, so an imported swap that has settled since
      // (its keys deleted) reads as skipped: an order aqua-neo holds is never "not migrated".
      const skipFact =
        !inAquaNeo && row.outcome !== 'planned' ? SKIP_FACTS[row.outcome] : undefined;
      return {
        ...row,
        presence: inAquaNeo ? 'present' : skipFact ? 'notMigrated' : 'absent',
        facts: skipFact ? [skipFact] : [],
      };
    }),
    transactions: { planned: plan.transactions.length, inAquaNeo: transactionsInAquaNeo },
    counts: plan.counts,
  };
}
