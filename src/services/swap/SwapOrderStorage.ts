/**
 * Persists swap orders to the `swap_orders` SQLite table (nitro-sqlite).
 * Provides create/update and query operations for swap order history, plus
 * reactive observers used by `useSwapOrders()`.
 *
 * Amounts/rates (`depositAmount`, `settleAmount`, `fiatRateAtExecution`, …) are
 * stored as opaque strings — no unit conversion happens here.
 *
 * Usage:
 * - From services: import { swapOrderStorage } from './SwapOrderStorage'
 * - From React: use useSwapOrders() hook (reactive queries)
 */

import {
  databaseService,
  makeQuerySubscribable,
  rowToSwapOrder,
  swapOrderToColumns,
  buildUpsert,
  insertIfAbsent,
  placeholders,
  TABLES,
  type Subscribable,
  type SqlParam,
  type SqlRow,
} from '../database';
import { SwapOrder, type PegStatusResult } from '../database/models/SwapOrder';
import { SwapOrderStatus, ServiceType, OrderType, ServiceFeeType, SwapType } from './types';
import { ghostTxId } from './swapOrderUtils';
import { transactionMetadataStorage } from '../transactions/TransactionMetadataStorage';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SwapOrderStorage';

export { SwapOrderStatus, ServiceType, OrderType, ServiceFeeType };

export const ACTIVE_STATUSES: SwapOrderStatus[] = [
  SwapOrderStatus.WAITING,
  SwapOrderStatus.PROCESSING,
  SwapOrderStatus.EXCHANGING,
  SwapOrderStatus.SENDING,
  SwapOrderStatus.CLAIMING,
  SwapOrderStatus.REFUNDING,
];

export const TERMINAL_STATUSES: SwapOrderStatus[] = [
  SwapOrderStatus.ABANDONED,
  SwapOrderStatus.COMPLETED,
  SwapOrderStatus.FAILED,
  SwapOrderStatus.REFUNDED,
  SwapOrderStatus.EXPIRED,
  SwapOrderStatus.INVALID,
];

export interface OrderQueryFilters {
  serviceType?: ServiceType;
  swapType?: SwapType | SwapType[];
}

export interface SwapOrderInput {
  orderId: string;
  walletId: string;
  fromAsset: string;
  toAsset: string;
  depositAddress: string;
  settleAddress: string;
  depositAmount: string;
  serviceFeeType: ServiceFeeType;
  serviceFeeValue: string;
  status: SwapOrderStatus;
  serviceType: ServiceType;
  swapType: SwapType | string;
  orderType: OrderType;

  depositExtraId?: string;
  settleExtraId?: string;
  settleAmount?: string;
  depositNetworkFee?: string;
  settleNetworkFee?: string;
  refundAddress?: string;
  invoice?: string;
  /** LNURL source the user typed (lightning address / LNURL / LUD-17 URL), Lightning sends only. */
  lnurlSource?: string;
  /** LNURL `successAction.url` from the provider (e.g. Tando M-Pesa receipt). */
  receiptUrl?: string;
  htlcLocktime?: number;
  pegStatusJson?: PegStatusResult;
  onchainTxHash?: string;
  payoutTxHash?: string;
  claimTxHash?: string;
  refundTxHash?: string;
  claimTxHex?: string;
  refundTxHex?: string;
  exchangeRate?: string;
  fiatRateAtExecution?: string;
  currencyAtExecution?: string;
  errorMessage?: string;
  expiresAt?: Date;

  // Needed to reconstruct the swap for claim/refund after the app restarts.
  lnSwapKeyIndex?: number;
  boltzSwapScript?: string;
  lnLockupAmount?: number;

  // Which provider served the swap. Stamped at creation, never updated.
  lnApiUrl?: string;
  lnProviderName?: string;
}

export type SwapOrderUpdateInput = Partial<Omit<SwapOrderInput, 'orderId'>> & {
  orderId: string;
};

/** An order written from outside the app's own swap flows, with its own timestamps (epoch ms). */
export interface ImportedSwapOrder extends SwapOrderInput {
  createdAt: number;
  updatedAt: number;
}

const TABLE = TABLES.swapOrders;

class SwapOrderStorageService {
  // ─── Create/Update ──────────────────────────────────────────────────

  /**
   * Save a swap order (create or update). If an order with the same orderId
   * exists it is updated (preserving created_at); otherwise a new row is
   * created.
   */
  async save(input: SwapOrderInput): Promise<SwapOrder> {
    // Atomic upsert keyed by order_id (UNIQUE): one statement, no read-then-write,
    // so concurrent saves for the same order can't create duplicate rows.
    const { sql, params } = buildUpsert(TABLE, swapOrderToColumns(input), ['order_id'], Date.now());

    // Read back inside the same transaction: sees the just-upserted row, can't
    // race other writers, and a miss rolls the write back instead of reporting
    // a false persist failure after a successful commit.
    let savedRow: SqlRow | undefined;
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(sql, params);
      [savedRow] = tx.execute(`SELECT * FROM ${TABLE} WHERE order_id = ? LIMIT 1`, [input.orderId]);
      if (!savedRow) throw new Error(`Failed to persist swap order: ${input.orderId}`);
    });
    if (!savedRow) throw new Error(`Failed to persist swap order: ${input.orderId}`);
    return rowToSwapOrder(savedRow);
  }

  async update(input: SwapOrderUpdateInput): Promise<SwapOrder | null> {
    const existing = await this.getByOrderId(input.orderId);
    if (!existing) {
      logger.warn(LOG_TAG, `Order not found for update: ${input.orderId}`);
      return null;
    }

    await databaseService.mutate([TABLE], async tx => {
      const cols = swapOrderToColumns(input);
      delete cols.order_id;
      cols.updated_at = Date.now();
      const setClause = Object.keys(cols)
        .map(c => `${c} = ?`)
        .join(', ');
      tx.execute(`UPDATE ${TABLE} SET ${setClause} WHERE order_id = ?`, [
        ...Object.values(cols),
        input.orderId,
      ]);
    });

    return this.getByOrderId(input.orderId);
  }

  /**
   * Inserts every order whose id the table does not hold yet, keeping its own timestamps, in one
   * transaction. An id already present is left exactly as it is.
   */
  async insertMissing(
    orders: readonly ImportedSwapOrder[],
  ): Promise<{ inserted: string[]; existing: string[] }> {
    const inserted: string[] = [];
    const existing: string[] = [];
    if (orders.length === 0) return { inserted, existing };
    await databaseService.mutate([TABLE], async tx => {
      for (const { createdAt, updatedAt, ...order } of orders) {
        const cols = { ...swapOrderToColumns(order), created_at: createdAt, updated_at: updatedAt };
        (insertIfAbsent(tx, TABLE, cols, ['order_id']) ? inserted : existing).push(order.orderId);
      }
    });
    return { inserted, existing };
  }

  // ─── Status Updates ─────────────────────────────────────────────────

  async updateStatus(
    orderId: string,
    status: SwapOrderStatus,
    updates?: Partial<
      Pick<
        SwapOrderInput,
        | 'onchainTxHash'
        | 'payoutTxHash'
        | 'claimTxHash'
        | 'refundTxHash'
        | 'depositAmount'
        | 'settleAmount'
        | 'errorMessage'
      >
    >,
    options?: { unlessStatusIn?: readonly SwapOrderStatus[] },
  ): Promise<boolean> {
    const order = await this.getByOrderId(orderId);
    if (!order) {
      logger.warn(LOG_TAG, `Order not found for status update: ${orderId}`);
      return false;
    }

    let written = false;
    await databaseService.mutate([TABLE], async tx => {
      // Read inside the transaction: a check made before it can be outrun by a concurrent write.
      const skipFor = options?.unlessStatusIn;
      if (skipFor?.length) {
        const [row] = tx.execute(`SELECT status FROM ${TABLE} WHERE order_id = ?`, [orderId]);
        if (row && skipFor.includes(row.status as SwapOrderStatus)) return;
      }
      const cols: Record<string, SqlParam> = { status, updated_at: Date.now() };
      if (updates?.onchainTxHash) cols.onchain_tx_hash = updates.onchainTxHash;
      if (updates?.payoutTxHash) cols.payout_tx_hash = updates.payoutTxHash;
      if (updates?.claimTxHash) cols.claim_tx_hash = updates.claimTxHash;
      if (updates?.refundTxHash) cols.refund_tx_hash = updates.refundTxHash;
      if (updates?.depositAmount) cols.deposit_amount = updates.depositAmount;
      if (updates?.settleAmount) cols.settle_amount = updates.settleAmount;
      // `!== undefined` (not truthy) so passing '' intentionally clears a prior error.
      if (updates?.errorMessage !== undefined) cols.error_message = updates.errorMessage;
      const setClause = Object.keys(cols)
        .map(c => `${c} = ?`)
        .join(', ');
      tx.execute(`UPDATE ${TABLE} SET ${setClause} WHERE order_id = ?`, [
        ...Object.values(cols),
        orderId,
      ]);
      written = true;
    });
    if (!written) return false;

    await this.rekeyGhostTxMetadata(order, updates);
    return true;
  }

  /**
   * Record a refund transaction at the moment it is handed to the network.
   *
   * Written BEFORE the broadcast, because the failure this guards against is
   * the one where the outcome is unknown: the request may have landed and the
   * response been lost. The hex is what makes the retry safe - re-sending it
   * produces the same txid, while signing again produces a second transaction
   * spending the same lockup outpoint.
   *
   * Deliberately not part of `updateStatus`: an attempt is not a status.
   */
  async markRefundBroadcastAttempt(orderId: string, signedHex: string): Promise<void> {
    await this.markBroadcastAttempt('refund_tx_hex', orderId, signedHex);
    logger.log(LOG_TAG, `Refund handed over for ${orderId}`);
  }

  /**
   * The claim counterpart of `markRefundBroadcastAttempt`, written before the broadcast for the
   * same reason. The hex also outlives the broadcast: a claim that drops from the mempool is
   * sent again from it until the chain confirms it.
   */
  async markClaimBroadcastAttempt(orderId: string, signedHex: string): Promise<void> {
    await this.markBroadcastAttempt('claim_tx_hex', orderId, signedHex);
    logger.log(LOG_TAG, `Claim handed over for ${orderId}`);
  }

  private async markBroadcastAttempt(
    column: 'claim_tx_hex' | 'refund_tx_hex',
    orderId: string,
    signedHex: string,
  ): Promise<void> {
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`UPDATE ${TABLE} SET ${column} = ?, updated_at = ? WHERE order_id = ?`, [
        signedHex,
        Date.now(),
        orderId,
      ]);
    });
  }

  /**
   * Forget a claim the network refused, so the next attempt signs a new one. Only a claim still
   * waiting for its confirmation is dropped: a write racing the confirmation must not undo it.
   */
  async discardClaimBroadcast(orderId: string): Promise<void> {
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(
        `UPDATE ${TABLE}
            SET claim_tx_hex = NULL,
                claim_tx_hash = NULL,
                status = CASE WHEN status = ? THEN ? ELSE status END,
                updated_at = ?
          WHERE order_id = ? AND status <> ?`,
        [
          SwapOrderStatus.CLAIMING,
          SwapOrderStatus.EXCHANGING,
          Date.now(),
          orderId,
          SwapOrderStatus.COMPLETED,
        ],
      );
    });
    logger.log(LOG_TAG, `Claim dropped for ${orderId}`);
  }

  /**
   * Moves a note typed on the ghost row onto the real tx hash the order just learned.
   * `order` must be the pre-mutation snapshot — `hadHash` reading the old value is what
   * fires this exactly once, so a later update can't clobber a newer note.
   */
  private async rekeyGhostTxMetadata(
    order: SwapOrder,
    updates: Pick<SwapOrderInput, 'onchainTxHash' | 'payoutTxHash'> | undefined,
  ): Promise<void> {
    const newHash = order.isPegOrder ? updates?.payoutTxHash : updates?.onchainTxHash;
    const hadHash = order.isPegOrder ? order.payoutTxHash : order.onchainTxHash;
    if (!newHash || hadHash) return;

    await transactionMetadataStorage.updateTxHash(ghostTxId(order), newHash, order.walletId);
  }

  /** Get order by ID (alias for getByOrderId for consistency). */
  async getOrder(orderId: string): Promise<SwapOrder | null> {
    return this.getByOrderId(orderId);
  }

  async updatePegStatus(orderId: string, pegStatus: PegStatusResult): Promise<void> {
    const order = await this.getByOrderId(orderId);
    if (!order) {
      logger.warn(LOG_TAG, `Order not found for peg status update: ${orderId}`);
      return;
    }

    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`UPDATE ${TABLE} SET peg_status_json = ?, updated_at = ? WHERE order_id = ?`, [
        JSON.stringify(pegStatus),
        Date.now(),
        orderId,
      ]);
    });
  }

  // ─── Queries ────────────────────────────────────────────────────────

  async getByOrderId(orderId: string): Promise<SwapOrder | null> {
    try {
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE order_id = ? LIMIT 1`,
        [orderId],
      );
      return rows[0] ? rowToSwapOrder(rows[0]) : null;
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching order by ID:', error);
      return null;
    }
  }

  /** The ids among `orderIds` that have a row, in one query. */
  async getExistingOrderIds(orderIds: string[]): Promise<Set<string>> {
    if (orderIds.length === 0) return new Set();
    try {
      const rows = await databaseService.query(
        `SELECT order_id FROM ${TABLE} WHERE order_id IN (${placeholders(orderIds.length)})`,
        orderIds,
      );
      return new Set(rows.map(row => String(row.order_id)));
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching order ids:', error);
      return new Set();
    }
  }

  /**
   * Every swap created to pay this Lightning invoice, newest first. Unlike the other reads this
   * one throws: it guards against paying twice, and an unreadable table must not read as "unpaid".
   */
  async getByInvoice(invoice: string): Promise<SwapOrder[]> {
    const rows = await databaseService.query(
      `SELECT * FROM ${TABLE} WHERE invoice = ? ORDER BY created_at DESC`,
      [invoice],
    );
    return rows.map(rowToSwapOrder);
  }

  // A WAITING row past its deadline is hidden even before the lazy `markExpiredOrders()`
  // sweep flips it, so no poller is re-attached to it. Past WAITING, money has moved and
  // the row stays active however old the deadline is.
  async getActiveOrders(walletId?: string, filters?: OrderQueryFilters): Promise<SwapOrder[]> {
    return this.queryByStatuses(ACTIVE_STATUSES, walletId, filters, {
      excludeExpired: true,
    });
  }

  /**
   * Terminal orders that still owe a settlement transaction, a claim or a refund - the
   * resume sweep's second list.
   *
   * INVALID is included alongside FAILED and EXPIRED. It is written when a
   * provider does not recognise a swap, which is also what a rotated host
   * answers about one it never served, so such a row can still hold an
   * unrefunded lockup and must stay reachable from here - it appears in no
   * other query.
   *
   * A row with a recorded lockup is never aged out; the rest leave the sweep once
   * `created_at` falls behind `createdAfter`.
   */
  async getTerminalOrdersAwaitingSettlement(
    createdAfter: number,
    filters?: OrderQueryFilters,
  ): Promise<SwapOrder[]> {
    try {
      const where = [
        `status IN (${placeholders(3)})`,
        'claim_tx_hash IS NULL',
        'refund_tx_hash IS NULL',
        '(onchain_tx_hash IS NOT NULL OR created_at > ?)',
      ];
      const params: SqlParam[] = [
        SwapOrderStatus.FAILED,
        SwapOrderStatus.EXPIRED,
        SwapOrderStatus.INVALID,
        createdAfter,
      ];
      this.appendOrderQueryFilters(where, params, filters);
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching terminal orders awaiting settlement:', error);
      return [];
    }
  }

  async getHistoryOrders(walletId?: string, limit = 20, offset = 0): Promise<SwapOrder[]> {
    try {
      const where = [`status IN (${placeholders(TERMINAL_STATUSES.length)})`];
      const params: SqlParam[] = [...TERMINAL_STATUSES];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      params.push(limit, offset);
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(
          ' AND ',
        )} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching history orders:', error);
      return [];
    }
  }

  async getAllOrders(walletId?: string, limit = 50): Promise<SwapOrder[]> {
    try {
      const where = walletId ? 'WHERE wallet_id = ?' : '';
      const params: SqlParam[] = walletId ? [walletId, limit] : [limit];
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} ${where} ORDER BY created_at DESC LIMIT ?`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching all orders:', error);
      return [];
    }
  }

  async getPegOrders(walletId?: string): Promise<SwapOrder[]> {
    try {
      const where = ['swap_type IN (?, ?)'];
      const params: SqlParam[] = [SwapType.PEG_IN, SwapType.PEG_OUT];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching peg orders:', error);
      return [];
    }
  }

  async getByServiceType(serviceType: ServiceType, walletId?: string): Promise<SwapOrder[]> {
    try {
      const where = ['service_type = ?'];
      const params: SqlParam[] = [serviceType];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching orders by service type:', error);
      return [];
    }
  }

  /**
   * Search orders by query string across order ID, assets, addresses, and the
   * onchain tx hash. SQLite `LIKE` is case-insensitive for ASCII.
   */
  async searchOrders(query: string, walletId?: string): Promise<SwapOrder[]> {
    try {
      const like = `%${query}%`;
      const searchCols = [
        'order_id',
        'from_asset',
        'to_asset',
        'deposit_address',
        'settle_address',
        'onchain_tx_hash',
      ];
      const searchClause = `(${searchCols.map(c => `${c} LIKE ?`).join(' OR ')})`;
      const params: SqlParam[] = searchCols.map(() => like);
      let where = searchClause;
      if (walletId) {
        where = `wallet_id = ? AND ${searchClause}`;
        params.unshift(walletId);
      }
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where} ORDER BY created_at DESC`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error searching orders:', error);
      return [];
    }
  }

  async countByStatus(status: SwapOrderStatus, walletId?: string): Promise<number> {
    try {
      const where = ['status = ?'];
      const params: SqlParam[] = [status];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      const rows = await databaseService.query(
        `SELECT COUNT(*) AS c FROM ${TABLE} WHERE ${where.join(' AND ')}`,
        params,
      );
      return Number(rows[0]?.c ?? 0);
    } catch (error) {
      logger.error(LOG_TAG, 'Error counting orders:', error);
      return 0;
    }
  }

  /**
   * Get swap orders matching any of the given transaction hashes, checking the
   * deposit (onchain), payout, and claim hash columns. Returns a Map keyed by
   * txHash for O(1) lookup.
   *
   * Rethrows on a failed read, unlike its neighbours: an empty Map means "no swaps", and the
   * transaction list must not mistake a failed read for that.
   *
   * Scoped to one wallet: a send to another local wallet's swap deposit address (a Direct
   * Peg-In, say) carries that wallet's order's tx hash.
   */
  async getByTxHashes(txHashes: string[], walletId: string): Promise<Map<string, SwapOrder>> {
    if (txHashes.length === 0) return new Map();

    try {
      const ph = placeholders(txHashes.length);
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE}
         WHERE wallet_id = ?
           AND (onchain_tx_hash IN (${ph}) OR payout_tx_hash IN (${ph})
                OR claim_tx_hash IN (${ph}) OR refund_tx_hash IN (${ph}))`,
        [walletId, ...txHashes, ...txHashes, ...txHashes, ...txHashes],
      );

      const set = new Set(txHashes);
      const map = new Map<string, SwapOrder>();
      for (const row of rows) {
        const order = rowToSwapOrder(row);
        if (order.onchainTxHash && set.has(order.onchainTxHash))
          map.set(order.onchainTxHash, order);
        if (order.payoutTxHash && set.has(order.payoutTxHash)) map.set(order.payoutTxHash, order);
        if (order.claimTxHash && set.has(order.claimTxHash)) map.set(order.claimTxHash, order);
        if (order.refundTxHash && set.has(order.refundTxHash)) map.set(order.refundTxHash, order);
      }
      return map;
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching orders by tx hashes:', error);
      throw error;
    }
  }

  /**
   * Get active peg orders (PEG_IN or PEG_OUT) where the receive-side asset
   * matches. Used to create synthetic "pending PEG" transactions in the list
   * before GDK detects the on-chain payout transaction.
   */
  async getActivePegOrdersForAsset(toAssetId: string, walletId?: string): Promise<SwapOrder[]> {
    try {
      const where = [
        'to_asset = ?',
        'swap_type IN (?, ?)',
        `status IN (${placeholders(ACTIVE_STATUSES.length)})`,
      ];
      const params: SqlParam[] = [toAssetId, SwapType.PEG_IN, SwapType.PEG_OUT, ...ACTIVE_STATUSES];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      const orders = rows.map(rowToSwapOrder);
      if (orders.length > 0) {
        logger.log(LOG_TAG, `Active peg orders for ${toAssetId}: ${orders.length}`);
      }
      return orders;
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching active peg orders for asset:', error);
      return [];
    }
  }

  /**
   * Get recent atomic-swap orders involving the given asset (as send OR receive
   * side) created after `createdAfter`. Used to create ghost "Swapping"
   * transactions before GDK detects the on-chain swap tx. The recency bound
   * keeps a completed swap from lingering as a ghost once its tx falls out of
   * GDK's returned list.
   */
  async getRecentAtomicSwapsForAsset(
    assetId: string,
    createdAfter: number,
    walletId?: string,
  ): Promise<SwapOrder[]> {
    try {
      const where = [
        'swap_type = ?',
        '(from_asset = ? OR to_asset = ?)',
        'onchain_tx_hash IS NOT NULL',
        'created_at >= ?',
      ];
      const params: SqlParam[] = [SwapType.ATOMIC_SWAP, assetId, assetId, createdAfter];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }

      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      const orders = rows.map(rowToSwapOrder);
      if (orders.length > 0) {
        logger.log(LOG_TAG, `Recent atomic swaps for ${assetId}: ${orders.length}`);
      }
      return orders;
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching recent atomic swaps for asset:', error);
      return [];
    }
  }

  // ─── Cleanup ────────────────────────────────────────────────────────

  async delete(orderId: string): Promise<void> {
    const order = await this.getByOrderId(orderId);
    if (!order) return;
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`DELETE FROM ${TABLE} WHERE order_id = ?`, [orderId]);
    });
    logger.log(LOG_TAG, `Deleted order: ${orderId}`);
  }

  async markExpiredOrders(): Promise<number> {
    try {
      const now = Date.now();
      const stale = await databaseService.query(
        `SELECT id FROM ${TABLE} WHERE status = ? AND expires_at IS NOT NULL AND expires_at < ?`,
        [SwapOrderStatus.WAITING, now],
      );
      if (stale.length === 0) return 0;

      await databaseService.mutate([TABLE], async tx => {
        tx.execute(
          `UPDATE ${TABLE} SET status = ?, updated_at = ?
           WHERE status = ? AND expires_at IS NOT NULL AND expires_at < ?`,
          [SwapOrderStatus.EXPIRED, now, SwapOrderStatus.WAITING, now],
        );
      });
      logger.log(LOG_TAG, `Marked ${stale.length} orders as expired`);
      return stale.length;
    } catch (error) {
      logger.error(LOG_TAG, 'Error marking expired orders:', error);
      return 0;
    }
  }

  // ─── Reactive Queries (for hooks) ───────────────────────────────────

  observeActiveOrders(walletId?: string): Subscribable<SwapOrder[]> {
    return makeQuerySubscribable([TABLE], () => this.getActiveOrders(walletId));
  }

  observeAllOrders(walletId?: string, limit = 50): Subscribable<SwapOrder[]> {
    return makeQuerySubscribable([TABLE], () => this.getAllOrders(walletId, limit));
  }

  observeOrder(orderId: string): Subscribable<SwapOrder[]> {
    return makeQuerySubscribable([TABLE], async () => {
      const order = await this.getByOrderId(orderId);
      return order ? [order] : [];
    });
  }

  // ─── Shared query helpers ───────────────────────────────────────────

  private async queryByStatuses(
    statuses: SwapOrderStatus[],
    walletId?: string,
    filters?: OrderQueryFilters,
    options?: { excludeExpired?: boolean },
  ): Promise<SwapOrder[]> {
    try {
      const where = [`status IN (${placeholders(statuses.length)})`];
      const params: SqlParam[] = [...statuses];
      if (walletId) {
        where.push('wallet_id = ?');
        params.push(walletId);
      }
      if (options?.excludeExpired) {
        where.push('(status <> ? OR expires_at IS NULL OR expires_at > ?)');
        params.push(SwapOrderStatus.WAITING, Date.now());
      }
      this.appendOrderQueryFilters(where, params, filters);
      const rows = await databaseService.query(
        `SELECT * FROM ${TABLE} WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      return rows.map(rowToSwapOrder);
    } catch (error) {
      logger.error(LOG_TAG, 'Error fetching orders by status:', error);
      return [];
    }
  }

  /** Appends optional serviceType/swapType conditions to an in-progress WHERE builder. */
  private appendOrderQueryFilters(
    where: string[],
    params: SqlParam[],
    filters?: OrderQueryFilters,
  ): void {
    if (filters?.serviceType) {
      where.push('service_type = ?');
      params.push(filters.serviceType);
    }
    if (filters?.swapType) {
      const swapTypes = Array.isArray(filters.swapType) ? filters.swapType : [filters.swapType];
      where.push(`swap_type IN (${placeholders(swapTypes.length)})`);
      params.push(...swapTypes);
    }
  }
}

export const swapOrderStorage = new SwapOrderStorageService();
