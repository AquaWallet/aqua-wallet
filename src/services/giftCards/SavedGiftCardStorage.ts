import {
  buildUpsert,
  databaseService,
  makeQuerySubscribable,
  rowToSavedGiftCard,
  savedGiftCardToColumns,
  TABLES,
  type SqlParam,
  type SqlRow,
  type Subscribable,
} from '../database';
import { SavedGiftCard } from '../database/models/SavedGiftCard';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SavedGiftCardStorage';
const TABLE = TABLES.savedGiftCards;

export interface SavedGiftCardKey {
  walletId: string;
  provider: string;
  cardId: string;
}

const KEY_COLUMNS = ['wallet_id', 'provider', 'card_id'] as const;

function keyParams(key: SavedGiftCardKey): SqlParam[] {
  return [key.walletId, key.provider, key.cardId];
}

const KEY_WHERE = KEY_COLUMNS.map(column => `${column} = ?`).join(' AND ');

class SavedGiftCardStorageService {
  // ─── Create/Delete ──────────────────────────────────────────────────

  async save(input: SavedGiftCardKey): Promise<SavedGiftCard> {
    // Atomic upsert on the natural key: re-saving a card already favorited
    // touches `updated_at` instead of duplicating the row.
    const { sql, params } = buildUpsert(
      TABLE,
      savedGiftCardToColumns(input),
      KEY_COLUMNS,
      Date.now(),
    );

    // Read back inside the same transaction so a miss rolls the write back
    // rather than reporting a false persist failure after a successful commit.
    let savedRow: SqlRow | undefined;
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(sql, params);
      [savedRow] = tx.execute(
        `SELECT * FROM ${TABLE} WHERE ${KEY_WHERE} LIMIT 1`,
        keyParams(input),
      );
      if (!savedRow) throw new Error(`Failed to persist saved gift card: ${input.cardId}`);
    });
    if (!savedRow) throw new Error(`Failed to persist saved gift card: ${input.cardId}`);
    return rowToSavedGiftCard(savedRow);
  }

  async remove(key: SavedGiftCardKey): Promise<void> {
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`DELETE FROM ${TABLE} WHERE ${KEY_WHERE}`, keyParams(key));
    });
  }

  // ─── Queries ────────────────────────────────────────────────────────

  async get(key: SavedGiftCardKey): Promise<SavedGiftCard | null> {
    try {
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${KEY_WHERE} LIMIT 1`,
        keyParams(key),
      );
      return rows.length > 0 ? rowToSavedGiftCard(rows[0]) : null;
    } catch (error) {
      logger.error(LOG_TAG, 'Error reading saved gift card:', error);
      return null;
    }
  }

  async listForWallet(walletId: string, provider: string): Promise<SavedGiftCard[]> {
    try {
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE wallet_id = ? AND provider = ? ORDER BY created_at DESC`,
        [walletId, provider],
      );
      return rows.map(rowToSavedGiftCard);
    } catch (error) {
      logger.error(LOG_TAG, 'Error listing saved gift cards:', error);
      return [];
    }
  }

  // ─── Reactive Queries (for hooks) ───────────────────────────────────

  observeForWallet(walletId: string, provider: string): Subscribable<SavedGiftCard[]> {
    return makeQuerySubscribable([TABLE], () => this.listForWallet(walletId, provider));
  }

  observe(key: SavedGiftCardKey): Subscribable<SavedGiftCard[]> {
    return makeQuerySubscribable([TABLE], async () => {
      const saved = await this.get(key);
      return saved ? [saved] : [];
    });
  }
}

export const savedGiftCardStorage = new SavedGiftCardStorageService();
