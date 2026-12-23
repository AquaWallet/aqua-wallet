/**
 * Schema migrations
 *
 * Forward-only migration steps keyed by target `PRAGMA user_version`. The
 * runner in `DatabaseService` applies every step whose `toVersion` is greater
 * than the DB's current `user_version`, in ascending order, then stamps the new
 * version.
 *
 * A fresh database (`user_version === 0`) is created directly from
 * `CREATE_STATEMENTS` (see `schema.ts`) and stamped to `SCHEMA_VERSION` — it does
 * NOT run these steps. This list exists for upgrading EXISTING installs once the
 * schema evolves past v1.
 *
 * To add a migration: bump `SCHEMA_VERSION` in `schema.ts` and append a
 * `{ toVersion, statements }` entry here. A data repair SQL cannot express goes
 * in `repair`, which runs after `statements` in the same transaction.
 */

import { invoiceAmountSats } from '../address/bolt11';
import type { DbTransaction } from './DatabaseService';
import {
  GIFT_CARD_ORDERS_DDL,
  PENDING_TX_FIRST_SEEN_DDL,
  SAVED_GIFT_CARDS_DDL,
  TABLES,
} from './schema';

export interface MigrationStep {
  readonly toVersion: number;
  readonly statements: readonly string[];
  readonly repair?: (tx: DbTransaction) => void;
}

/**
 * Lightning sends used to store the invoice minus the swap fees as settle_amount, but the
 * invoice is paid in full (the fees sit on top of the lockup). The invoice is the only exact
 * source of the delivered amount, and SQL cannot decode BOLT11.
 */
export function repairLightningSendSettleAmounts(tx: DbTransaction): void {
  const rows = tx.execute(
    `SELECT id, invoice, settle_amount FROM ${TABLES.swapOrders}
      WHERE swap_type = 'lightning_swap' AND from_asset = 'lbtc' AND invoice IS NOT NULL`,
  );
  for (const row of rows) {
    const amount = invoiceAmountSats(String(row.invoice));
    if (amount === undefined || String(amount) === row.settle_amount) continue;
    tx.execute(`UPDATE ${TABLES.swapOrders} SET settle_amount = ? WHERE id = ?`, [
      String(amount),
      Number(row.id),
    ]);
  }
}

/** A real claim spends the lockup, so a claim equal to it is the lockup stored by mistake. */
const CLEAR_LIGHTNING_SEND_LOCKUP_CLAIMS = `UPDATE ${TABLES.swapOrders}
    SET claim_tx_hash = NULL
  WHERE swap_type = 'lightning_swap' AND from_asset = 'lbtc'
    AND claim_tx_hash = onchain_tx_hash`;

/**
 * A receive was written completed on the provider's "settled", which comes before the claim is on
 * chain, so a row with no claim on record may hold an unclaimed lockup. Reopened, the chain check
 * completes it or the claim is sent. `updated_at` stays: this is a repair, not activity.
 */
const REOPEN_LIGHTNING_RECEIVES_WITHOUT_CLAIM = `UPDATE ${TABLES.swapOrders}
    SET status = 'claiming'
  WHERE swap_type = 'lightning_swap' AND from_asset = 'lightning'
    AND status = 'completed' AND claim_tx_hash IS NULL`;

/** Ordered list of forward migrations. */
export const MIGRATIONS: readonly MigrationStep[] = [
  // v2 — saved gift cards. Existing installs sit at user_version 1 and never
  // re-read CREATE_STATEMENTS, so the table has to arrive through here.
  { toVersion: 2, statements: SAVED_GIFT_CARDS_DDL },

  {
    toVersion: 3,
    statements: [
      // Provider provenance per swap. Without it, history names every past
      // swap after whoever is configured now.
      `ALTER TABLE swap_orders ADD COLUMN ln_api_url TEXT`,
      `ALTER TABLE swap_orders ADD COLUMN ln_provider_name TEXT`,

      // Repair rows a provider 404 wrote off while their lockup was still
      // unresolved. `invalid` is terminal but appears in neither the active
      // query nor the refund sweep, so those rows became invisible and their
      // locked L-BTC unrecoverable by the app. `failed` is terminal too but
      // IS swept for refunds, which is where they belong.
      // `updated_at` is deliberately left alone: this is a repair, not user
      // activity, and moving it would reshuffle anything ordered by it.
      `UPDATE swap_orders
          SET status = 'failed',
              error_message = 'Recovered: provider did not recognise the swap, refund still pending'
        WHERE service_type = 'boltz'
          AND status = 'invalid'
          AND onchain_tx_hash IS NOT NULL
          AND refund_tx_hash IS NULL`,
    ],
  },
  {
    toVersion: 4,
    statements: [
      // What a refund attempt handed to the network, so a retry re-sends it.
      `ALTER TABLE swap_orders ADD COLUMN refund_tx_hex TEXT`,
    ],
  },
  {
    toVersion: 5,
    statements: [
      // Blinders only the sender learned (another party's output of a Taxi or payjoin send):
      // GDK cannot rebuild them, and the unblinded explorer link needs them.
      `ALTER TABLE transaction_metadata ADD COLUMN blinding_data TEXT`,
    ],
  },
  { toVersion: 6, statements: [], repair: repairLightningSendSettleAmounts },

  // v7 — gift card orders kept on the phone.
  { toVersion: 7, statements: GIFT_CARD_ORDERS_DDL },

  // v8 — saved_gift_cards slimmed to its key.
  {
    toVersion: 8,
    statements: [`DROP TABLE IF EXISTS ${TABLES.savedGiftCards}`, ...SAVED_GIFT_CARDS_DDL],
  },

  // v9 — the lockup amount a reverse swap promised, checked before the preimage is revealed.
  {
    toVersion: 9,
    statements: [`ALTER TABLE swap_orders ADD COLUMN ln_lockup_amount INTEGER`],
  },

  // v10 — when each unconfirmed tx was first seen.
  { toVersion: 10, statements: PENDING_TX_FIRST_SEEN_DDL },

  // v11 — Lightning sends that stored their lockup as the claim.
  { toVersion: 11, statements: [CLEAR_LIGHTNING_SEND_LOCKUP_CLAIMS] },

  // v12 — the signed claim of a Lightning receive, so a claim that drops is sent again.
  {
    toVersion: 12,
    statements: [`ALTER TABLE swap_orders ADD COLUMN claim_tx_hex TEXT`],
  },

  // v13 — Lightning receives completed with no claim on record.
  { toVersion: 13, statements: [REOPEN_LIGHTNING_RECEIVES_WITHOUT_CLAIM] },
];
