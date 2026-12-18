/**
 * Jest mock for `react-native-nitro-sqlite`, backed by Node's built-in
 * `node:sqlite` so tests run REAL SQL against an in-memory database instead of
 * stubbing every call. Mirrors the slice of the nitro API our DatabaseService
 * uses: `open`, `connection.execute`/`executeAsync` (returning `{ results }`),
 * `connection.transaction` (BEGIN/COMMIT/ROLLBACK), and `close`.
 *
 * Isolation: DBs are keyed by name; tests reset via `jest.resetModules()` (which
 * re-requires this module fresh) or the exported `__resetAll()`.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS jest manual mock
const { DatabaseSync } = require('node:sqlite');

/** name -> DatabaseSync(':memory:') */
const dbs = new Map();

/** Run one statement and shape the result like nitro's QueryResult. */
function run(db, sql, params) {
  // `.all()` works for every statement kind: SELECT/PRAGMA-read return rows,
  // INSERT/UPDATE/DELETE/DDL/BEGIN/COMMIT return []. node:sqlite rejects an
  // `undefined` bound param, and our layer never passes one, so spread `?? []`.
  const results = db.prepare(sql).all(...(params ?? []));
  return { results, rowsAffected: undefined, insertId: undefined };
}

function makeConnection(name) {
  const db = new DatabaseSync(':memory:');

  // Serialize transactions per connection, like nitro's per-DB queue — so
  // overlapping mutate() calls run one at a time instead of nesting BEGINs.
  let queue = Promise.resolve();

  const runTransaction = async cb => {
    db.exec('BEGIN');
    try {
      const tx = {
        execute: (sql, params) => run(db, sql, params),
        executeAsync: async (sql, params) => run(db, sql, params),
        commit: () => ({ rowsAffected: undefined }),
        rollback: () => ({ rowsAffected: undefined }),
      };
      const result = await cb(tx);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const connection = {
    execute: (sql, params) => run(db, sql, params),
    executeAsync: async (sql, params) => run(db, sql, params),
    transaction: cb => {
      const result = queue.then(() => runTransaction(cb));
      // Keep the queue alive even if this transaction rejects.
      queue = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    close: () => {
      db.close();
      dbs.delete(name);
    },
  };
  return connection;
}

function open(options) {
  const name = options && options.name ? options.name : ':memory:';
  let connection = dbs.get(name);
  if (!connection) {
    connection = makeConnection(name);
    dbs.set(name, connection);
  }
  return connection;
}

/** Close every open DB (belt-and-suspenders for cross-test isolation). */
function __resetAll() {
  for (const connection of dbs.values()) {
    try {
      connection.close();
    } catch {
      // already closed
    }
  }
  dbs.clear();
}

module.exports = { open, __resetAll };
