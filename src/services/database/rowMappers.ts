/**
 * Row ↔ model mappers for the `swap_orders` and `transaction_metadata` tables.
 *
 * Centralizes snake_case ↔ camelCase conversion, epoch-ms ↔ `Date`, and the
 * `peg_status_json` JSON round-trip so both storages share one source of truth.
 *
 * The write mappers take `Partial<Model>` (not the services' `*Input` types) to
 * keep this module free of swap/transaction imports — the `*Input` shapes are
 * structurally assignable to the model, so callers pass their inputs directly.
 * They emit only the columns present on the input; `created_at`/`updated_at` are
 * owned by the storages (set explicitly on insert/update), so they are excluded.
 */

import { GiftCardOrderRecord } from './models/GiftCardOrderRecord';
import { SavedGiftCard } from './models/SavedGiftCard';
import { SwapOrder, type PegStatusResult } from './models/SwapOrder';
import { TransactionMetadata } from './models/TransactionMetadata';
import type { DbTransaction, SqlRow, SqlParam } from './DatabaseService';
import { logger } from '../../utils/logger';

const LOG_TAG = 'RowMappers';

// ─── primitive coercions ──────────────────────────────────────────────────

const asText = (v: SqlRow[string]): string | undefined => (v == null ? undefined : String(v));
const asInt = (v: SqlRow[string]): number | undefined => (v == null ? undefined : Number(v));
const asDate = (v: SqlRow[string]): Date | undefined => {
  if (v == null) return undefined;
  const ms = Number(v);
  return Number.isNaN(ms) ? undefined : new Date(ms);
};

/**
 * Returns a setter that assigns a column only when the value is defined, so `*ToColumns` mappers
 * omit undefined fields (the upsert leaves them untouched).
 */
function columnSetter(cols: Record<string, SqlParam>) {
  return (col: string, v: SqlParam | undefined): void => {
    if (v !== undefined) cols[col] = v;
  };
}

/** Comma-separated `?` placeholders for an `IN (…)` / `VALUES (…)` clause. */
export function placeholders(count: number): string {
  return Array(count).fill('?').join(', ');
}

/**
 * Build an atomic upsert (`INSERT … ON CONFLICT DO UPDATE`) for a row keyed by
 * `keyColumns`. `cols` are the caller-provided columns (from a `*ToColumns`
 * mapper — created_at/updated_at excluded). On insert both timestamps are
 * stamped to `now`; on conflict every provided non-key column plus `updated_at`
 * is refreshed while `created_at` and the key columns are preserved. This
 * replaces the old read-then-write path, which could double-insert under
 * concurrent saves; the UNIQUE index (schema.ts) is the conflict target that
 * makes it idempotent. Column names come only from the mappers/schema, so the
 * interpolation is injection-safe.
 */
export function buildUpsert(
  table: string,
  cols: Record<string, SqlParam>,
  keyColumns: readonly string[],
  now: number,
): { sql: string; params: SqlParam[] } {
  const insertCols: Record<string, SqlParam> = { ...cols, created_at: now, updated_at: now };
  const columns = Object.keys(insertCols);
  const updates = Object.keys(cols)
    .filter(col => !keyColumns.includes(col))
    .map(col => `${col} = excluded.${col}`);
  updates.push('updated_at = excluded.updated_at');
  const sql =
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders(columns.length)}) ` +
    `ON CONFLICT(${keyColumns.join(', ')}) DO UPDATE SET ${updates.join(', ')}`;
  return { sql, params: Object.values(insertCols) };
}

/**
 * Inserts the row unless its key is taken, inside the caller's transaction; true when it went in.
 * The conflict target is named, so any other broken rule (a NOT NULL column) still throws and
 * rolls the transaction back instead of silently dropping the row.
 */
export function insertIfAbsent(
  tx: DbTransaction,
  table: string,
  cols: Record<string, SqlParam>,
  keyColumns: readonly string[],
): boolean {
  const names = Object.keys(cols);
  tx.execute(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${placeholders(names.length)}) ` +
      `ON CONFLICT(${keyColumns.join(', ')}) DO NOTHING`,
    Object.values(cols),
  );
  const [row] = tx.execute('SELECT changes() AS changed');
  return Number(row?.changed) === 1;
}

function parsePegStatus(v: SqlRow[string]): PegStatusResult | null {
  if (v == null) return null;
  try {
    return JSON.parse(String(v)) as PegStatusResult;
  } catch {
    logger.warn(LOG_TAG, 'Failed to parse peg_status_json; treating as null');
    return null;
  }
}

// ─── swap_orders ────────────────────────────────────────────────────────────

export function rowToSwapOrder(row: SqlRow): SwapOrder {
  return new SwapOrder({
    orderId: String(row.order_id),
    walletId: String(row.wallet_id),
    fromAsset: String(row.from_asset),
    toAsset: String(row.to_asset),
    depositAddress: String(row.deposit_address),
    depositExtraId: asText(row.deposit_extra_id),
    settleAddress: String(row.settle_address),
    settleExtraId: asText(row.settle_extra_id),
    depositAmount: String(row.deposit_amount),
    settleAmount: asText(row.settle_amount),
    serviceFeeType: String(row.service_fee_type),
    serviceFeeValue: String(row.service_fee_value),
    depositNetworkFee: asText(row.deposit_network_fee),
    settleNetworkFee: asText(row.settle_network_fee),
    status: String(row.status),
    serviceType: String(row.service_type),
    swapType: String(row.swap_type),
    orderType: String(row.order_type),
    refundAddress: asText(row.refund_address),
    invoice: asText(row.invoice),
    htlcLocktime: asInt(row.htlc_locktime),
    pegStatusJson: parsePegStatus(row.peg_status_json),
    lnurlSource: asText(row.lnurl_source),
    receiptUrl: asText(row.receipt_url),
    lnSwapKeyIndex: asInt(row.boltz_key_index),
    boltzSwapScript: asText(row.boltz_swap_script),
    lnLockupAmount: asInt(row.ln_lockup_amount),
    lnApiUrl: asText(row.ln_api_url),
    lnProviderName: asText(row.ln_provider_name),
    onchainTxHash: asText(row.onchain_tx_hash),
    payoutTxHash: asText(row.payout_tx_hash),
    claimTxHash: asText(row.claim_tx_hash),
    refundTxHash: asText(row.refund_tx_hash),
    claimTxHex: asText(row.claim_tx_hex),
    refundTxHex: asText(row.refund_tx_hex),
    exchangeRate: asText(row.exchange_rate),
    fiatRateAtExecution: asText(row.fiat_rate_at_execution),
    currencyAtExecution: asText(row.currency_at_execution),
    errorMessage: asText(row.error_message),
    createdAt: asDate(row.created_at) ?? new Date(0),
    updatedAt: asDate(row.updated_at) ?? new Date(0),
    expiresAt: asDate(row.expires_at),
  });
}

/**
 * Build a column→value map for the defined fields of a swap-order input.
 * Excludes `created_at`/`updated_at` (storage-owned). `pegStatusJson` is
 * JSON-stringified; `expiresAt` is stored as epoch ms.
 */
export function swapOrderToColumns(o: Partial<SwapOrder>): Record<string, SqlParam> {
  const cols: Record<string, SqlParam> = {};
  const text = columnSetter(cols);

  text('order_id', o.orderId);
  text('wallet_id', o.walletId);
  text('from_asset', o.fromAsset);
  text('to_asset', o.toAsset);
  text('deposit_address', o.depositAddress);
  text('deposit_extra_id', o.depositExtraId);
  text('settle_address', o.settleAddress);
  text('settle_extra_id', o.settleExtraId);
  text('deposit_amount', o.depositAmount);
  text('settle_amount', o.settleAmount);
  text('service_fee_type', o.serviceFeeType);
  text('service_fee_value', o.serviceFeeValue);
  text('deposit_network_fee', o.depositNetworkFee);
  text('settle_network_fee', o.settleNetworkFee);
  text('status', o.status);
  text('service_type', o.serviceType);
  text('swap_type', o.swapType);
  text('order_type', o.orderType);
  text('refund_address', o.refundAddress);
  text('invoice', o.invoice);
  if (o.htlcLocktime !== undefined) cols.htlc_locktime = o.htlcLocktime;
  if (o.pegStatusJson !== undefined) {
    cols.peg_status_json = o.pegStatusJson === null ? null : JSON.stringify(o.pegStatusJson);
  }
  text('lnurl_source', o.lnurlSource);
  text('receipt_url', o.receiptUrl);
  if (o.lnSwapKeyIndex !== undefined) cols.boltz_key_index = o.lnSwapKeyIndex;
  text('boltz_swap_script', o.boltzSwapScript);
  if (o.lnLockupAmount !== undefined) cols.ln_lockup_amount = o.lnLockupAmount;
  text('ln_api_url', o.lnApiUrl);
  text('ln_provider_name', o.lnProviderName);
  text('onchain_tx_hash', o.onchainTxHash);
  text('payout_tx_hash', o.payoutTxHash);
  text('claim_tx_hash', o.claimTxHash);
  text('refund_tx_hash', o.refundTxHash);
  text('claim_tx_hex', o.claimTxHex);
  text('refund_tx_hex', o.refundTxHex);
  text('exchange_rate', o.exchangeRate);
  text('fiat_rate_at_execution', o.fiatRateAtExecution);
  text('currency_at_execution', o.currencyAtExecution);
  text('error_message', o.errorMessage);
  if (o.expiresAt !== undefined) cols.expires_at = o.expiresAt.getTime();

  return cols;
}

// ─── transaction_metadata ────────────────────────────────────────────────────

export function rowToTransactionMetadata(row: SqlRow): TransactionMetadata {
  return new TransactionMetadata({
    txHash: String(row.tx_hash),
    walletId: String(row.wallet_id),
    assetId: String(row.asset_id),
    network: String(row.network),
    txType: String(row.tx_type),
    receiveAddress: asText(row.receive_address),
    swapOrderId: asText(row.swap_order_id),
    note: asText(row.note),
    fiatRateAtExecution: asText(row.fiat_rate_at_execution),
    currencyAtExecution: asText(row.currency_at_execution),
    assetFee: asText(row.asset_fee),
    blindingData: asText(row.blinding_data),
    createdAt: asDate(row.created_at) ?? new Date(0),
    updatedAt: asDate(row.updated_at) ?? new Date(0),
  });
}

/**
 * Build a column→value map for the defined fields of a transaction-metadata
 * input. Excludes `created_at`/`updated_at` (storage-owned).
 */
export function transactionMetadataToColumns(
  m: Partial<TransactionMetadata>,
): Record<string, SqlParam> {
  const cols: Record<string, SqlParam> = {};
  const text = columnSetter(cols);

  text('tx_hash', m.txHash);
  text('wallet_id', m.walletId);
  text('asset_id', m.assetId);
  text('network', m.network);
  text('tx_type', m.txType);
  text('receive_address', m.receiveAddress);
  text('swap_order_id', m.swapOrderId);
  text('note', m.note);
  text('fiat_rate_at_execution', m.fiatRateAtExecution);
  text('currency_at_execution', m.currencyAtExecution);
  text('asset_fee', m.assetFee);
  text('blinding_data', m.blindingData);

  return cols;
}

// ─── saved_gift_cards ────────────────────────────────────────────────────────

export function rowToSavedGiftCard(row: SqlRow): SavedGiftCard {
  return new SavedGiftCard({
    walletId: String(row.wallet_id),
    provider: String(row.provider),
    cardId: String(row.card_id),
    createdAt: asDate(row.created_at) ?? new Date(0),
    updatedAt: asDate(row.updated_at) ?? new Date(0),
  });
}

/**
 * Build a column→value map for the defined fields of a saved-gift-card input.
 * Excludes `created_at`/`updated_at` (storage-owned).
 */
export function savedGiftCardToColumns(c: Partial<SavedGiftCard>): Record<string, SqlParam> {
  const cols: Record<string, SqlParam> = {};
  const text = columnSetter(cols);

  text('wallet_id', c.walletId);
  text('provider', c.provider);
  text('card_id', c.cardId);

  return cols;
}

// ─── gift_card_orders ───────────────────────────────────────────────────────

export function rowToGiftCardOrder(row: SqlRow): GiftCardOrderRecord {
  return new GiftCardOrderRecord({
    walletId: String(row.wallet_id),
    provider: String(row.provider),
    orderId: String(row.order_id),
    cardId: String(row.card_id),
    name: String(row.name),
    imageUrl: asText(row.image_url),
    amountFiat: Number(row.amount_fiat),
    currency: String(row.currency),
    amount: Number(row.amount),
    discount: Number(row.discount),
    invoice: String(row.invoice),
    expiresAt: Number(row.expires_at),
    phase: String(row.phase),
    paidAt: asInt(row.paid_at),
    codesJson: asText(row.codes_json),
    preimage: asText(row.preimage),
    createdAt: asDate(row.created_at) ?? new Date(0),
    updatedAt: asDate(row.updated_at) ?? new Date(0),
  });
}

export function giftCardOrderToColumns(o: Partial<GiftCardOrderRecord>): Record<string, SqlParam> {
  const cols: Record<string, SqlParam> = {};
  const set = columnSetter(cols);

  set('wallet_id', o.walletId);
  set('provider', o.provider);
  set('order_id', o.orderId);
  set('card_id', o.cardId);
  set('name', o.name);
  set('image_url', o.imageUrl);
  set('amount_fiat', o.amountFiat);
  set('currency', o.currency);
  set('amount', o.amount);
  set('discount', o.discount);
  set('invoice', o.invoice);
  set('expires_at', o.expiresAt);
  set('phase', o.phase);
  set('paid_at', o.paidAt);
  set('codes_json', o.codesJson);
  set('preimage', o.preimage);

  return cols;
}
