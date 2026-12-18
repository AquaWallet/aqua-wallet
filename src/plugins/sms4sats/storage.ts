import { logger } from '../../utils/logger';
import type { PluginDatabaseAPI, PluginSecureStorageAPI } from '../PluginContext';
import type { Sms4SatsActiveOrder, Sms4SatsCheckoutIntent } from './types';
import { SMS4SATS_TABLE } from './schema';

const LOG_TAG = 'Sms4SatsStorage';

function isStoredOrder(input: unknown): input is Sms4SatsActiveOrder {
  const value = input as Partial<Sms4SatsActiveOrder> | null;
  if (
    !value ||
    typeof value.walletId !== 'string' ||
    typeof value.orderId !== 'string' ||
    typeof value.accessToken !== 'string' ||
    !value.accessToken ||
    typeof value.invoice !== 'string' ||
    !value.invoice ||
    typeof value.createdAt !== 'number' ||
    !Number.isFinite(value.createdAt) ||
    !value.snapshot ||
    value.snapshot.orderId !== value.orderId ||
    typeof value.snapshot.status !== 'string' ||
    !value.snapshot.cancellation ||
    typeof value.snapshot.cancellation.eligible !== 'boolean' ||
    !Array.isArray(value.snapshot.messages) ||
    !value.snapshot.messages.every(
      message =>
        message &&
        typeof message.id === 'string' &&
        (message.code == null || typeof message.code === 'string') &&
        (message.receivedAt == null || Number.isFinite(Date.parse(message.receivedAt))),
    ) ||
    !value.country ||
    typeof value.country.id !== 'string' ||
    typeof value.country.name !== 'string' ||
    !value.service ||
    typeof value.service.code !== 'string' ||
    typeof value.service.name !== 'string' ||
    typeof value.priceSats !== 'number' ||
    !Number.isSafeInteger(value.priceSats) ||
    value.priceSats <= 0 ||
    value.snapshot.priceSats !== value.priceSats ||
    value.snapshot.service !== value.service.code ||
    typeof value.paymentStarted !== 'boolean' ||
    (value.paymentRetrySwapId !== undefined &&
      (typeof value.paymentRetrySwapId !== 'string' || !value.paymentRetrySwapId)) ||
    (value.paymentNeedsNewInvoice !== undefined &&
      typeof value.paymentNeedsNewInvoice !== 'boolean')
  )
    return false;
  return true;
}

export class Sms4SatsStorage {
  unreadableOrderIds: string[] = [];

  constructor(
    private readonly db: PluginDatabaseAPI,
    private readonly secureStorage: PluginSecureStorageAPI,
  ) {}

  private async read(walletId: string, key: string): Promise<unknown> {
    const value = await this.secureStorage.get(walletId, key);
    return value === null ? null : JSON.parse(value);
  }

  async save(order: Sms4SatsActiveOrder): Promise<void> {
    if (!isStoredOrder(order)) throw new Error('SMS4Sats stored order is invalid');
    // The database is only an index. Invoices, capabilities, phone numbers and SMS stay in Keychain/Keystore.
    await this.secureStorage.save(order.walletId, 'order:' + order.orderId, JSON.stringify(order));
    await this.db.upsert(SMS4SATS_TABLE, { order_id: order.orderId, wallet_id: order.walletId }, [
      'order_id',
    ]);
  }

  async load(walletId: string): Promise<Sms4SatsActiveOrder[]> {
    const rows = await this.db.select(SMS4SATS_TABLE, {
      where: { wallet_id: walletId },
      orderBy: { column: 'created_at', direction: 'DESC' },
    });
    const orders: Sms4SatsActiveOrder[] = [];
    this.unreadableOrderIds = [];
    for (const row of rows) {
      try {
        const value = await this.read(walletId, 'order:' + String(row.order_id));
        if (isStoredOrder(value) && value.walletId === walletId && value.orderId === row.order_id)
          orders.push(value);
        else {
          this.unreadableOrderIds.push(String(row.order_id));
          logger.warn(LOG_TAG, 'Stored order unavailable');
        }
      } catch {
        this.unreadableOrderIds.push(String(row.order_id));
        logger.warn(LOG_TAG, 'Secure order read failed');
        // Keep the index for a later retry if Keychain is temporarily unavailable.
      }
    }
    return orders;
  }

  async forgetUnreadableOrders(
    walletId: string,
    orderIds: readonly string[],
    isCurrent: () => boolean,
  ): Promise<void> {
    // Re-read before forgetting: temporary Keychain failures must not discard recovered orders.
    const fresh = new Sms4SatsStorage(this.db, this.secureStorage);
    await fresh.load(walletId);
    for (const orderId of fresh.unreadableOrderIds) {
      if (!isCurrent()) return;
      if (orderIds.includes(orderId))
        await this.db.remove(SMS4SATS_TABLE, { wallet_id: walletId, order_id: orderId });
    }
  }

  async saveIntent(walletId: string, intent: Sms4SatsCheckoutIntent): Promise<void> {
    await this.secureStorage.save(walletId, 'checkout', JSON.stringify(intent));
  }
  async loadIntent(walletId: string): Promise<Sms4SatsCheckoutIntent | null> {
    const value = (await this.read(walletId, 'checkout')) as Partial<Sms4SatsCheckoutIntent> | null;
    if (value === null) return null;
    if (
      !value ||
      typeof value.idempotencyKey !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value.idempotencyKey,
      ) ||
      !value.country ||
      typeof value.country.id !== 'string' ||
      typeof value.country.name !== 'string' ||
      !value.service ||
      typeof value.service.code !== 'string' ||
      typeof value.service.name !== 'string'
    )
      throw new Error('SMS4Sats checkout recovery failed');
    return value as Sms4SatsCheckoutIntent;
  }
  async clearIntent(walletId: string): Promise<void> {
    await this.secureStorage.delete(walletId, 'checkout');
  }
  async delete(order: Sms4SatsActiveOrder): Promise<void> {
    await this.db.remove(SMS4SATS_TABLE, { order_id: order.orderId, wallet_id: order.walletId });
    await this.secureStorage.delete(order.walletId, 'order:' + order.orderId);
  }
}
