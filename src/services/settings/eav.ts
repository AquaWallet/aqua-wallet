/**
 * EAV (Entity-Attribute-Value) helpers shared by the settings services.
 *
 * `app_settings` and `wallet_settings` store each setting as a row
 * (`prop_name`/`prop_value`). AppSettingsService, WalletSettingsService, and
 * FeatureFlagsService (which stores its `feature_*`/`remote_override_*` rows
 * inside `app_settings`) all read/write through these helpers so all settings
 * SQL lives in one place.
 *
 * Writes go through `databaseService.mutate`, which runs them in a transaction
 * and notifies the touched table on commit so live `observe*` subscribers
 * re-query. Upserts are single `INSERT … ON CONFLICT DO UPDATE` statements
 * backed by each table's UNIQUE constraint.
 */

import { databaseService } from '../database';
import type { TableName } from '../database';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SettingsEav';

export interface EavRecord {
  propName: string;
  propValue: string;
}

export interface EavScope {
  column: string;
  value: string;
}

export interface EavEntry {
  propName: string;
  propValue: string;
}

export async function readEavRows(table: TableName, scope?: EavScope): Promise<EavRecord[]> {
  const where = scope ? ` WHERE ${scope.column} = ?` : '';
  const params = scope ? [scope.value] : undefined;
  const rows = await databaseService.query(
    `SELECT prop_name, prop_value FROM ${table}${where}`,
    params,
  );
  return rows.map(r => ({
    propName: String(r.prop_name),
    propValue: r.prop_value == null ? '' : String(r.prop_value),
  }));
}

/** Read a single EAV prop value, or null if the prop is unset. */
export async function readEavRow(
  table: TableName,
  scope: EavScope | null,
  propName: string,
): Promise<string | null> {
  const scopeClause = scope ? `${scope.column} = ? AND ` : '';
  const params = scope ? [scope.value, propName] : [propName];
  const rows = await databaseService.query(
    `SELECT prop_value FROM ${table} WHERE ${scopeClause}prop_name = ? LIMIT 1`,
    params,
  );
  if (rows.length === 0) return null;
  return rows[0].prop_value == null ? '' : String(rows[0].prop_value);
}

/**
 * Upsert one or more EAV rows in a single transaction. Each entry is a single
 * atomic `INSERT … ON CONFLICT DO UPDATE`, relying on the table's UNIQUE
 * constraint (`prop_name`, or `wallet_id, prop_name` when scoped) to enforce one
 * row per setting. `mutate` notifies the table once on commit.
 */
export async function upsertEavRows(
  table: TableName,
  scope: EavScope | null,
  entries: readonly EavEntry[],
): Promise<void> {
  if (entries.length === 0) return;

  await databaseService.mutate([table], async tx => {
    for (const { propName, propValue } of entries) {
      if (scope) {
        tx.execute(
          `INSERT INTO ${table} (${scope.column}, prop_name, prop_value) VALUES (?, ?, ?)
           ON CONFLICT(${scope.column}, prop_name) DO UPDATE SET prop_value = excluded.prop_value`,
          [scope.value, propName, propValue],
        );
      } else {
        tx.execute(
          `INSERT INTO ${table} (prop_name, prop_value) VALUES (?, ?)
           ON CONFLICT(prop_name) DO UPDATE SET prop_value = excluded.prop_value`,
          [propName, propValue],
        );
      }
    }
  });
}

export async function upsertEavRow(
  table: TableName,
  scope: EavScope | null,
  propName: string,
  propValue: string,
): Promise<void> {
  await upsertEavRows(table, scope, [{ propName, propValue }]);
}

/** Delete EAV rows for a prop (resets it to its default). */
export async function deleteEavRow(
  table: TableName,
  scope: EavScope | null,
  propName: string,
): Promise<void> {
  const scopeClause = scope ? `${scope.column} = ? AND ` : '';
  const params = scope ? [scope.value, propName] : [propName];
  await databaseService.mutate([table], async tx => {
    tx.execute(`DELETE FROM ${table} WHERE ${scopeClause}prop_name = ?`, params);
  });
  logger.debug(LOG_TAG, `Deleted ${propName} from ${table}`);
}
