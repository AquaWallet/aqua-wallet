/**
 * Persists per-transaction metadata to the `transaction_metadata` SQLite table
 * (nitro-sqlite): data GDK does not provide — exchange rate at execution, user
 * notes, type classification, swap-order link.
 *
 * Amounts/rates are stored as opaque strings — no unit conversion happens here.
 */

import {
  databaseService,
  makeQuerySubscribable,
  rowToTransactionMetadata,
  transactionMetadataToColumns,
  buildUpsert,
  insertIfAbsent,
  placeholders,
  TABLES,
  type Subscribable,
  type SqlParam,
  type SqlRow,
} from '../database';
import { TransactionMetadata } from '../database/models/TransactionMetadata';
import { TransactionMetadataType } from './types';
import type {
  TransactionMetadataInput,
  ImportedTransactionMetadata,
  SetNoteCreateContext,
} from './types';
import { logger } from '../../utils/logger';

const LOG_TAG = 'TxMetadataStorage';

const TABLE = TABLES.transactionMetadata;

/**
 * What `incoming` can add to `stored` without changing anything it holds. An empty string is a
 * value (a note the user cleared), so only a missing field is filled. The fiat rate and its
 * currency are one value: they are filled together, only when `stored` holds neither and
 * `incoming` has both.
 */
function missingFields(
  stored: TransactionMetadata,
  incoming: TransactionMetadataInput,
): Partial<TransactionMetadataInput> {
  const fill: Partial<TransactionMetadataInput> = {};
  if (stored.note === undefined && incoming.note !== undefined) fill.note = incoming.note;
  if (stored.receiveAddress === undefined && incoming.receiveAddress !== undefined) {
    fill.receiveAddress = incoming.receiveAddress;
  }
  if (stored.blindingData === undefined && incoming.blindingData !== undefined) {
    fill.blindingData = incoming.blindingData;
  }
  const storedFiatEmpty =
    stored.fiatRateAtExecution === undefined && stored.currencyAtExecution === undefined;
  const incomingFiatComplete =
    incoming.fiatRateAtExecution !== undefined && incoming.currencyAtExecution !== undefined;
  if (storedFiatEmpty && incomingFiatComplete) {
    fill.fiatRateAtExecution = incoming.fiatRateAtExecution;
    fill.currencyAtExecution = incoming.currencyAtExecution;
  }
  return fill;
}

class TransactionMetadataStorageService {
  // ─── Create/Update ──────────────────────────────────────────────────

  /**
   * Save transaction metadata (create or update). If a record with the same
   * txHash + walletId exists it is updated (only the provided fields, preserving
   * the rest); otherwise a new record is created.
   */
  async save(input: TransactionMetadataInput): Promise<TransactionMetadata> {
    // Atomic upsert keyed by (tx_hash, wallet_id) (UNIQUE): one statement, no
    // read-then-write, so concurrent saves for the same tx can't duplicate.
    logger.debug(LOG_TAG, `Saving metadata: txHash=${input.txHash}, type=${input.txType}`);
    const { sql, params } = buildUpsert(
      TABLE,
      transactionMetadataToColumns(input),
      ['tx_hash', 'wallet_id'],
      Date.now(),
    );

    // Read back inside the same transaction: sees the just-upserted row, can't
    // race other writers, and a miss rolls the write back instead of reporting
    // a false persist failure after a successful commit.
    let savedRow: SqlRow | undefined;
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(sql, params);
      [savedRow] = tx.execute(
        `SELECT * FROM ${TABLE} WHERE tx_hash = ? AND wallet_id = ? LIMIT 1`,
        [input.txHash, input.walletId],
      );
      if (!savedRow) throw new Error(`Failed to persist transaction metadata: ${input.txHash}`);
    });
    if (!savedRow) throw new Error(`Failed to persist transaction metadata: ${input.txHash}`);
    return rowToTransactionMetadata(savedRow);
  }

  /**
   * In one transaction: a record whose (tx hash, wallet) the table lacks is inserted with its own
   * timestamps; a record it holds keeps every value, and only the fields it lacks are filled.
   */
  async mergeMissing(
    records: readonly ImportedTransactionMetadata[],
  ): Promise<{ inserted: number; filled: number; unchanged: number }> {
    const result = { inserted: 0, filled: 0, unchanged: 0 };
    if (records.length === 0) return result;
    await databaseService.mutate([TABLE], async tx => {
      for (const { createdAt, updatedAt, ...record } of records) {
        const [row] = tx.execute(
          `SELECT * FROM ${TABLE} WHERE tx_hash = ? AND wallet_id = ? LIMIT 1`,
          [record.txHash, record.walletId],
        );
        if (!row) {
          const cols = {
            ...transactionMetadataToColumns(record),
            created_at: createdAt,
            updated_at: updatedAt,
          };
          insertIfAbsent(tx, TABLE, cols, ['tx_hash', 'wallet_id']);
          result.inserted++;
          continue;
        }
        const fill = missingFields(rowToTransactionMetadata(row), record);
        if (Object.keys(fill).length === 0) {
          result.unchanged++;
          continue;
        }
        const cols: Record<string, SqlParam> = {
          ...transactionMetadataToColumns(fill),
          updated_at: Date.now(),
        };
        tx.execute(
          `UPDATE ${TABLE} SET ${Object.keys(cols)
            .map(col => `${col} = ?`)
            .join(', ')} WHERE tx_hash = ? AND wallet_id = ?`,
          [...Object.values(cols), record.txHash, record.walletId],
        );
        result.filled++;
      }
    });
    return result;
  }

  // ─── Notes ──────────────────────────────────────────────────────────

  /**
   * Set or update a user note on a transaction.
   *
   * If metadata exists, updates the note directly. If it doesn't and
   * `createContext` is provided, creates a minimal record first (find-or-create).
   * If neither — returns false.
   */
  async setNote(
    txHash: string,
    walletId: string,
    note: string,
    createContext?: SetNoteCreateContext,
  ): Promise<boolean> {
    logger.debug(
      LOG_TAG,
      `setNote called: txHash=${txHash}, walletId=${walletId}, hasCreateContext=${!!createContext}`,
    );
    const existing = await this.getByTxHash(txHash, walletId);

    if (existing) {
      logger.debug(LOG_TAG, `Updating note on existing metadata: txHash=${txHash}`);
      try {
        await databaseService.mutate([TABLE], async tx => {
          tx.execute(
            `UPDATE ${TABLE} SET note = ?, updated_at = ? WHERE tx_hash = ? AND wallet_id = ?`,
            [note, Date.now(), txHash, walletId],
          );
        });
        return true;
      } catch (error) {
        logger.error(LOG_TAG, 'Error updating note:', error);
        return false;
      }
    }

    if (!createContext) {
      logger.warn(LOG_TAG, `No metadata found for note update: ${txHash}`);
      return false;
    }

    logger.log(
      LOG_TAG,
      `Creating metadata via setNote (find-or-create): txHash=${txHash}, asset=${createContext.assetId}, network=${createContext.network}`,
    );
    try {
      await this.save({
        txHash,
        walletId,
        assetId: createContext.assetId,
        network: createContext.network,
        txType: createContext.txType ?? TransactionMetadataType.SEND,
        note,
      });
      return true;
    } catch (error) {
      logger.error(LOG_TAG, 'Error creating metadata for note:', error);
      return false;
    }
  }

  // ─── Queries ────────────────────────────────────────────────────────

  /**
   * Get metadata by transaction hash. When `walletId` is provided, matches both
   * txHash AND walletId; otherwise returns the first match by txHash only.
   */
  async getByTxHash(txHash: string, walletId?: string): Promise<TransactionMetadata | null> {
    try {
      const where = ['tx_hash = ?'];
      const params: SqlParam[] = [txHash];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} LIMIT 1`,
        params,
      );
      return rows[0] ? rowToTransactionMetadata(rows[0]) : null;
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching by tx hash:', error);
      return null;
    }
  }

  /**
   * Batch lookup by transaction hashes, optionally scoped to a wallet. Returns a
   * Map keyed by txHash for O(1) lookup. Used by useTransactions() for list
   * enrichment.
   */
  async getByTxHashes(
    txHashes: string[],
    walletId?: string,
  ): Promise<Map<string, TransactionMetadata>> {
    if (txHashes.length === 0) return new Map();

    try {
      const where = [`tx_hash IN (${placeholders(txHashes.length)})`];
      const params: SqlParam[] = [...txHashes];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')}`,
        params,
      );

      const map = new Map<string, TransactionMetadata>();
      for (const row of rows) {
        const metadata = rowToTransactionMetadata(row);
        map.set(metadata.txHash, metadata);
      }
      return map;
    } catch (error) {
      logger.error(LOG_TAG, 'Error batch fetching by tx hashes:', error);
      return new Map();
    }
  }

  /**
   * True if the wallet has at least one transaction with a non-empty note.
   * Uses `LIMIT 1` — cheap existence check, not a full note listing.
   */
  async hasNotes(walletId: string): Promise<boolean> {
    try {
      const rows = await databaseService.query(
        `SELECT 1 FROM ${TABLE} WHERE wallet_id = ? AND note IS NOT NULL AND note != '' LIMIT 1`,
        [walletId],
      );
      return rows.length > 0;
    } catch (error) {
      logger.error(LOG_TAG, 'Error checking for notes:', error);
      return false;
    }
  }

  /** All metadata records for a wallet that have a non-empty note (for BIP329 export). */
  async getAllWithNotes(walletId: string): Promise<TransactionMetadata[]> {
    try {
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE wallet_id = ? AND note IS NOT NULL AND note != ''`,
        [walletId],
      );
      return rows.map(rowToTransactionMetadata);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching all notes:', error);
      return [];
    }
  }

  // ─── Re-keying ──────────────────────────────────────────────────────

  /**
   * Move a metadata row onto a new tx hash, preserving every other field: an RBF
   * replacement, or a ghost row adopting the real hash. False when there was nothing to move.
   */
  async updateTxHash(oldTxHash: string, newTxHash: string, walletId?: string): Promise<boolean> {
    try {
      const existing = await this.getByTxHash(oldTxHash, walletId);
      if (!existing) {
        logger.debug(LOG_TAG, `No metadata to re-key from: ${oldTxHash}`);
        return false;
      }

      await databaseService.mutate([TABLE], async tx => {
        const where = ['tx_hash = ?'];
        const params: SqlParam[] = [newTxHash, Date.now(), oldTxHash];
        if (walletId) {
          where.push('wallet_id = ?');
          params.push(walletId);
        }
        tx.execute(
          `UPDATE ${TABLE} SET tx_hash = ?, updated_at = ? WHERE ${where.join(' AND ')}`,
          params,
        );
      });

      logger.log(LOG_TAG, `Re-keyed metadata: ${oldTxHash} → ${newTxHash}`);
      return true;
    } catch (error) {
      logger.error(LOG_TAG, 'Error re-keying metadata txHash:', error);
      return false;
    }
  }

  // ─── Reactive Queries (for hooks) ───────────────────────────────────

  /** Observable for a specific transaction's metadata (emits an array of 0/1). */
  observeByTxHash(txHash: string): Subscribable<TransactionMetadata[]> {
    return makeQuerySubscribable([TABLE], async () => {
      try {
        const rows = await databaseService.query(`SELECT * FROM ${TABLE} WHERE tx_hash = ?`, [
          txHash,
        ]);
        return rows.map(rowToTransactionMetadata);
      } catch (error) {
        logger.error(LOG_TAG, 'Error observing tx metadata:', error);
        return [];
      }
    });
  }
}

export const transactionMetadataStorage = new TransactionMetadataStorageService();
