import {
  databaseService,
  buildUpsert,
  makeQuerySubscribable,
  type SqlParam,
} from '../../../src/services/database';
import type { PluginDatabaseAPI, PluginQueryOptions } from '../../../src/plugins/PluginContext';

function whereClause(where?: Record<string, SqlParam>): { sql: string; params: SqlParam[] } {
  const cols = where ? Object.keys(where) : [];
  return {
    sql: cols.length ? ` WHERE ${cols.map(c => `${c} = ?`).join(' AND ')}` : '',
    params: cols.map(c => (where as Record<string, SqlParam>)[c]),
  };
}

function selectSql(
  table: string,
  options?: PluginQueryOptions,
): { sql: string; params: SqlParam[] } {
  const where = whereClause(options?.where);
  let sql = `SELECT * FROM ${table}${where.sql}`;
  const params: SqlParam[] = [...where.params];
  if (options?.orderBy) {
    sql += ` ORDER BY ${options.orderBy.column} ${
      options.orderBy.direction === 'DESC' ? 'DESC' : 'ASC'
    }`;
  }
  if (options?.limit != null) {
    sql += ' LIMIT ?';
    params.push(Number(options.limit));
  }
  return { sql, params };
}

export const pluginDatabase: PluginDatabaseAPI = {
  select(table, options) {
    const { sql, params } = selectSql(table, options);
    return databaseService.query(sql, params);
  },
  upsert(table, cols, keyColumns) {
    const { sql, params } = buildUpsert(table, cols, keyColumns, Date.now());
    return databaseService.mutate([table], async tx => {
      tx.execute(sql, params);
    });
  },
  remove(table, where) {
    const w = whereClause(where);
    if (!w.sql) throw new Error('remove() requires at least one filter.');
    return databaseService.mutate([table], async tx => {
      tx.execute(`DELETE FROM ${table}${w.sql}`, w.params);
    });
  },
  observe(table, transform, options) {
    return makeQuerySubscribable([table], async () => {
      const { sql, params } = selectSql(table, options);
      return transform(await databaseService.query(sql, params));
    });
  },
};
