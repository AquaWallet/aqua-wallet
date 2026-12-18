import { KeyedPoller } from './KeyedPoller';
import { logger } from '../../../../utils/logger';
import type { GiftCardOrderRecord } from '../../../database';
import type { GiftCardDeviceOrders } from '../../GiftCardProvider';
import {
  giftCardOrderStorage,
  orderIdForLog,
  type GiftCardOrderKey,
} from '../../GiftCardOrderStorage';
import { isFinalPaymentPhase, toPaymentPhase } from '../../paymentPhase';
import { GiftCardPaymentMethodId } from '../../payment/types';
import { GiftCardProviderId, type GiftCardPendingPayment } from '../../types';
import { toCodes } from './mappers';
import type { UseBitcoinApiClient } from './UseBitcoinApiClient';
import { UseBitcoinOrderStatus } from './types';

const LOG_TAG = 'UseBitcoinOrderTracker';

const PROVIDER = GiftCardProviderId.USEBITCOIN;

/** The swap has to pay the invoice before UseBitcoin can fulfil it; a few seconds apart is plenty. */
const POLL_INTERVAL_MS = 5_000;

/** Past this the order is left for the next Purchased-list sync to pick up. */
const MAX_POLL_MS = 30 * 60 * 1000;

const pollKey = ({ walletId, orderId }: GiftCardOrderKey) => `${walletId}:${orderId}`;

export class UseBitcoinOrderTracker implements GiftCardDeviceOrders {
  private readonly poller = new KeyedPoller({
    intervalMs: POLL_INTERVAL_MS,
    maxDurationMs: MAX_POLL_MS,
    logTag: LOG_TAG,
  });

  constructor(
    private readonly api: Pick<UseBitcoinApiClient, 'getOrder'>,
    private readonly orders: typeof giftCardOrderStorage = giftCardOrderStorage,
    private readonly now: () => number = Date.now,
  ) {}

  async record(
    walletId: string,
    { product, amount, quote, order }: GiftCardPendingPayment,
  ): Promise<void> {
    if (order.payment.method !== GiftCardPaymentMethodId.LIGHTNING) {
      throw new Error(`UseBitcoin order for ${product.id} is not a Lightning order`);
    }
    await this.orders.save({
      walletId,
      provider: PROVIDER,
      orderId: order.uuid,
      cardId: product.id,
      name: product.name,
      imageUrl: product.squareImageUrl,
      amountFiat: amount,
      currency: product.currency,
      amount: order.payment.amount,
      discount: quote.discount,
      invoice: order.payment.invoice,
      expiresAt: order.payment.expiresAt,
    });
  }

  async markPaid(walletId: string, orderId: string): Promise<void> {
    const key = { walletId, provider: PROVIDER, orderId };
    await this.orders.update(key, { phase: 'processing', paidAt: this.now() });
    this.track(key);
  }

  /**
   * Every order that can still change, including unpaid ones left by an interrupted payment.
   * A paid order that isn't final yet goes back to the poller: after a restart nothing else is
   * watching it, and a screen showing it would never see its code arrive.
   */
  async sync(walletId: string): Promise<void> {
    const open = (await this.orders.listForWallet(walletId, PROVIDER)).filter(
      record => !isFinalPaymentPhase(toPaymentPhase(record.phase)),
    );
    await Promise.all(
      open.map(async record => {
        const key = { walletId, provider: PROVIDER, orderId: record.orderId };
        if (this.poller.isPolling(pollKey(key))) {
          return;
        }
        let done = false;
        try {
          done = await this.syncOrder(key, record);
        } catch (error) {
          logger.error(LOG_TAG, `Failed to sync ${orderIdForLog(record.orderId)}`, error);
        }
        if (!done && record.paidAt != null) {
          this.track(key);
        }
      }),
    );
  }

  private track(key: GiftCardOrderKey): void {
    this.poller.start(pollKey(key), () => this.syncOrder(key), orderIdForLog(key.orderId));
  }

  /**
   * Brings one stored order up to date; true once it can't change any more. An unpaid invoice
   * that lapsed is deleted, since nothing was bought. A fulfilled one is kept and marked paid
   * even without `paidAt`: the app may have died between paying and recording it.
   */
  private async syncOrder(key: GiftCardOrderKey, known?: GiftCardOrderRecord): Promise<boolean> {
    const record = known ?? (await this.orders.get(key));
    if (!record) {
      return true;
    }
    const order = await this.api.getOrder(key.orderId);
    switch (order.status) {
      case UseBitcoinOrderStatus.FULFILLED:
        await this.orders.update(key, {
          phase: 'delivered',
          codes: toCodes(order.codes),
          preimage: order.preimage,
          paidAt: record.paidAt ?? this.now(),
        });
        return true;
      case UseBitcoinOrderStatus.INVALID:
        if (record.paidAt == null) {
          await this.orders.remove(key);
        } else {
          await this.orders.update(key, { phase: 'failed' });
        }
        return true;
      default:
        return false;
    }
  }
}
