import {
  buildUpsert,
  insertIfAbsent,
  swapOrderToColumns,
  rowToSwapOrder,
  transactionMetadataToColumns,
  rowToTransactionMetadata,
  savedGiftCardToColumns,
  rowToSavedGiftCard,
} from '../../src/services/database/rowMappers';
import {
  databaseService,
  type SqlParam,
  type SqlRow,
} from '../../src/services/database/DatabaseService';
import { TABLES, type TableName } from '../../src/services/database/schema';
import { SwapOrder } from '../../src/services/database/models/SwapOrder';
import type { TransactionMetadata } from '../../src/services/database/models/TransactionMetadata';
import type { SavedGiftCard } from '../../src/services/database/models/SavedGiftCard';
import { withRealDatabase } from '../kit/helpers';
import { FULL_SAVED_GIFT_CARD, FULL_SWAP_ORDER, FULL_TX_METADATA } from '../kit/models';

type Model = SwapOrder | TransactionMetadata | SavedGiftCard;

interface RowMapping {
  table: TableName;
  keyColumns: readonly string[];
  full: Model;
  toColumns: (model: Partial<Model>) => Record<string, SqlParam>;
  fromRow: (row: SqlRow) => Model;
}

const ROW_MAPPINGS: RowMapping[] = [
  {
    table: TABLES.swapOrders,
    keyColumns: ['order_id'],
    full: FULL_SWAP_ORDER,
    toColumns: swapOrderToColumns,
    fromRow: rowToSwapOrder,
  },
  {
    table: TABLES.transactionMetadata,
    keyColumns: ['tx_hash', 'wallet_id'],
    full: FULL_TX_METADATA,
    toColumns: transactionMetadataToColumns,
    fromRow: rowToTransactionMetadata,
  },
  {
    table: TABLES.savedGiftCards,
    keyColumns: ['wallet_id', 'provider', 'card_id'],
    full: FULL_SAVED_GIFT_CARD,
    toColumns: savedGiftCardToColumns,
    fromRow: rowToSavedGiftCard,
  },
];

const STORAGE_OWNED_COLUMNS = ['id', 'created_at', 'updated_at'];
const STORAGE_OWNED_FIELDS = ['createdAt', 'updatedAt'];

async function mapperOwnedColumns(table: TableName): Promise<string[]> {
  const columns = await databaseService.query(`PRAGMA table_info(${table})`);
  return columns
    .map(column => String(column.name))
    .filter(name => !STORAGE_OWNED_COLUMNS.includes(name));
}

const onlyField = (model: Model, field: string): Partial<Model> => ({
  [field]: Reflect.get(model, field),
});

describe('rowMappers', () => {
  describe('buildUpsert', () => {
    it('excludes key columns and created_at from the SET clause and refreshes updated_at', () => {
      const { sql, params } = buildUpsert(
        'swap_orders',
        { order_id: 'abc', status: 'pending' },
        ['order_id'],
        1000,
      );
      expect(sql).toBe(
        'INSERT INTO swap_orders (order_id, status, created_at, updated_at) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT(order_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at',
      );
      expect(params).toEqual(['abc', 'pending', 1000, 1000]);
    });

    it('refreshes only updated_at when no non-key columns are provided', () => {
      const { sql } = buildUpsert('swap_orders', { order_id: 'abc' }, ['order_id'], 1);
      expect(sql).toContain('DO UPDATE SET updated_at = excluded.updated_at');
      expect(sql).not.toMatch(/order_id = excluded/);
    });

    it('supports a composite conflict key, excluding both key columns from SET', () => {
      const { sql } = buildUpsert(
        'wallet_settings',
        { wallet_id: 'w', prop_name: 'displayUnit', prop_value: 'SATS' },
        ['wallet_id', 'prop_name'],
        1,
      );
      expect(sql).toContain('ON CONFLICT(wallet_id, prop_name)');
      expect(sql).toContain(
        'DO UPDATE SET prop_value = excluded.prop_value, updated_at = excluded.updated_at',
      );
      expect(sql).not.toMatch(/wallet_id = excluded|prop_name = excluded/);
    });
  });

  describe('swapOrderToColumns', () => {
    it('writes an explicit null peg status as NULL so an update can clear it', () => {
      expect(swapOrderToColumns({ pegStatusJson: null })).toEqual({ peg_status_json: null });
    });
  });

  describe('asDate / parsePegStatus resilience (via rowToSwapOrder)', () => {
    const baseRow = (overrides: Partial<SqlRow>): SqlRow => ({
      order_id: 'a',
      wallet_id: 'w',
      from_asset: 'btc',
      to_asset: 'lbtc',
      deposit_address: 'd',
      settle_address: 's',
      deposit_amount: '1',
      service_fee_type: 'flat',
      service_fee_value: '0',
      status: 'waiting',
      service_type: 'sideswap',
      swap_type: 'atomic_swap',
      order_type: 'fixed',
      created_at: 100,
      updated_at: 200,
      ...overrides,
    });

    it('falls back to epoch 0 for non-numeric/null required timestamps, not Invalid Date', () => {
      expect(rowToSwapOrder(baseRow({ created_at: 'abc' })).createdAt.getTime()).toBe(0);
      expect(rowToSwapOrder(baseRow({ updated_at: null })).updatedAt.getTime()).toBe(0);
      // 0 is a valid timestamp, not treated as missing.
      expect(rowToSwapOrder(baseRow({ created_at: 0 })).createdAt.getTime()).toBe(0);
    });

    it('leaves an optional Invalid-Date timestamp undefined (no epoch fallback)', () => {
      expect(rowToSwapOrder(baseRow({ expires_at: 'abc' })).expiresAt).toBeUndefined();
      expect(rowToSwapOrder(baseRow({ expires_at: 1_700_000_000_000 })).expiresAt?.getTime()).toBe(
        1_700_000_000_000,
      );
    });

    it('treats a corrupt peg_status_json blob as null instead of throwing', () => {
      expect(
        rowToSwapOrder(baseRow({ peg_status_json: '{not valid json' })).pegStatusJson,
      ).toBeNull();
      expect(rowToSwapOrder(baseRow({ peg_status_json: null })).pegStatusJson).toBeNull();
    });
  });

  describe('against the real schema', () => {
    withRealDatabase();

    describe.each(ROW_MAPPINGS)('$table', ({ table, keyColumns, full, toColumns, fromRow }) => {
      it('writes each set field to a column of its own, nothing for an unset one, and leaves no column unmapped', async () => {
        const fields = Object.keys(full).filter(field => !STORAGE_OWNED_FIELDS.includes(field));
        const columnsByField = fields.map(field => Object.keys(toColumns(onlyField(full, field))));

        expect(Object.keys(toColumns({}))).toEqual([]);
        expect(fields.filter((_, i) => columnsByField[i].length !== 1)).toEqual([]);
        expect(columnsByField.flat().sort()).toEqual((await mapperOwnedColumns(table)).sort());
      });

      it('round-trips every field through buildUpsert, keeping created_at and refreshing updated_at', async () => {
        for (const now of [full.createdAt.getTime(), full.updatedAt.getTime()]) {
          const { sql, params } = buildUpsert(table, toColumns(full), keyColumns, now);
          await databaseService.mutate([table], async tx => {
            tx.execute(sql, params);
          });
        }

        const rows = await databaseService.query(`SELECT * FROM ${table}`);
        expect(rows).toHaveLength(1);
        expect(fromRow(rows[0])).toEqual(full);
      });
    });

    describe('insertIfAbsent', () => {
      const withTimestamps = (order: SwapOrder): Record<string, SqlParam> => ({
        ...swapOrderToColumns(order),
        created_at: order.createdAt.getTime(),
        updated_at: order.updatedAt.getTime(),
      });

      it('inserts an absent row with its own timestamps and leaves a present one untouched', async () => {
        const resaved = new SwapOrder({
          ...FULL_SWAP_ORDER,
          status: 'completed',
          updatedAt: new Date(1_760_000_120_000),
        });
        const inserted: boolean[] = [];

        await databaseService.mutate([TABLES.swapOrders], async tx => {
          for (const order of [FULL_SWAP_ORDER, resaved]) {
            inserted.push(
              insertIfAbsent(tx, TABLES.swapOrders, withTimestamps(order), ['order_id']),
            );
          }
        });

        expect(inserted).toEqual([true, false]);
        const rows = await databaseService.query(`SELECT * FROM ${TABLES.swapOrders}`);
        expect(rows.map(rowToSwapOrder)).toEqual([FULL_SWAP_ORDER]);
      });

      it('throws on a NOT NULL violation instead of silently dropping the row', async () => {
        const { status: _status, ...withoutStatus } = withTimestamps(FULL_SWAP_ORDER);

        await expect(
          databaseService.mutate([TABLES.swapOrders], async tx => {
            insertIfAbsent(tx, TABLES.swapOrders, withoutStatus, ['order_id']);
          }),
        ).rejects.toThrow('NOT NULL constraint failed: swap_orders.status');
        await expect(databaseService.query(`SELECT * FROM ${TABLES.swapOrders}`)).resolves.toEqual(
          [],
        );
      });
    });
  });
});
