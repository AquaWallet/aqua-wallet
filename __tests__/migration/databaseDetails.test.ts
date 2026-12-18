import {
  describeDatabaseExport,
  splitTransactionCounts,
} from '../../src/services/migration/inspection/databaseDetails';
import { mapDatabaseExport } from '../../src/services/migration/mappers/databaseMapper';
import type { FlutterDatabaseExport, OrderRowOutcome } from '../../src/services/migration/types';

const EXPORT: FlutterDatabaseExport = {
  version: 1,
  exportedAt: Date.UTC(2026, 8, 24),
  collections: { transactions: [], swapOrders: [], boltzSwaps: [], pegOrders: [] },
};

describe('describeDatabaseExport', () => {
  it('reads an order aqua-neo holds as present whatever a fresh plan makes of its row', () => {
    const rows: OrderRowOutcome[] = [
      { collection: 'boltzSwaps', id: 'Swap0001', outcome: 'boltzNoSecrets' },
      { collection: 'boltzSwaps', id: 'Swap0002', outcome: 'boltzNoSecrets' },
      { collection: 'pegOrders', id: 'peg-1', outcome: 'planned', status: 'waiting' },
    ];
    const plan = {
      ...mapDatabaseExport(EXPORT, {
        fallbackWalletId: null,
        boltzIdsWithSecrets: new Set(),
        importedAt: EXPORT.exportedAt,
      }),
      rows,
    };

    const { orders } = describeDatabaseExport({
      source: EXPORT,
      plan,
      ordersInAquaNeo: new Set(['Swap0001']),
      transactionsInAquaNeo: 0,
    });

    expect(orders.map(({ id, presence, facts }) => ({ id, presence, facts }))).toEqual([
      { id: 'Swap0001', presence: 'present', facts: [] },
      {
        id: 'Swap0002',
        presence: 'notMigrated',
        facts: [
          'not migrated: its keys are not in aqua-neo, so it could not be claimed or refunded',
        ],
      },
      { id: 'peg-1', presence: 'absent', facts: [] },
    ]);
  });
});

describe('splitTransactionCounts', () => {
  it('names only lost transaction data as skipped and keeps the rest for info', () => {
    const { counts } = mapDatabaseExport(EXPORT, {
      fallbackWalletId: null,
      boltzIdsWithSecrets: new Set(),
      importedAt: EXPORT.exportedAt,
    });

    expect(
      splitTransactionCounts({ ...counts, txFlutterPending: 2, txMerged: 1, txNoteConflict: 1 }),
    ).toEqual({ lost: ['txNoteConflict=1'], info: ['txMerged=1', 'txFlutterPending=2'] });
    expect(splitTransactionCounts(counts)).toEqual({ lost: [], info: [] });
  });
});
