import {
  databaseService,
  TABLES,
  tableChanges,
  makeQuerySubscribable,
  type DbTransaction,
} from '../../src/services/database';
import { SCHEMA_VERSION } from '../../src/services/database/schema';
import {
  MIGRATIONS,
  repairLightningSendSettleAmounts,
} from '../../src/services/database/migrations';
import { BOLT11_2500U, MOCK_BOLT11_INVOICE } from '../kit/vectors/invoices';

/** Flush pending microtasks/timers so async emitter chains settle. */
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** Insert a minimal valid swap_orders row (all NOT NULL columns) inside a tx. */
const insertSwapOrder = (tx: DbTransaction, orderId: string): void => {
  tx.execute(
    `INSERT INTO ${TABLES.swapOrders} (
       order_id, wallet_id, from_asset, to_asset,
       deposit_address, settle_address, deposit_amount,
       service_fee_type, service_fee_value,
       status, service_type, swap_type, order_type,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      orderId,
      'w1',
      'btc',
      'lbtc',
      'dep',
      'set',
      '1000',
      'flat',
      '10',
      'waiting',
      'sideswap',
      'atomicSwap',
      'fixed',
      1,
      1,
    ],
  );
};

describe('DatabaseService core (real SQL via node:sqlite mock)', () => {
  // Listeners registered on the module-singleton emitter must not leak across tests.
  const detachers: Array<() => void> = [];
  const onTable = (table: string, cb: () => void): void => {
    detachers.push(tableChanges.on(table, cb));
  };

  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
  });

  afterEach(() => {
    for (const detach of detachers) detach();
    detachers.length = 0;
  });

  describe('mutate()', () => {
    it('commits the write and notifies EVERY declared table exactly once (even unwritten ones)', async () => {
      const appSpy = jest.fn();
      const walletSpy = jest.fn();
      onTable(TABLES.appSettings, appSpy);
      onTable(TABLES.walletSettings, walletSpy);

      await databaseService.mutate([TABLES.appSettings, TABLES.walletSettings], async tx => {
        tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
          'theme',
          'dark',
        ]);
      });

      const rows = await databaseService.query(
        `SELECT prop_name, prop_value FROM ${TABLES.appSettings}`,
      );
      expect(rows).toEqual([{ prop_name: 'theme', prop_value: 'dark' }]);
      expect(appSpy).toHaveBeenCalledTimes(1);
      expect(walletSpy).toHaveBeenCalledTimes(1); // declared but unwritten — still notified
    });

    it('rolls back the whole transaction on throw and never notifies', async () => {
      await databaseService.mutate([TABLES.appSettings], async tx => {
        tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
          'seeded',
          '1',
        ]);
      });

      const spy = jest.fn();
      onTable(TABLES.appSettings, spy);

      await expect(
        databaseService.mutate([TABLES.appSettings], async tx => {
          tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
            'doomed',
            '2',
          ]);
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');

      const rows = await databaseService.query(`SELECT prop_name FROM ${TABLES.appSettings}`);
      expect(rows).toEqual([{ prop_name: 'seeded' }]); // 'doomed' rolled back
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('schema & lifecycle', () => {
    it('creates all four core tables and enforces UNIQUE constraints on plain INSERT', async () => {
      for (const table of Object.values(TABLES)) {
        await expect(databaseService.query(`SELECT * FROM ${table}`)).resolves.toEqual([]);
      }

      // swap_orders: UNIQUE(order_id)
      await databaseService.mutate([TABLES.swapOrders], async tx => {
        insertSwapOrder(tx, 'dup-order');
      });
      await expect(
        databaseService.mutate([TABLES.swapOrders], async tx => {
          insertSwapOrder(tx, 'dup-order');
        }),
      ).rejects.toThrow(/UNIQUE constraint failed/);
      const orders = await databaseService.query(`SELECT order_id FROM ${TABLES.swapOrders}`);
      expect(orders).toHaveLength(1);

      // app_settings: UNIQUE(prop_name)
      await databaseService.mutate([TABLES.appSettings], async tx => {
        tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
          'dup-prop',
          'a',
        ]);
      });
      await expect(
        databaseService.mutate([TABLES.appSettings], async tx => {
          tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
            'dup-prop',
            'b',
          ]);
        }),
      ).rejects.toThrow(/UNIQUE constraint failed/);
    });

    it('second initialize() is a no-op (data survives, no re-create)', async () => {
      await databaseService.mutate([TABLES.appSettings], async tx => {
        tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
          'keep',
          'me',
        ]);
      });

      await expect(databaseService.initialize()).resolves.toBeUndefined();
      expect(databaseService.isReady()).toBe(true);

      const rows = await databaseService.query(
        `SELECT prop_value FROM ${TABLES.appSettings} WHERE prop_name = ?`,
        ['keep'],
      );
      expect(rows).toEqual([{ prop_value: 'me' }]);
    });

    it('recreateDatabase() wipes core tables, keeps plugin tables, and notifies every core table', async () => {
      await databaseService.mutate(['plugin_test_x'], async tx => {
        tx.execute('CREATE TABLE IF NOT EXISTS plugin_test_x (id INTEGER PRIMARY KEY, val TEXT)');
        tx.execute('DELETE FROM plugin_test_x'); // table may survive from a prior run of this suite
        tx.execute('INSERT INTO plugin_test_x (val) VALUES (?)', ['survivor']);
      });
      await databaseService.mutate([TABLES.appSettings], async tx => {
        tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
          'wipe',
          'me',
        ]);
      });

      const coreSpies = Object.values(TABLES).map(table => {
        const spy = jest.fn();
        onTable(table, spy);
        return spy;
      });

      await databaseService.recreateDatabase();

      await expect(databaseService.query(`SELECT * FROM ${TABLES.appSettings}`)).resolves.toEqual(
        [],
      );
      await expect(databaseService.query('SELECT val FROM plugin_test_x')).resolves.toEqual([
        { val: 'survivor' },
      ]);
      for (const spy of coreSpies) expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe('migrations', () => {
    it('SCHEMA_VERSION matches the highest migration step', () => {
      // Guards a silent failure mode: the create statements are IF NOT EXISTS
      // and the runner only applies steps, so bumping SCHEMA_VERSION without
      // adding a step adds no column on any device that already has the app
      // while still looking like a schema change.
      const highest = MIGRATIONS.reduce((max, step) => Math.max(max, step.toVersion), 1);
      expect(SCHEMA_VERSION).toBe(highest);
    });

    it('numbers every step uniquely and in ascending order up to SCHEMA_VERSION', () => {
      // Two steps sharing a version is the dangerous case: the runner skips
      // anything at or below the stamped user_version, so on a device already
      // holding one of them the other never runs and its columns never appear.
      const versions = MIGRATIONS.map(step => step.toVersion);
      expect(new Set(versions).size).toBe(versions.length);
      expect([...versions].sort((a, b) => a - b)).toEqual(versions);
      expect(versions[versions.length - 1]).toBe(SCHEMA_VERSION);
    });

    it('adds the provenance columns to an install stamped below them', async () => {
      const step = MIGRATIONS.find(m => m.statements.some(stmt => stmt.includes('ln_api_url')));
      expect(step).toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        tx.execute(`ALTER TABLE ${TABLES.swapOrders} DROP COLUMN ln_api_url`);
        tx.execute(`ALTER TABLE ${TABLES.swapOrders} DROP COLUMN ln_provider_name`);
      });
      await expect(
        databaseService.query(`SELECT ln_api_url FROM ${TABLES.swapOrders}`),
      ).rejects.toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        for (const statement of step!.statements) tx.execute(statement);
      });
      await expect(
        databaseService.query(`SELECT ln_api_url, ln_provider_name FROM ${TABLES.swapOrders}`),
      ).resolves.toEqual([]);
    });

    it('adds the blinding data column to an install stamped below it', async () => {
      const step = MIGRATIONS.find(m => m.statements.some(stmt => stmt.includes('blinding_data')));
      expect(step).toBeDefined();

      await databaseService.mutate([TABLES.transactionMetadata], async tx => {
        tx.execute(`ALTER TABLE ${TABLES.transactionMetadata} DROP COLUMN blinding_data`);
      });
      await expect(
        databaseService.query(`SELECT blinding_data FROM ${TABLES.transactionMetadata}`),
      ).rejects.toBeDefined();

      await databaseService.mutate([TABLES.transactionMetadata], async tx => {
        for (const statement of step!.statements) tx.execute(statement);
      });
      await expect(
        databaseService.query(`SELECT blinding_data FROM ${TABLES.transactionMetadata}`),
      ).resolves.toEqual([]);
    });

    it('adds the promised lockup column to an install stamped below it', async () => {
      const step = MIGRATIONS.find(m =>
        m.statements.some(stmt => stmt.includes('ln_lockup_amount')),
      );
      expect(step).toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        tx.execute(`ALTER TABLE ${TABLES.swapOrders} DROP COLUMN ln_lockup_amount`);
      });
      await expect(
        databaseService.query(`SELECT ln_lockup_amount FROM ${TABLES.swapOrders}`),
      ).rejects.toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        for (const statement of step!.statements) tx.execute(statement);
      });
      await expect(
        databaseService.query(`SELECT ln_lockup_amount FROM ${TABLES.swapOrders}`),
      ).resolves.toEqual([]);
    });

    it('adds the stored claim column to an install stamped below it', async () => {
      const step = MIGRATIONS.find(m => m.statements.some(stmt => stmt.includes('claim_tx_hex')));
      expect(step).toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        tx.execute(`ALTER TABLE ${TABLES.swapOrders} DROP COLUMN claim_tx_hex`);
      });
      await expect(
        databaseService.query(`SELECT claim_tx_hex FROM ${TABLES.swapOrders}`),
      ).rejects.toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        for (const statement of step!.statements) tx.execute(statement);
      });
      await expect(
        databaseService.query(`SELECT claim_tx_hex FROM ${TABLES.swapOrders}`),
      ).resolves.toEqual([]);
    });

    it('creates gift card orders with their upsert key on an install stamped below them', async () => {
      const step = MIGRATIONS.find(m =>
        m.statements.some(stmt =>
          stmt.includes(`CREATE TABLE IF NOT EXISTS ${TABLES.giftCardOrders}`),
        ),
      );
      expect(step).toBeDefined();

      await databaseService.mutate([TABLES.giftCardOrders], async tx => {
        tx.execute(`DROP TABLE ${TABLES.giftCardOrders}`);
      });
      await expect(
        databaseService.query(`SELECT order_id FROM ${TABLES.giftCardOrders}`),
      ).rejects.toBeDefined();

      await databaseService.mutate([TABLES.giftCardOrders], async tx => {
        for (const statement of step!.statements) tx.execute(statement);
      });
      await expect(
        databaseService.query(`SELECT order_id, paid_at FROM ${TABLES.giftCardOrders}`),
      ).resolves.toEqual([]);
      await expect(
        databaseService.query(
          `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?`,
          [TABLES.giftCardOrders],
        ),
      ).resolves.toEqual([{ name: 'idx_gift_card_orders_order' }]);
    });

    it('recreates saved gift cards in the slim shape on an install with the snapshot columns', async () => {
      const step = MIGRATIONS.find(m =>
        m.statements.some(stmt => stmt.includes(`DROP TABLE IF EXISTS ${TABLES.savedGiftCards}`)),
      );
      expect(step).toBeDefined();

      await databaseService.mutate([TABLES.savedGiftCards], async tx => {
        tx.execute(`DROP TABLE ${TABLES.savedGiftCards}`);
        tx.execute(
          `CREATE TABLE ${TABLES.savedGiftCards} (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             wallet_id TEXT NOT NULL, provider TEXT NOT NULL, card_id TEXT NOT NULL,
             collection TEXT NOT NULL, name TEXT NOT NULL, price TEXT, image_url TEXT,
             created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
           )`,
        );
        tx.execute(
          `INSERT INTO ${TABLES.savedGiftCards}
             (wallet_id, provider, card_id, collection, name, created_at, updated_at)
           VALUES ('w1', 'tbc', 'amazon', 'Favorites', 'Amazon', 1, 1)`,
        );
      });

      await databaseService.mutate([TABLES.savedGiftCards], async tx => {
        for (const statement of step!.statements) tx.execute(statement);
      });

      await expect(
        databaseService.query(`SELECT wallet_id, provider, card_id FROM ${TABLES.savedGiftCards}`),
      ).resolves.toEqual([]);
      await expect(
        databaseService.query(`SELECT name FROM ${TABLES.savedGiftCards}`),
      ).rejects.toBeDefined();
    });

    it('stamps a fresh database at SCHEMA_VERSION with the current columns present', async () => {
      const rows = await databaseService.query('PRAGMA user_version');
      expect(rows[0]?.user_version).toBe(SCHEMA_VERSION);

      await expect(
        databaseService.query(`SELECT ln_api_url, ln_provider_name FROM ${TABLES.swapOrders}`),
      ).resolves.toEqual([]);
    });

    it('the recovery repair moves an invalid swap with an unresolved lockup into the refund sweep', async () => {
      // Found by content, not by version: a step's number shifts whenever main
      // lands a migration of its own first, and pinning one here turns a
      // renumbering into a failure that reads like a broken repair.
      const repair = MIGRATIONS.flatMap(step => step.statements).find(stmt =>
        stmt.includes('UPDATE swap_orders'),
      );
      expect(repair).toBeDefined();

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        insertSwapOrder(tx, 'locked-invalid');
        insertSwapOrder(tx, 'invalid-nothing-locked');
        insertSwapOrder(tx, 'invalid-already-refunded');
        tx.execute(
          `UPDATE ${TABLES.swapOrders}
              SET status = 'invalid', service_type = 'boltz', onchain_tx_hash = 'lockup'
            WHERE order_id = 'locked-invalid'`,
        );
        tx.execute(
          `UPDATE ${TABLES.swapOrders}
              SET status = 'invalid', service_type = 'boltz'
            WHERE order_id = 'invalid-nothing-locked'`,
        );
        tx.execute(
          `UPDATE ${TABLES.swapOrders}
              SET status = 'invalid', service_type = 'boltz',
                  onchain_tx_hash = 'lockup', refund_tx_hash = 'refund'
            WHERE order_id = 'invalid-already-refunded'`,
        );
      });

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        tx.execute(repair!);
      });

      const statuses = await databaseService.query(
        `SELECT order_id, status FROM ${TABLES.swapOrders} ORDER BY order_id`,
      );
      expect(statuses).toEqual([
        { order_id: 'invalid-already-refunded', status: 'invalid' },
        { order_id: 'invalid-nothing-locked', status: 'invalid' },
        { order_id: 'locked-invalid', status: 'failed' },
      ]);
    });

    it('reopens a completed Lightning receive that has no claim on record and leaves the rest', async () => {
      const repair = MIGRATIONS.flatMap(step => step.statements).find(stmt =>
        stmt.includes("status = 'claiming'"),
      );
      expect(repair).toBeDefined();

      const lightning =
        "swap_type = 'lightning_swap', service_type = 'boltz', status = 'completed'";
      await databaseService.mutate([TABLES.swapOrders], async tx => {
        for (const id of [
          'receive-unclaimed',
          'receive-claimed',
          'send',
          'receive-failed',
          'peg',
        ]) {
          insertSwapOrder(tx, id);
        }
        tx.execute(
          `UPDATE ${TABLES.swapOrders} SET ${lightning}, from_asset = 'lightning'
            WHERE order_id IN ('receive-unclaimed', 'receive-claimed', 'receive-failed')`,
        );
        tx.execute(
          `UPDATE ${TABLES.swapOrders} SET claim_tx_hash = 'claim'
            WHERE order_id = 'receive-claimed'`,
        );
        tx.execute(
          `UPDATE ${TABLES.swapOrders} SET status = 'failed' WHERE order_id = 'receive-failed'`,
        );
        tx.execute(
          `UPDATE ${TABLES.swapOrders} SET ${lightning}, to_asset = 'lightning'
            WHERE order_id = 'send'`,
        );
        tx.execute(`UPDATE ${TABLES.swapOrders} SET status = 'completed' WHERE order_id = 'peg'`);
      });

      await databaseService.mutate([TABLES.swapOrders], async tx => {
        tx.execute(repair!);
      });

      const statuses = await databaseService.query(
        `SELECT order_id, status FROM ${TABLES.swapOrders} ORDER BY order_id`,
      );
      expect(statuses).toEqual([
        { order_id: 'peg', status: 'completed' },
        { order_id: 'receive-claimed', status: 'completed' },
        { order_id: 'receive-failed', status: 'failed' },
        { order_id: 'receive-unclaimed', status: 'claiming' },
        { order_id: 'send', status: 'completed' },
      ]);
    });

    it('the Lightning repair restores the invoice amount on sends and leaves everything else', async () => {
      expect(MIGRATIONS.some(step => step.repair === repairLightningSendSettleAmounts)).toBe(true);

      const insertLightningRow = (
        tx: DbTransaction,
        orderId: string,
        fromAsset: string,
        invoice: string,
      ) => {
        insertSwapOrder(tx, orderId);
        tx.execute(
          `UPDATE ${TABLES.swapOrders}
            SET swap_type = 'lightning_swap', from_asset = ?, invoice = ?, settle_amount = '249350'
          WHERE order_id = ?`,
          [fromAsset, invoice, orderId],
        );
      };
      await databaseService.mutate([TABLES.swapOrders], async tx => {
        insertLightningRow(tx, 'send', 'lbtc', BOLT11_2500U.value);
        insertLightningRow(tx, 'receive', 'lightning', BOLT11_2500U.value);
        insertLightningRow(tx, 'send-undecodable', 'lbtc', MOCK_BOLT11_INVOICE);
      });

      await databaseService.mutate([TABLES.swapOrders], async tx =>
        repairLightningSendSettleAmounts(tx),
      );

      const amounts = await databaseService.query(
        `SELECT order_id, settle_amount FROM ${TABLES.swapOrders} ORDER BY order_id`,
      );
      expect(amounts).toEqual([
        { order_id: 'receive', settle_amount: '249350' },
        { order_id: 'send', settle_amount: '250000' },
        { order_id: 'send-undecodable', settle_amount: '249350' },
      ]);
    });
  });

  describe('emitter (pure, no DB)', () => {
    it('makeQuerySubscribable emits initially, re-emits on notify, and stops after unsubscribe', async () => {
      let counter = 0;
      const queryFn = jest.fn(async () => ++counter);
      const seen: number[] = [];

      const handle = makeQuerySubscribable(['plugin_sub_test'], queryFn).subscribe(value =>
        seen.push(value),
      );
      await flush();
      expect(seen).toEqual([1]); // initial emit

      tableChanges.notify('plugin_sub_test');
      await flush();
      expect(seen).toEqual([1, 2]); // re-emit on table change

      handle.unsubscribe();
      tableChanges.notify('plugin_sub_test');
      await flush();
      expect(seen).toEqual([1, 2]); // no emission after unsubscribe
      expect(queryFn).toHaveBeenCalledTimes(2);
    });

    it('drops a stale slow result that resolves after a newer one (run token)', async () => {
      const pending: Array<(value: string) => void> = [];
      const queryFn = (): Promise<string> =>
        new Promise<string>(resolve => {
          pending.push(resolve);
        });
      const seen: string[] = [];

      const handle = makeQuerySubscribable(['plugin_token_test'], queryFn).subscribe(value =>
        seen.push(value),
      );
      tableChanges.notify('plugin_token_test'); // second run starts while first is in flight
      expect(pending).toHaveLength(2);

      pending[1]('fresh'); // newer run resolves first
      await flush();
      expect(seen).toEqual(['fresh']);

      pending[0]('stale'); // older run resolves late — must be dropped
      await flush();
      expect(seen).toEqual(['fresh']);
      handle.unsubscribe();
    });

    it('a stale second detach() call does not detach newer subscribers', async () => {
      const cbA = jest.fn();
      const detachA = tableChanges.on('plugin_detach_test', cbA);
      detachA(); // drains the set → table key removed

      const cbB = jest.fn();
      const detachB = tableChanges.on('plugin_detach_test', cbB); // repopulates with a NEW set
      detachA(); // stale call — must not delete B's set

      tableChanges.notify('plugin_detach_test');
      expect(cbB).toHaveBeenCalledTimes(1);
      expect(cbA).not.toHaveBeenCalled();
      detachB();
    });
  });
});
