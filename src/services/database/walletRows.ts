import { databaseService } from './DatabaseService';
import { SQL_IDENTIFIER } from './schema';
import { logger } from '../../utils/logger';

const LOG_TAG = 'WalletRows';

const WALLET_ID_COLUMN = 'wallet_id';

/** Having a `wallet_id` column is the contract — a new core or plugin table registers nowhere. */
async function findWalletScopedTables(): Promise<string[]> {
  const tables = await databaseService.query(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
  );

  const scoped: string[] = [];
  for (const row of tables) {
    const name = row.name;
    if (typeof name !== 'string' || !SQL_IDENTIFIER.test(name)) continue;
    const columns = await databaseService.query(`PRAGMA table_info(${name})`);
    if (columns.some(column => column.name === WALLET_ID_COLUMN)) scoped.push(name);
  }
  return scoped;
}

/**
 * One transaction, so a failure can't leave the wallet half-deleted. Throws rather than
 * swallowing — the Boltz key cleanup gates on this having really happened.
 */
export async function deleteAllRowsForWallet(walletId: string): Promise<void> {
  const tables = await findWalletScopedTables();
  if (tables.length === 0) return;

  await databaseService.mutate(tables, async tx => {
    for (const table of tables) {
      tx.execute(`DELETE FROM ${table} WHERE ${WALLET_ID_COLUMN} = ?`, [walletId]);
    }
  });

  logger.log(LOG_TAG, `Purged wallet ${walletId} from: ${tables.join(', ')}`);
}
