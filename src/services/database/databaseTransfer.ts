/**
 * Database JSON Export / Import (replace-all)
 *
 * Symmetric transfer layer for the Debug Database screen:
 *  - `exportDatabaseAll()` reads every table into a flat, JSON-serialisable
 *    `{ [table]: row[] }` snapshot (tables whose read failed are omitted and
 *    reported separately). It performs no file IO — callers serialise and
 *    persist/share the snapshot.
 *  - `importDatabaseReplaceAll()` consumes such a snapshot (string) and replaces
 *    the data of every table present in it.
 *
 * Restores a device from a JSON dump produced by the Debug Database screen's
 * export. The importer is schema-driven: it derives each table's writable
 * columns at runtime via `PRAGMA table_info` (minus the `id` primary key), so it
 * stays in sync with the schema and silently drops any column the dump carries
 * that the live schema doesn't have.
 *
 * Two dump shapes are accepted:
 *  - Flat (current export):   `{ app_settings: [...], swap_orders: [...], ... }`
 *  - Envelope (legacy WatermelonDB export): `{ schemaVersion, tables: { ... }, ... }`
 *    whose rows additionally carry WatermelonDB-only columns (`id` as a TEXT
 *    random string, `_status`, `_changed`) — all dropped on import.
 *
 * Strategy: REPLACE-PRESENT. Tables present in the dump are wiped and
 * re-populated inside a single transaction (`databaseService.mutate`); it
 * commits atomically and notifies each touched table once on commit so reactive
 * subscribers re-query. Tables ABSENT from the dump (hand-trimmed file, or
 * omitted at export because their read failed) are left untouched — absence is
 * never treated as "empty". A failure outside per-row handling (e.g. the wipe)
 * still rolls the whole back.
 *
 * Per-row resilience: a single bad row never discards an otherwise valid dump.
 * A row missing a required (NOT NULL) column is skipped with a warning; the two
 * EAV settings tables upsert last-wins on duplicate keys (`ON CONFLICT`); and any
 * other insert error (constraint/type) is caught and skipped with a warning.
 */

import { databaseService, type DbTransaction, type SqlParam, type SqlRow } from './DatabaseService';
import { TABLES, type TableName } from './schema';
import { placeholders } from './rowMappers';
import { logger } from '../../utils/logger';

const LOG_TAG = 'DatabaseTransfer';

/** All transferable tables, in a stable order. */
const ALL_TABLES: readonly TableName[] = Object.values(TABLES);
const VALID_TABLE_SET = new Set<string>(ALL_TABLES);

/**
 * Flat snapshot of table rows — the export/import payload shape. A table whose
 * read failed at export is ABSENT (never an empty array — that would be
 * indistinguishable from a genuinely empty table and would wipe it on import).
 */
export type DatabaseSnapshot = Partial<Record<TableName, SqlRow[]>>;

/** `exportDatabaseAll()` result: the serialisable snapshot + what couldn't be read. */
export interface ExportResult {
  snapshot: DatabaseSnapshot;
  /** Tables whose SELECT failed — omitted from `snapshot`, so importing it leaves them untouched. */
  failedTables: TableName[];
}

/**
 * Read every table into a flat snapshot (`{ [table]: rawRow[] }`), preserving
 * ALL_TABLES order. Raw SQLite rows are returned verbatim (including the `id`
 * primary key), which keeps the export storage-faithful; `importDatabaseReplaceAll`
 * drops `id` on the way back in.
 *
 * Per-table isolation: one unreadable table doesn't abort the whole export — it
 * is omitted from the snapshot and listed in `failedTables` (callers surface it).
 *
 * Table names come only from the TABLES constant, so the `SELECT *` interpolation
 * is injection-safe. Throws if the database is not ready.
 */
export async function exportDatabaseAll(): Promise<ExportResult> {
  if (!databaseService.isReady()) {
    throw new Error('Database is not ready.');
  }
  const settled = await Promise.allSettled(
    ALL_TABLES.map(table => databaseService.query(`SELECT * FROM ${table}`)),
  );
  const snapshot: DatabaseSnapshot = {};
  const failedTables: TableName[] = [];
  ALL_TABLES.forEach((table, i) => {
    const result = settled[i];
    if (result.status === 'fulfilled') {
      snapshot[table] = result.value;
    } else {
      failedTables.push(table);
      logger.error(LOG_TAG, `Failed to read table ${table} for export`, result.reason);
    }
  });
  const total = Object.values(snapshot).reduce((n, rows) => n + (rows?.length ?? 0), 0);
  logger.log(LOG_TAG, `Exported ${total} rows`, { failedTables });
  return { snapshot, failedTables };
}

/** WatermelonDB / surrogate-key columns that never exist in the live schema. */
const ALWAYS_DROP_COLUMNS = new Set(['id', '_status', '_changed']);

export interface ImportTableResult {
  table: TableName;
  inserted: number;
  /** Rows dropped: missing a NOT NULL column, empty, or a failed insert. */
  skipped: number;
}

export interface ImportResult {
  tables: ImportTableResult[];
  /** Unknown table keys, skipped-row reasons, and value coercions. */
  warnings: string[];
  totalInserted: number;
}

/** Column metadata as returned by `PRAGMA table_info`. */
interface ColumnInfo {
  /** Writable column names (excludes the `id` primary key). */
  writable: Set<string>;
  /** Columns declared NOT NULL (and not the primary key). */
  notNull: Set<string>;
}

/**
 * Parse a JSON dump and normalize to `{ [tableName]: row[] }`, accepting both
 * the flat and the `{ tables: {...} }` envelope shapes. Only known tables are
 * kept; unknown keys and non-array values are recorded as warnings. A table
 * absent from the dump is absent from `byTable` — the importer leaves it
 * untouched rather than treating it as empty.
 *
 * Throws `Error('Malformed JSON file')` if the text isn't a JSON object.
 */
export function normalizeImportPayload(json: string): {
  byTable: Partial<Record<TableName, SqlRow[]>>;
  warnings: string[];
} {
  const warnings: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Malformed JSON file');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Malformed JSON file');
  }

  // Envelope (`{ tables: {...} }`) vs flat (`{ app_settings: [...] }`).
  const root = parsed as Record<string, unknown>;
  const maybeTables = root.tables;
  const source: Record<string, unknown> =
    typeof maybeTables === 'object' && maybeTables !== null && !Array.isArray(maybeTables)
      ? (maybeTables as Record<string, unknown>)
      : root;

  const byTable: Partial<Record<TableName, SqlRow[]>> = {};

  for (const [key, value] of Object.entries(source)) {
    if (!VALID_TABLE_SET.has(key)) {
      // In envelope mode the metadata keys (schemaVersion, exportedAt, …) live
      // alongside `tables`, so only warn for keys that look like table data.
      if (source === root && (key === 'tables' || !Array.isArray(value))) continue;
      warnings.push(`Ignored unknown table "${key}".`);
      continue;
    }
    if (!Array.isArray(value)) {
      warnings.push(`Ignored table "${key}": expected an array of rows.`);
      continue;
    }
    byTable[key as TableName] = value as SqlRow[];
  }

  return { byTable, warnings };
}

/** Read a table's writable / NOT NULL column sets from `PRAGMA table_info`. */
function readColumnInfo(tx: DbTransaction, table: TableName): ColumnInfo {
  const rows = tx.execute(`PRAGMA table_info(${table})`);
  const writable = new Set<string>();
  const notNull = new Set<string>();
  for (const row of rows) {
    const name = String(row.name);
    const isPk = Number(row.pk) > 0;
    // The autoincrement `id` is owned by SQLite — never written on import.
    if (isPk) continue;
    writable.add(name);
    if (Number(row.notnull) === 1) notNull.add(name);
  }
  return { writable, notNull };
}

/** Coerce a raw JSON value to a SQLite-storable param, or `undefined` to omit. */
function toSqlParam(value: unknown): SqlParam | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  // Arrays/objects (none expected today; peg_status_json is already a string).
  return JSON.stringify(value);
}

/**
 * Filter a dump row to the table's writable columns, dropping id/_status/
 * _changed and any unknown column, and coercing values to SqlParam. Returns the
 * column→value map plus any required (NOT NULL) columns the row is missing.
 */
function filterRow(
  row: SqlRow,
  info: ColumnInfo,
): { values: Record<string, SqlParam>; missingNotNull: string[] } {
  const values: Record<string, SqlParam> = {};
  for (const [col, raw] of Object.entries(row)) {
    if (ALWAYS_DROP_COLUMNS.has(col) || !info.writable.has(col)) continue;
    const coerced = toSqlParam(raw);
    if (coerced === undefined) continue; // treat missing as absent (use default/null)
    values[col] = coerced;
  }
  const missingNotNull = [...info.notNull].filter(col => values[col] == null);
  return { values, missingNotNull };
}

/**
 * Natural (UNIQUE) key per table, used for last-wins upsert on import. Every
 * table enforces uniqueness — the EAV settings tables on their prop keys,
 * swap_orders on order_id, transaction_metadata on (tx_hash, wallet_id) — so a
 * dump carrying duplicate keys (e.g. a legacy/Flutter export from a schema that
 * never enforced it) upserts the latest value instead of throwing a constraint
 * error.
 */
const UPSERT_KEYS: Partial<Record<TableName, readonly string[]>> = {
  [TABLES.appSettings]: ['prop_name'],
  [TABLES.walletSettings]: ['wallet_id', 'prop_name'],
  [TABLES.swapOrders]: ['order_id'],
  [TABLES.transactionMetadata]: ['tx_hash', 'wallet_id'],
  [TABLES.savedGiftCards]: ['wallet_id', 'provider', 'card_id'],
  [TABLES.giftCardOrders]: ['wallet_id', 'provider', 'order_id'],
};

/**
 * Build the INSERT for `cols`, adding an `ON CONFLICT … DO UPDATE` (last-wins)
 * clause for tables with a natural key so duplicate keys in the dump merge
 * rather than abort. Column names come only from PRAGMA → injection-safe.
 */
function buildInsertSql(table: TableName, cols: string[]): string {
  const base = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders(cols.length)})`;
  const conflictKey = UPSERT_KEYS[table];
  if (!conflictKey) return base;
  const updatable = cols.filter(col => !conflictKey.includes(col));
  const onConflict = updatable.length
    ? `ON CONFLICT(${conflictKey.join(', ')}) DO UPDATE SET ${updatable
        .map(col => `${col} = excluded.${col}`)
        .join(', ')}`
    : `ON CONFLICT(${conflictKey.join(', ')}) DO NOTHING`;
  return `${base} ${onConflict}`;
}

/**
 * Wipe the tables present in the dump and bulk-insert their rows inside one
 * transaction; tables absent from the dump are left untouched (warned, not
 * wiped). Returns per-table counts and warnings. Throws on malformed JSON or a
 * dump with no known tables (before any write), or if the database isn't ready.
 */
export async function importDatabaseReplaceAll(json: string): Promise<ImportResult> {
  if (!databaseService.isReady()) {
    throw new Error('Database is not ready.');
  }

  const { byTable, warnings } = normalizeImportPayload(json);

  const presentTables = ALL_TABLES.filter(t => byTable[t] !== undefined);
  if (presentTables.length === 0) {
    throw new Error('No importable tables in the file.');
  }
  for (const table of ALL_TABLES) {
    if (byTable[table] === undefined) {
      warnings.push(`Table "${table}" is not in the dump — left untouched.`);
    }
  }

  // Accumulators populated inside the (void-returning) mutate callback.
  const counts = new Map<TableName, ImportTableResult>(
    presentTables.map(t => [t, { table: t, inserted: 0, skipped: 0 }]),
  );

  await databaseService.mutate(presentTables, async tx => {
    // Wipe the tables being replaced first (no FKs between these tables).
    for (const table of presentTables) {
      tx.execute(`DELETE FROM ${table}`);
    }

    for (const table of presentTables) {
      const info = readColumnInfo(tx, table);
      const result = counts.get(table)!;

      for (const row of byTable[table] ?? []) {
        if (typeof row !== 'object' || row === null || Array.isArray(row)) {
          result.skipped += 1;
          warnings.push(`Skipped a non-object ${table} row.`);
          continue;
        }
        const { values, missingNotNull } = filterRow(row, info);
        if (missingNotNull.length > 0) {
          result.skipped += 1;
          warnings.push(`Skipped a ${table} row missing: ${missingNotNull.join(', ')}.`);
          continue;
        }
        const cols = Object.keys(values);
        if (cols.length === 0) {
          result.skipped += 1;
          warnings.push(`Skipped an empty ${table} row.`);
          continue;
        }
        try {
          tx.execute(
            buildInsertSql(table, cols),
            cols.map(c => values[c]),
          );
          result.inserted += 1;
        } catch (error) {
          // One bad row (constraint/type error) shouldn't discard the whole
          // dump; skip it with a warning and keep importing. Duplicate-key
          // conflicts on the settings tables are absorbed by the ON CONFLICT
          // clause above and never reach here.
          result.skipped += 1;
          const detail = error instanceof Error ? error.message : String(error);
          warnings.push(`Skipped a ${table} row: ${detail}.`);
        }
      }
    }
  });

  const tables = presentTables.map(t => counts.get(t)!);
  const totalInserted = tables.reduce((sum, t) => sum + t.inserted, 0);
  logger.log(LOG_TAG, `Import complete: ${totalInserted} rows inserted`, { tables, warnings });

  return { tables, warnings, totalInserted };
}
