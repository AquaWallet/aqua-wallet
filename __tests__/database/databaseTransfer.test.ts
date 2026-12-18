import {
  databaseService,
  TABLES,
  exportDatabaseAll,
  importDatabaseReplaceAll,
  normalizeImportPayload,
  type SqlParam,
  type TableName,
} from '../../src/services/database';

/** A dump row satisfying every NOT NULL column of swap_orders (see schema.ts). */
const FULL_SWAP_ORDER_ROW: Record<string, SqlParam> = {
  order_id: 'ord-transfer-1',
  wallet_id: 'wA',
  from_asset: 'btc',
  to_asset: 'lbtc',
  deposit_address: 'dep-addr',
  settle_address: 'set-addr',
  deposit_amount: '1000',
  service_fee_type: 'flat',
  service_fee_value: '10',
  status: 'waiting',
  service_type: 'sideswap',
  swap_type: 'atomic_swap',
  order_type: 'fixed',
  created_at: 1700000000000,
  updated_at: 1700000000001,
};

async function insertRow(table: TableName, row: Record<string, SqlParam>): Promise<void> {
  const cols = Object.keys(row);
  await databaseService.mutate([table], async tx => {
    tx.execute(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map(c => row[c]),
    );
  });
}

describe('databaseTransfer (real SQL via node:sqlite mock)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('normalizeImportPayload', () => {
    it('accepts both flat and envelope shapes; envelope metadata keys stay silent', () => {
      const rows = [{ prop_name: 'k', prop_value: 'v' }];

      const flat = normalizeImportPayload(JSON.stringify({ [TABLES.appSettings]: rows }));
      expect(flat.byTable[TABLES.appSettings]).toEqual(rows);
      expect(flat.warnings).toEqual([]);

      const envelope = normalizeImportPayload(
        JSON.stringify({
          schemaVersion: 12,
          exportedAt: '2026-07-14',
          tables: { [TABLES.appSettings]: rows },
        }),
      );
      expect(envelope.byTable[TABLES.appSettings]).toEqual(rows);
      expect(envelope.warnings).toEqual([]);
    });

    it('warns and drops unknown table keys and non-array known-table values', () => {
      const { byTable, warnings } = normalizeImportPayload(
        JSON.stringify({
          bogus_table: [{ a: 1 }],
          [TABLES.appSettings]: 'not-an-array',
          [TABLES.swapOrders]: [FULL_SWAP_ORDER_ROW],
        }),
      );
      expect(warnings).toEqual(
        expect.arrayContaining([
          expect.stringContaining('bogus_table'),
          expect.stringContaining(`"${TABLES.appSettings}": expected an array`),
        ]),
      );
      expect((byTable as Record<string, unknown>).bogus_table).toBeUndefined();
      // Non-array value → treated as absent (left untouched on import), never [].
      expect(TABLES.appSettings in byTable).toBe(false);
      expect(byTable[TABLES.swapOrders]).toHaveLength(1);
    });

    it("throws 'Malformed JSON file' on non-object input", () => {
      expect(() => normalizeImportPayload('not json')).toThrow('Malformed JSON file');
      expect(() => normalizeImportPayload('null')).toThrow('Malformed JSON file');
      expect(() => normalizeImportPayload('42')).toThrow('Malformed JSON file');
      // Documents actual behavior: a top-level JSON array slips past the
      // `typeof parsed !== 'object'` guard (typeof [] === 'object') and yields an
      // empty payload instead of throwing here. importDatabaseReplaceAll still
      // rejects it downstream, but as 'No importable tables' — suspected source
      // gap vs the doc comment ("throws if the text isn't a JSON object").
      const arr = normalizeImportPayload('[1]');
      expect(arr.byTable).toEqual({});
      expect(arr.warnings).toEqual([]);
    });
  });

  describe('exportDatabaseAll', () => {
    it('round-trips: export → wipe → import restores the seeded rows', async () => {
      await insertRow(TABLES.swapOrders, FULL_SWAP_ORDER_ROW);
      await insertRow(TABLES.appSettings, { prop_name: 'theme', prop_value: 'dark' });
      await insertRow(TABLES.appSettings, { prop_name: 'lang', prop_value: 'en' });

      const { snapshot, failedTables } = await exportDatabaseAll();
      expect(failedTables).toEqual([]);
      expect(snapshot[TABLES.swapOrders]).toHaveLength(1);
      expect(snapshot[TABLES.appSettings]).toHaveLength(2);

      const json = JSON.stringify(snapshot);
      await databaseService.recreateDatabase();
      expect(await databaseService.query(`SELECT * FROM ${TABLES.swapOrders}`)).toHaveLength(0);

      const result = await importDatabaseReplaceAll(json);
      expect(result.totalInserted).toBe(3);

      const orders = await databaseService.query(`SELECT * FROM ${TABLES.swapOrders}`);
      expect(orders).toHaveLength(1);
      expect(orders[0].order_id).toBe(FULL_SWAP_ORDER_ROW.order_id);
      expect(orders[0].deposit_amount).toBe(FULL_SWAP_ORDER_ROW.deposit_amount);
      expect(orders[0].created_at).toBe(FULL_SWAP_ORDER_ROW.created_at);

      const settings = await databaseService.query(
        `SELECT prop_name, prop_value FROM ${TABLES.appSettings} ORDER BY prop_name`,
      );
      expect(settings).toEqual([
        { prop_name: 'lang', prop_value: 'en' },
        { prop_name: 'theme', prop_value: 'dark' },
      ]);
    });

    it('omits an unreadable table from the snapshot (absent, not []) and reports it', async () => {
      await insertRow(TABLES.swapOrders, FULL_SWAP_ORDER_ROW);
      await insertRow(TABLES.appSettings, { prop_name: 'theme', prop_value: 'dark' });

      const realQuery = databaseService.query.bind(databaseService);
      jest
        .spyOn(databaseService, 'query')
        .mockImplementation((sql: string, params?: SqlParam[]) => {
          if (sql === `SELECT * FROM ${TABLES.swapOrders}`) {
            return Promise.reject(new Error('simulated read failure'));
          }
          return realQuery(sql, params);
        });

      const { snapshot, failedTables } = await exportDatabaseAll();
      expect(failedTables).toEqual([TABLES.swapOrders]);
      expect(TABLES.swapOrders in snapshot).toBe(false); // absent — would wipe on import if []
      expect(snapshot[TABLES.appSettings]).toHaveLength(1);
      expect(snapshot[TABLES.walletSettings]).toEqual([]);
      expect(snapshot[TABLES.transactionMetadata]).toEqual([]);
    });
  });

  describe('importDatabaseReplaceAll', () => {
    it('REPLACE-PRESENT: replaces tables in the dump, leaves absent tables untouched (with warning)', async () => {
      await insertRow(TABLES.appSettings, { prop_name: 'old', prop_value: 'x' });
      await insertRow(TABLES.swapOrders, FULL_SWAP_ORDER_ROW);

      const result = await importDatabaseReplaceAll(
        JSON.stringify({
          [TABLES.appSettings]: [
            { prop_name: 'a', prop_value: '1' },
            { prop_name: 'b', prop_value: '2' },
          ],
        }),
      );

      const settings = await databaseService.query(
        `SELECT prop_name, prop_value FROM ${TABLES.appSettings} ORDER BY prop_name`,
      );
      expect(settings).toEqual([
        { prop_name: 'a', prop_value: '1' },
        { prop_name: 'b', prop_value: '2' },
      ]); // pre-existing 'old' row wiped — table replaced, not merged

      const orders = await databaseService.query(`SELECT * FROM ${TABLES.swapOrders}`);
      expect(orders).toHaveLength(1); // absent from dump → untouched
      expect(orders[0].order_id).toBe(FULL_SWAP_ORDER_ROW.order_id);

      expect(result.warnings).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`"${TABLES.swapOrders}" is not in the dump`),
        ]),
      );
    });

    it('rejects a dump with no known tables BEFORE any write', async () => {
      await insertRow(TABLES.appSettings, { prop_name: 'keep', prop_value: 'me' });

      await expect(importDatabaseReplaceAll('{"bogus":[{}]}')).rejects.toThrow(
        'No importable tables',
      );

      const settings = await databaseService.query(`SELECT * FROM ${TABLES.appSettings}`);
      expect(settings).toHaveLength(1);
      expect(settings[0].prop_name).toBe('keep');
    });

    it('per-row resilience: one bad row never discards the dump (1 inserted, 3 skipped)', async () => {
      const { status: _dropped, ...missingStatus } = FULL_SWAP_ORDER_ROW;
      const result = await importDatabaseReplaceAll(
        JSON.stringify({
          [TABLES.swapOrders]: [FULL_SWAP_ORDER_ROW, missingStatus, 42, {}],
        }),
      );

      expect(result.tables).toEqual([{ table: TABLES.swapOrders, inserted: 1, skipped: 3 }]);
      expect(result.totalInserted).toBe(1);
      expect(result.warnings).toEqual(
        expect.arrayContaining([
          expect.stringContaining('missing: status'),
          expect.stringContaining('non-object'),
        ]),
      );

      const orders = await databaseService.query(`SELECT * FROM ${TABLES.swapOrders}`);
      expect(orders).toHaveLength(1);
      expect(orders[0].order_id).toBe(FULL_SWAP_ORDER_ROW.order_id);
    });

    it('duplicate natural keys in the dump upsert last-wins (single row survives)', async () => {
      await importDatabaseReplaceAll(
        JSON.stringify({
          [TABLES.appSettings]: [
            { prop_name: 'k', prop_value: 'v1' },
            { prop_name: 'k', prop_value: 'v2' },
          ],
        }),
      );

      const rows = await databaseService.query(
        `SELECT prop_name, prop_value FROM ${TABLES.appSettings}`,
      );
      expect(rows).toEqual([{ prop_name: 'k', prop_value: 'v2' }]);
    });
  });
});
