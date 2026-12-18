/** UseBitcoin orders live only on the phone, so these pin that a paid order and its code are never lost. */

import {
  giftCardOrderStorage,
  toPaidOrderSummaries,
  toStoredOrderDetails,
} from '../../../src/services/giftCards/GiftCardOrderStorage';
import { GiftCardPaymentMethodId } from '../../../src/services/giftCards/payment/types';
import { toOrder } from '../../../src/services/giftCards/providers/usebitcoin/mappers';
import type { UseBitcoinApiClient } from '../../../src/services/giftCards/providers/usebitcoin/UseBitcoinApiClient';
import { UseBitcoinProvider } from '../../../src/services/giftCards/providers/usebitcoin/UseBitcoinProvider';
import type {
  UseBitcoinOrder,
  UseBitcoinVariant,
} from '../../../src/services/giftCards/providers/usebitcoin/types';
import {
  GiftCardProviderId,
  type GiftCardPendingPayment,
  type GiftCardProduct,
} from '../../../src/services/giftCards/types';
import { withRealDatabase } from '../../kit/helpers';

const WALLET = 'wA';
const POLL_INTERVAL_MS = 5_000;

// BOLT11 spec example: 2500u = 250,000 sats.
const SPEC_INVOICE =
  'lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpuaztrnwngzn3kdzw5hydlzf03qdgm2hdq27cqv3agm2awhz5se903vruatfhq77w3ls4evs3ch9zw97j25emudupq63nyw24cg27h2rspfj9srp';

const product: GiftCardProduct = {
  id: 'kyash',
  name: 'Kyash Gift Code',
  amounts: { fixed: [500], ranges: [] },
  currency: 'JPY',
  currencySymbol: '',
  description: [],
  categories: [],
  countries: ['JP'],
};

const pendingPayment = (orderId: string): GiftCardPendingPayment => ({
  product,
  amount: 500,
  quote: { amount: 3965, discount: 0, discountFiat: 0 },
  order: {
    uuid: orderId,
    payment: {
      method: GiftCardPaymentMethodId.LIGHTNING,
      invoice: `lnbc-${orderId}`,
      amount: 3965,
      expiresAt: Date.now() + 5 * 60 * 1000,
    },
  },
});

const FULFILLED: UseBitcoinOrder = {
  status: 'fulfilled',
  preimage: 'preimage',
  codes: [{ redeemUrl: null, fields: [{ label: 'Code', value: 'KYASH-1234' }] }],
};

function setup() {
  const getOrder = jest.fn();
  const provider = new UseBitcoinProvider({ getOrder } as unknown as UseBitcoinApiClient);
  return { getOrder, orders: provider.deviceOrders };
}

async function stored(orderId: string) {
  const record = await giftCardOrderStorage.get({
    walletId: WALLET,
    provider: GiftCardProviderId.USEBITCOIN,
    orderId,
  });
  return record && toStoredOrderDetails(record);
}

describe('UseBitcoin orders kept on the phone (real SQL via node:sqlite mock)', () => {
  withRealDatabase();

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stores the code once a paid order is fulfilled', async () => {
    jest.useFakeTimers();
    const { getOrder, orders } = setup();
    getOrder.mockResolvedValue(FULFILLED);

    await orders.record(WALLET, pendingPayment('o1'));
    await orders.markPaid(WALLET, 'o1');
    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);

    expect(await stored('o1')).toMatchObject({
      phase: 'delivered',
      codes: [{ fields: [{ label: 'Code', value: 'KYASH-1234' }] }],
    });
  });

  it('never deletes a paid order: an expired unpaid one goes, a paid one is kept as failed', async () => {
    jest.useFakeTimers();
    const { getOrder, orders } = setup();
    getOrder.mockResolvedValue({ status: 'invalid' });

    await orders.record(WALLET, pendingPayment('unpaid'));
    await orders.record(WALLET, pendingPayment('paid'));
    await orders.markPaid(WALLET, 'paid');
    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await orders.sync(WALLET);

    expect(await stored('unpaid')).toBeNull();
    expect(await stored('paid')).toMatchObject({ phase: 'failed' });
  });

  it('keeps and shows an order that was paid but never recorded as paid (app died)', async () => {
    const { getOrder, orders } = setup();
    getOrder.mockResolvedValue(FULFILLED);

    await orders.record(WALLET, pendingPayment('o1'));
    await orders.sync(WALLET);

    const listed = toPaidOrderSummaries(
      await giftCardOrderStorage.listForWallet(WALLET, GiftCardProviderId.USEBITCOIN),
    );
    expect(listed).toMatchObject([{ uuid: 'o1', phase: 'delivered' }]);
    expect(await stored('o1')).toMatchObject({
      codes: [{ fields: [{ value: 'KYASH-1234' }] }],
    });
  });
});

describe('paying a UseBitcoin order', () => {
  it('pays the amount its invoice asks for, and refuses an invoice it cannot read', () => {
    const expiresAt = '2026-04-01T12:05:00Z';

    expect(toOrder({ orderId: 'o1', bolt11: SPEC_INVOICE, expiresAt }).payment).toMatchObject({
      method: GiftCardPaymentMethodId.LIGHTNING,
      invoice: SPEC_INVOICE,
      amount: 250_000,
    });
    expect(() => toOrder({ orderId: 'o2', bolt11: 'not-an-invoice', expiresAt })).toThrow();
  });

  it('buys the in-stock variant whose face value is the chosen amount', async () => {
    const variant = (sku: string, priceJpy: number, stock: number): UseBitcoinVariant => ({
      name: `${priceJpy} JPY`,
      sku,
      priceJpy,
      priceSats: priceJpy * 8,
      salePercent: 0,
      stock,
      imageUrls: [],
    });
    const getProducts = jest.fn().mockResolvedValue([
      {
        slug: product.id,
        name: product.name,
        description: '',
        imageUrls: [],
        variants: [
          variant('sku-1000-sold-out', 1000, 0),
          variant('sku-500', 500, 3),
          variant('sku-1000', 1000, 2),
        ],
      },
    ]);
    const createInvoice = jest.fn().mockResolvedValue({
      orderId: 'o1',
      bolt11: SPEC_INVOICE,
      expiresAt: '2026-04-01T12:05:00Z',
    });
    const provider = new UseBitcoinProvider({
      getProducts,
      createInvoice,
    } as unknown as UseBitcoinApiClient);

    await provider.createOrder(WALLET, product, 1000);

    expect(createInvoice).toHaveBeenCalledWith({ sku: 'sku-1000', quantity: 1 });
  });
});
