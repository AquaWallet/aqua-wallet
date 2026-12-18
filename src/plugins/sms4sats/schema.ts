/** SMS4Sats v2 order index. Sensitive order data is stored in Keychain/Keystore. */
export const SMS4SATS_TABLE = 'plugin_sms4sats_v2_orders';
export const SMS4SATS_CREATE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS ${SMS4SATS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL UNIQUE,
    wallet_id TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_plugin_sms4sats_v2_wallet ON ${SMS4SATS_TABLE} (wallet_id)`,
] as const;
