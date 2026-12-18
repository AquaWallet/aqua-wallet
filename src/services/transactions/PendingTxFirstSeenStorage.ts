import { databaseService, TABLES, type SqlRow } from '../database';
import { logger } from '../../utils/logger';

const LOG_TAG = 'PendingTxFirstSeen';

const TABLE = TABLES.pendingTxFirstSeen;

// A failed fetch also returns an empty list, so an unlisted tx's row waits for mempool expiry.
const UNLISTED_EXPIRY_MS = 14 * 24 * 60 * 60 * 1000;

export interface PendingTxSnapshot {
  pending: ReadonlyMap<string, number>;
  confirmed: ReadonlySet<string>;
}

class PendingTxFirstSeenStorage {
  async sync(
    walletId: string,
    { pending, confirmed }: PendingTxSnapshot,
    now: number = Date.now(),
  ): Promise<Map<string, number>> {
    const stored = await this.read(walletId);

    const toInsert = [...pending].filter(([txHash]) => !stored.has(txHash));
    const toDelete = [...stored]
      .filter(
        ([txHash, firstSeenAt]) =>
          !pending.has(txHash) && (confirmed.has(txHash) || firstSeenAt < now - UNLISTED_EXPIRY_MS),
      )
      .map(([txHash]) => txHash);

    if (toInsert.length === 0 && toDelete.length === 0) return stored;

    let result = stored;
    await databaseService.mutate([TABLE], async tx => {
      for (const [txHash, firstSeenAt] of toInsert) {
        tx.execute(
          `INSERT OR IGNORE INTO ${TABLE} (wallet_id, tx_hash, first_seen_at) VALUES (?, ?, ?)`,
          [walletId, txHash, firstSeenAt],
        );
      }
      for (const txHash of toDelete) {
        tx.execute(`DELETE FROM ${TABLE} WHERE wallet_id = ? AND tx_hash = ?`, [walletId, txHash]);
      }
      result = toFirstSeenMap(
        tx.execute(`SELECT tx_hash, first_seen_at FROM ${TABLE} WHERE wallet_id = ?`, [walletId]),
      );
    });
    logger.debug(LOG_TAG, `+${toInsert.length} -${toDelete.length} (${result.size} pending)`);
    return result;
  }

  async replaceTxHash(walletId: string, oldTxHash: string, newTxHash: string): Promise<void> {
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`UPDATE OR IGNORE ${TABLE} SET tx_hash = ? WHERE wallet_id = ? AND tx_hash = ?`, [
        newTxHash,
        walletId,
        oldTxHash,
      ]);
    });
  }

  private async read(walletId: string): Promise<Map<string, number>> {
    return toFirstSeenMap(
      await databaseService.query(
        `SELECT tx_hash, first_seen_at FROM ${TABLE} WHERE wallet_id = ?`,
        [walletId],
      ),
    );
  }
}

function toFirstSeenMap(rows: readonly SqlRow[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (typeof row.tx_hash === 'string') map.set(row.tx_hash, Number(row.first_seen_at));
  }
  return map;
}

export const pendingTxFirstSeenStorage = new PendingTxFirstSeenStorage();
