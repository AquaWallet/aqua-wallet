import {
  buildUpsert,
  databaseService,
  giftCardOrderToColumns,
  makeQuerySubscribable,
  rowToGiftCardOrder,
  TABLES,
  type GiftCardOrderRecord,
  type Subscribable,
} from '../database';
import { logger } from '../../utils/logger';
import { toPaymentPhase } from './paymentPhase';
import {
  isGiftCardProviderId,
  type GiftCardCode,
  type GiftCardOrderDetails,
  type GiftCardOrderSummary,
  type GiftCardProviderId,
  type PaymentPhase,
} from './types';

const LOG_TAG = 'GiftCardOrderStorage';

/** A provider's order id may be enough to fetch the codes, so logs carry only its tail. */
export const orderIdForLog = (orderId: string): string => `order …${orderId.slice(-4)}`;
const TABLE = TABLES.giftCardOrders;

const KEY_COLUMNS = ['wallet_id', 'provider', 'order_id'] as const;
const KEY_WHERE = KEY_COLUMNS.map(column => `${column} = ?`).join(' AND ');

export interface GiftCardOrderKey {
  walletId: string;
  provider: GiftCardProviderId;
  orderId: string;
}

function keyParams({ walletId, provider, orderId }: GiftCardOrderKey): string[] {
  return [walletId, provider, orderId];
}

interface NewGiftCardOrder extends GiftCardOrderKey {
  cardId: string;
  name: string;
  imageUrl?: string;
  amountFiat: number;
  currency: string;
  amount: number;
  discount: number;
  invoice: string;
  expiresAt: number;
}

interface GiftCardOrderUpdate {
  phase?: PaymentPhase;
  paidAt?: number;
  codes?: GiftCardCode[];
  preimage?: string;
}

function storedCodes(record: GiftCardOrderRecord): GiftCardCode[] {
  if (!record.codesJson) {
    return [];
  }
  try {
    return JSON.parse(record.codesJson) as GiftCardCode[];
  } catch (error) {
    logger.error(
      LOG_TAG,
      `Unreadable codes for ${record.provider} ${orderIdForLog(record.orderId)}`,
      error,
    );
    return [];
  }
}

/**
 * Purchased-list rows, dated by payment. Only paid orders: an unpaid row is a payment attempt
 * that never went through. A row of a provider this build doesn't know is left out.
 */
export function toPaidOrderSummaries(records: GiftCardOrderRecord[]): GiftCardOrderSummary[] {
  return records.flatMap(record => {
    const { provider, paidAt } = record;
    if (paidAt == null || !isGiftCardProviderId(provider)) {
      return [];
    }
    return [
      {
        uuid: record.orderId,
        provider,
        name: record.name,
        logo: record.imageUrl ?? null,
        amountFiat: record.amountFiat,
        currency: record.currency,
        currencySymbol: null,
        date: paidAt,
        phase: toPaymentPhase(record.phase),
      },
    ];
  });
}

/** `null` for a provider this build doesn't know, which reads as "not found". */
export function toStoredOrderDetails(record: GiftCardOrderRecord): GiftCardOrderDetails | null {
  const { provider } = record;
  if (!isGiftCardProviderId(provider)) {
    return null;
  }
  return {
    orderId: record.orderId,
    provider,
    name: record.name,
    imageUrl: record.imageUrl,
    amountFiat: record.amountFiat,
    currency: record.currency,
    discount: record.discount,
    phase: toPaymentPhase(record.phase),
    codes: storedCodes(record),
  };
}

class GiftCardOrderStorageService {
  /** Throws on failure: an order that isn't recorded must not be paid. */
  async save(order: NewGiftCardOrder): Promise<void> {
    const { sql, params } = buildUpsert(
      TABLE,
      giftCardOrderToColumns({ ...order, phase: 'unpaid' }),
      KEY_COLUMNS,
      Date.now(),
    );
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(sql, params);
    });
  }

  async update(key: GiftCardOrderKey, { codes, ...fields }: GiftCardOrderUpdate): Promise<void> {
    const cols = giftCardOrderToColumns({
      ...fields,
      codesJson: codes ? JSON.stringify(codes) : undefined,
    });
    const assignments = Object.keys(cols).map(col => `${col} = ?`);
    assignments.push('updated_at = ?');
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`UPDATE ${TABLE} SET ${assignments.join(', ')} WHERE ${KEY_WHERE}`, [
        ...Object.values(cols),
        Date.now(),
        ...keyParams(key),
      ]);
    });
  }

  async remove(key: GiftCardOrderKey): Promise<void> {
    await databaseService.mutate([TABLE], async tx => {
      tx.execute(`DELETE FROM ${TABLE} WHERE ${KEY_WHERE}`, keyParams(key));
    });
  }

  async get(key: GiftCardOrderKey): Promise<GiftCardOrderRecord | null> {
    const rows = await databaseService.query(
      `SELECT * FROM ${TABLE} WHERE ${KEY_WHERE} LIMIT 1`,
      keyParams(key),
    );
    return rows.length > 0 ? rowToGiftCardOrder(rows[0]) : null;
  }

  /** Newest first. Includes unpaid orders; callers decide what to show. */
  async listForWallet(
    walletId: string,
    provider: GiftCardProviderId,
  ): Promise<GiftCardOrderRecord[]> {
    const rows = await databaseService.query(
      `SELECT * FROM ${TABLE} WHERE wallet_id = ? AND provider = ? ORDER BY created_at DESC`,
      [walletId, provider],
    );
    return rows.map(rowToGiftCardOrder);
  }

  // Observers catch because the emitter only logs a rejected query and never emits; get() and
  // listForWallet() stay strict since the tracker reads null as "order gone".
  observeForWallet(
    walletId: string,
    provider: GiftCardProviderId,
  ): Subscribable<GiftCardOrderRecord[]> {
    return makeQuerySubscribable([TABLE], async () => {
      try {
        return await this.listForWallet(walletId, provider);
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to list orders', error);
        return [];
      }
    });
  }

  observe(key: GiftCardOrderKey): Subscribable<GiftCardOrderRecord | null> {
    return makeQuerySubscribable([TABLE], async () => {
      try {
        return await this.get(key);
      } catch (error) {
        logger.error(LOG_TAG, `Failed to read ${orderIdForLog(key.orderId)}`, error);
        return null;
      }
    });
  }
}

export const giftCardOrderStorage = new GiftCardOrderStorageService();
