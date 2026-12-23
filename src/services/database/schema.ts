/**
 * Single source of truth for the database structure (tables + indexes). The
 * storage services map directly onto these tables and indexed columns.
 *
 * Settings use an EAV (Entity-Attribute-Value) layout: each setting is a row
 * (`prop_name`/`prop_value`), so new settings need no schema migration.
 *
 * Upserts run in the storage layer as a single atomic `INSERT … ON CONFLICT DO
 * UPDATE`, backed by the UNIQUE indexes below (see `buildUpsert` in rowMappers).
 */

/**
 * Table name constants. Use these instead of hardcoded strings throughout the
 * storage layer.
 */
export const TABLES = {
  appSettings: 'app_settings',
  walletSettings: 'wallet_settings',
  swapOrders: 'swap_orders',
  transactionMetadata: 'transaction_metadata',
  savedGiftCards: 'saved_gift_cards',
  giftCardOrders: 'gift_card_orders',
  pendingTxFirstSeen: 'pending_tx_first_seen',
} as const;

export type TableName = (typeof TABLES)[keyof typeof TABLES];

/** Table and column names can't be parameterized, so anything interpolated is checked first. */
export const SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A table name accepted by the write/reactivity layer: a core `TableName` or any
 * plugin-owned `plugin_{id}_…` table (created via `DatabaseService.applyPluginSchema`).
 * `string & {}` admits arbitrary strings while keeping core-name autocomplete.
 */
export type WritableTableName = TableName | (string & {});

/**
 * Current schema version. Bumped when `CREATE_STATEMENTS` change; add a matching
 * entry to `migrations.ts` so existing installs upgrade forward.
 */
export const SCHEMA_VERSION = 13;

/**
 * Ordered DDL for a fresh database (applied when `PRAGMA user_version` is 0).
 * All statements are idempotent (`IF NOT EXISTS`) so re-running is harmless.
 *
 * Column types follow the old WatermelonDB schema: WatermelonDB `string` → TEXT,
 * `number` → INTEGER. Optional columns are simply nullable. Each table carries a
 * surrogate `id` primary key (WatermelonDB had an implicit row id).
 */
/**
 * pending_tx_first_seen DDL, shared between the fresh-create path and the v10 migration.
 */
export const PENDING_TX_FIRST_SEEN_DDL: readonly string[] = [
  // GDK stamps an unconfirmed tx with the time of each fetch, so the time it was first seen
  // has to be kept here. Holds only the wallet's unconfirmed txs: a row goes once its tx confirms.
  `CREATE TABLE IF NOT EXISTS ${TABLES.pendingTxFirstSeen} (
     wallet_id TEXT NOT NULL,
     tx_hash TEXT NOT NULL,
     first_seen_at INTEGER NOT NULL,
     PRIMARY KEY (wallet_id, tx_hash)
   )`,
];

/**
 * saved_gift_cards DDL, shared between the fresh-create path and the v2 and v8
 * migrations so they can never diverge.
 */
export const SAVED_GIFT_CARDS_DDL: readonly string[] = [
  // Cards the user favorited. `card_id` is the provider's own id; everything shown comes from
  // the live catalog, so nothing about the card is copied here.
  `CREATE TABLE IF NOT EXISTS ${TABLES.savedGiftCards} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     wallet_id TEXT NOT NULL,
     provider TEXT NOT NULL,
     card_id TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  // Backs the `save` upsert's ON CONFLICT.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_gift_cards_card
     ON ${TABLES.savedGiftCards} (wallet_id, provider, card_id)`,
];

export const GIFT_CARD_ORDERS_DDL: readonly string[] = [
  // Written just before payment, so a crash mid-payment can't lose the order;
  // `paid_at` stays null until the payment goes through.
  `CREATE TABLE IF NOT EXISTS ${TABLES.giftCardOrders} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     wallet_id TEXT NOT NULL,
     provider TEXT NOT NULL,
     order_id TEXT NOT NULL,
     card_id TEXT NOT NULL,
     name TEXT NOT NULL,
     image_url TEXT,
     amount_fiat REAL NOT NULL,
     currency TEXT NOT NULL,
     amount INTEGER NOT NULL,
     discount INTEGER NOT NULL,
     invoice TEXT NOT NULL,
     expires_at INTEGER NOT NULL,
     phase TEXT NOT NULL,
     paid_at INTEGER,
     codes_json TEXT,
     preimage TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  // Order ids are only unique within a provider; the wallet keeps every lookup
  // scoped to the wallet that bought the order. Also serves wallet+provider lists.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_gift_card_orders_order
     ON ${TABLES.giftCardOrders} (wallet_id, provider, order_id)`,
];

export const CREATE_STATEMENTS: readonly string[] = [
  // ─── app_settings (global, EAV) ──────────────────────────────────────────
  // One row per setting: backs the eav.ts `ON CONFLICT` upsert + prop_name lookups.
  `CREATE TABLE IF NOT EXISTS ${TABLES.appSettings} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     prop_name TEXT NOT NULL,
     prop_value TEXT,
     UNIQUE(prop_name)
   )`,

  // ─── wallet_settings (per-wallet, EAV) ───────────────────────────────────
  // One row per (wallet, setting): backs the scoped upsert + wallet_id reads.
  `CREATE TABLE IF NOT EXISTS ${TABLES.walletSettings} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     wallet_id TEXT NOT NULL,
     prop_name TEXT NOT NULL,
     prop_value TEXT,
     UNIQUE(wallet_id, prop_name)
   )`,

  // ─── swap_orders (unified across all swap types) ─────────────────────────
  `CREATE TABLE IF NOT EXISTS ${TABLES.swapOrders} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,

     order_id TEXT NOT NULL,
     wallet_id TEXT NOT NULL,

     from_asset TEXT NOT NULL,
     to_asset TEXT NOT NULL,

     deposit_address TEXT NOT NULL,
     deposit_extra_id TEXT,
     settle_address TEXT NOT NULL,
     settle_extra_id TEXT,

     deposit_amount TEXT NOT NULL,
     settle_amount TEXT,

     service_fee_type TEXT NOT NULL,
     service_fee_value TEXT NOT NULL,
     deposit_network_fee TEXT,
     settle_network_fee TEXT,

     status TEXT NOT NULL,
     service_type TEXT NOT NULL,
     swap_type TEXT NOT NULL,
     order_type TEXT NOT NULL,

     refund_address TEXT,
     invoice TEXT,
     htlc_locktime INTEGER,
     peg_status_json TEXT,
     lnurl_source TEXT,
     receipt_url TEXT,

     boltz_key_index INTEGER,
     boltz_swap_script TEXT,
     -- Reverse swaps: the lockup the provider promised. NULL for rows written
     -- before it was stored: Flutter imports and earlier aqua-neo builds.
     ln_lockup_amount INTEGER,

     -- Which provider served this swap, stamped at creation. History must name
     -- the provider from here rather than from current config, or every past
     -- swap gets renamed the next time the configured provider changes. NULL on
     -- rows written before this column existed.
     ln_api_url TEXT,
     ln_provider_name TEXT,

     onchain_tx_hash TEXT,
     payout_tx_hash TEXT,
     claim_tx_hash TEXT,
     refund_tx_hash TEXT,

     -- A refund handed to the network but not yet confirmed back to us. The hex
     -- is kept so an unknown outcome is retried with the identical bytes: the
     -- same txid either lands or is already known, where re-signing would be a
     -- second transaction spending the same lockup.
     refund_tx_hex TEXT,
     -- The signed claim of a Lightning receive, sent again while it is unconfirmed.
     claim_tx_hex TEXT,

     exchange_rate TEXT,
     fiat_rate_at_execution TEXT,
     currency_at_execution TEXT,

     error_message TEXT,

     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     expires_at INTEGER
   )`,
  // UNIQUE(order_id): one row per provider order id. Backs the `save` upsert's
  // ON CONFLICT and prevents duplicate rows under concurrent saves.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_swap_orders_order_id
     ON ${TABLES.swapOrders} (order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_swap_orders_wallet_id
     ON ${TABLES.swapOrders} (wallet_id)`,
  `CREATE INDEX IF NOT EXISTS idx_swap_orders_status
     ON ${TABLES.swapOrders} (status)`,
  `CREATE INDEX IF NOT EXISTS idx_swap_orders_service_type
     ON ${TABLES.swapOrders} (service_type)`,
  `CREATE INDEX IF NOT EXISTS idx_swap_orders_onchain_tx_hash
     ON ${TABLES.swapOrders} (onchain_tx_hash)`,

  // ─── transaction_metadata (per-tx data GDK doesn't provide) ──────────────
  `CREATE TABLE IF NOT EXISTS ${TABLES.transactionMetadata} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     tx_hash TEXT NOT NULL,
     wallet_id TEXT NOT NULL,
     asset_id TEXT NOT NULL,
     network TEXT NOT NULL,
     tx_type TEXT NOT NULL,
     receive_address TEXT,
     swap_order_id TEXT,
     note TEXT,
     fiat_rate_at_execution TEXT,
     currency_at_execution TEXT,
     asset_fee TEXT,
     blinding_data TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  // UNIQUE(tx_hash, wallet_id): one metadata row per tx per wallet. Backs the
  // `save` upsert's ON CONFLICT; also covers tx_hash-prefix lookups.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_transaction_metadata_tx_hash_wallet
     ON ${TABLES.transactionMetadata} (tx_hash, wallet_id)`,
  `CREATE INDEX IF NOT EXISTS idx_transaction_metadata_wallet_id
     ON ${TABLES.transactionMetadata} (wallet_id)`,
  `CREATE INDEX IF NOT EXISTS idx_transaction_metadata_swap_order_id
     ON ${TABLES.transactionMetadata} (swap_order_id)`,

  // ─── saved_gift_cards (bookmarked provider cards) ────────────────────────
  ...SAVED_GIFT_CARDS_DDL,

  // ─── gift_card_orders (orders kept on the phone) ─────────────────────────
  ...GIFT_CARD_ORDERS_DDL,

  // ─── pending_tx_first_seen (when each unconfirmed tx was first seen) ─────
  ...PENDING_TX_FIRST_SEEN_DDL,
];
