import { open } from 'react-native-nitro-sqlite';
import type {
  NitroSQLiteConnection,
  QueryResultRow,
  Transaction as NitroTransaction,
} from 'react-native-nitro-sqlite';
import { logger } from '../../utils/logger';
import { CREATE_STATEMENTS, SCHEMA_VERSION, TABLES, type WritableTableName } from './schema';
import { MIGRATIONS } from './migrations';
import { tableChanges } from './emitter';
import { pluginRegistry } from '../../plugins/PluginRegistry';

const LOG_TAG = 'DatabaseService';

const DB_NAME = 'aqua.sqlite';

/**
 * SQL parameter type accepted by `query`/`mutate` queries. A safe subset of
 * nitro-sqlite's `SQLiteValue` — our schema only stores TEXT/INTEGER, so values
 * are always string | number | null.
 */
export type SqlParam = string | number | null;

export type SqlRow = QueryResultRow;

export interface DbTransaction {
  execute(sql: string, params?: SqlParam[]): SqlRow[];
}

const toDbTransaction = (nativeTx: NitroTransaction): DbTransaction => ({
  execute: (sql, params) => nativeTx.execute(sql, params).results,
});

export enum DatabaseState {
  Uninitialized = 'uninitialized',
  Initializing = 'initializing',
  Ready = 'ready',
  Error = 'error',
}

/**
 * Database Service (Singleton).
 *
 * Owns the nitro-sqlite connection, schema creation, and the migration runner.
 * Exposes a thin SQL API — `query` (reads) and `mutate` (writes) — the storage
 * services build on; `mutate` also drives reactivity via `tableChanges.notify`
 * (see `emitter.ts`).
 *
 * The native handle is intentionally NOT exposed — all access goes through this
 * service so write/read paths stay consistent.
 */

class DatabaseService {
  private static instance: DatabaseService;
  private state: DatabaseState = DatabaseState.Uninitialized;
  private db: NitroSQLiteConnection | null = null;
  private initPromise: Promise<void> | null = null;

  private constructor() {}

  public static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  public getState(): DatabaseState {
    return this.state;
  }

  public isReady(): boolean {
    return this.state === DatabaseState.Ready;
  }

  async initialize(): Promise<void> {
    if (this.state === DatabaseState.Ready) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.doInitialize();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async doInitialize(): Promise<void> {
    this.state = DatabaseState.Initializing;
    try {
      this.db = open({ name: DB_NAME });
      // Connection config WatermelonDB applied on every open. WAL keeps commit
      // fsyncs off the write path (which runs synchronously on the JS thread);
      // busy_timeout waits out concurrent access instead of failing SQLITE_BUSY.
      this.db.execute('PRAGMA journal_mode = WAL');
      this.db.execute('PRAGMA busy_timeout = 5000');
      await this.runMigrations();
      await this.applyPluginSchema();
      this.state = DatabaseState.Ready;
      logger.log(LOG_TAG, `✓ Database ready (${DB_NAME}, schema v${SCHEMA_VERSION})`);
    } catch (error) {
      this.state = DatabaseState.Error;
      // Release the native handle and nitro's per-name queue registration —
      // otherwise every initialize() retry throws "Database … is already open"
      // and recovery is impossible until the process restarts.
      try {
        this.db?.close();
      } catch (closeError) {
        logger.warn(LOG_TAG, 'Failed to close database after init failure', closeError);
      }
      this.db = null;
      logger.error(LOG_TAG, 'Failed to initialize database', error);
      throw error;
    }
  }

  /**
   * Create every registered plugin's tables. Idempotent (`CREATE … IF NOT
   * EXISTS`) and run on EVERY init regardless of `user_version`, so plugin
   * tables exist on fresh installs, upgraded installs, and installs where a
   * plugin ships in a later app version. Plugin DDL is namespaced and validated
   * by `PluginRegistry` (`plugin_{id}_` prefix + collision checks).
   */
  private async applyPluginSchema(): Promise<void> {
    const statements = pluginRegistry.getAllPluginCreateStatements();
    if (statements.length === 0) return;
    await this.requireDb().transaction(async tx => {
      for (const stmt of statements) tx.execute(stmt);
    });
    logger.log(LOG_TAG, `Applied ${statements.length} plugin DDL statement(s)`);
  }

  private async runMigrations(): Promise<void> {
    const db = this.requireDb();
    const current = this.readUserVersion();

    if (current === 0) {
      await db.transaction(async tx => {
        for (const stmt of CREATE_STATEMENTS) tx.execute(stmt);
        tx.execute(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      });
      logger.log(LOG_TAG, `Created schema at v${SCHEMA_VERSION}`);
      return;
    }

    if (current < SCHEMA_VERSION) {
      // Apply in ascending target-version order regardless of array authoring order.
      const steps = [...MIGRATIONS].sort((a, b) => a.toVersion - b.toVersion);
      for (const step of steps) {
        if (step.toVersion <= current) continue;
        await db.transaction(async nativeTx => {
          const tx = toDbTransaction(nativeTx);
          for (const stmt of step.statements) tx.execute(stmt);
          step.repair?.(tx);
          tx.execute(`PRAGMA user_version = ${step.toVersion}`);
        });
        logger.log(LOG_TAG, `Migrated to v${step.toVersion}`);
      }
    } else if (current > SCHEMA_VERSION) {
      // The DB was written by a newer build (e.g. a beta downgrade). Forward-only
      // migrations can't roll it back — run against the existing schema and warn
      // so the mismatch is diagnosable rather than silent.
      logger.warn(
        LOG_TAG,
        `DB user_version (${current}) is newer than SCHEMA_VERSION (${SCHEMA_VERSION}); ` +
          'likely a downgraded build — proceeding without migration.',
      );
    }
  }

  /**
   * Drop the core tables and rebuild the schema from scratch (resets user_version).
   * Only core `TABLES` are dropped — plugin-owned `plugin_*` tables are left intact.
   * Wipes all core DB-backed data (settings, swap orders, tx metadata); the wallet is
   * unaffected (mnemonic/PIN live in SecureStorage). Notifies every core table so
   * reactive subscribers re-query the fresh state. Dev/experimental use only.
   */
  async recreateDatabase(): Promise<void> {
    const db = this.requireDb();
    const tables = Object.values(TABLES);
    await db.transaction(async tx => {
      for (const table of tables) tx.execute(`DROP TABLE IF EXISTS ${table}`);
      for (const stmt of CREATE_STATEMENTS) tx.execute(stmt);
      tx.execute(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
    for (const table of tables) tableChanges.notify(table);
    logger.log(LOG_TAG, 'Database recreated from scratch');
  }

  /** Read the current `PRAGMA user_version` (0 on a fresh DB). */
  private readUserVersion(): number {
    const rows = this.requireDb().execute('PRAGMA user_version').results;
    const value = rows[0]?.user_version;
    return typeof value === 'number' ? value : 0;
  }

  /**
   * READ path. Run a query off the JS thread and return its rows. This path is
   * intentionally unqueued (fast) and therefore eventually-consistent: a read
   * issued mid-transaction may observe pre-commit state. That's fine here —
   * reactive subscribers re-run on the post-commit `notify`, so the UI
   * converges. NEVER mutate through `query`; all writes go through `mutate`.
   *
   * Throws if the database is not ready (callers should guard with `isReady()`
   * where defaults are preferable to throwing).
   */
  async query(sql: string, params?: SqlParam[]): Promise<SqlRow[]> {
    const res = await this.requireDb().executeAsync(sql, params);
    return res.results;
  }

  /**
   * WRITE path — the sole public entry point for mutations. Runs `fn` inside a
   * transaction (serialized via nitro-sqlite's per-DB queue; auto-commit on
   * success, rollback on throw), then emits a change notification for each of
   * `tables` so reactive subscribers re-run.
   *
   * Declaring `tables` is mandatory: callers cannot write without stating what
   * they touched, which keeps reactivity from silently desyncing. Reads inside
   * the callback are synchronous (`tx.execute`).
   *
   * NEVER call `mutate()` from inside the callback: the whole transaction
   * occupies nitro-sqlite's per-DB queue slot, so a nested call queues behind
   * the transaction it is inside of and deadlocks the write queue permanently.
   * Use `tx.execute` for everything inside the callback.
   */
  async mutate(
    tables: readonly WritableTableName[],
    fn: (tx: DbTransaction) => Promise<void>,
  ): Promise<void> {
    await this.requireDb().transaction(async nativeTx => {
      await fn(toDbTransaction(nativeTx));
    });
    // Reached only after a successful commit — the native transaction rejects
    // (and rolls back) on throw, so a failed write never notifies.
    for (const table of tables) tableChanges.notify(table);
  }

  private requireDb(): NitroSQLiteConnection {
    if (!this.db) {
      throw new Error('Database not initialized — call initialize() first');
    }
    return this.db;
  }
}

export const databaseService = DatabaseService.getInstance();
