/** TbcProvider — TBC's catalog, quote, order and order-list shapes mapped onto the app models. */

import { TbcProvider } from '../../../src/services/giftCards/providers/tbc/TbcProvider';
import type { TbcApiClient } from '../../../src/services/giftCards/providers/tbc/TbcApiClient';
import type { TbcSession } from '../../../src/services/giftCards/providers/tbc/TbcSession';
import type { TbcGiftCardQuote } from '../../../src/services/giftCards/providers/tbc/types';
import type { GiftCardProduct } from '../../../src/services/giftCards/types';
import { GiftCardPaymentMethodId } from '../../../src/services/giftCards/payment/types';

const product: GiftCardProduct = {
  id: 'GiftCard_cea606f25016',
  name: 'Cryptosteel',
  amounts: { fixed: [100, 200, 300, 500], ranges: [] },
  priceRange: { min: 100, max: 500 },
  currency: 'USD',
  currencySymbol: '$',
  discountPercentage: 15,
  description: [],
  categories: ['Bitcoin'],
  countries: ['US'],
};

const tbcQuote: TbcGiftCardQuote = {
  fiatCost: 100,
  satsCost: 150000,
  satsBack: 0,
  donateSats: 0,
  usdBalancePaid: 0,
  satsBalancePaid: 0,
  satsBackPercentage: 15,
  bitcoinPrice: 66666,
  balanceSpendable: false,
  customerDiscountFiat: 4,
};

const bitcoinOrder = {
  address: 'bc1qexample',
  amount: 150000,
  invoice: 'lnbcexample',
  orderId: 42,
  uuid: 'order-uuid',
  satsBack: 1748,
  quoteMode: 'discount',
  customerDiscountFiat: 4,
};

const contact = {
  email: 'bob@example.com',
  recipientName: 'Bob',
  senderName: 'Alice',
  message: 'Happy birthday',
};

function makeProvider() {
  const api = {
    getOffers: jest.fn(),
    getGiftCard: jest.fn(),
    quoteCard: jest.fn(),
    purchaseBitcoin: jest.fn(),
    listOrders: jest.fn(),
  };
  // withAuth supplies a fixed access token, mirroring a valid session.
  const session = {
    withAuth: jest.fn((_walletId: string, fn: (token: string) => Promise<unknown>) =>
      fn('access-token'),
    ),
    clearTokens: jest.fn().mockResolvedValue(undefined),
  };
  const provider = new TbcProvider(
    api as unknown as TbcApiClient,
    session as unknown as TbcSession,
  );
  return { provider, api, session };
}

describe('TbcProvider commerce', () => {
  it('quotes on-chain through the session and maps the discount into sats at the quoted price', async () => {
    const { provider, api, session } = makeProvider();
    api.quoteCard.mockResolvedValue(tbcQuote);

    const quote = await provider.quote('wallet-1', product, 500);

    expect(session.withAuth).toHaveBeenCalledWith('wallet-1', expect.any(Function));
    expect(api.quoteCard).toHaveBeenCalledWith('access-token', {
      productId: product.id,
      cardValue: 500,
      quantity: 1,
      purchaseType: 'On-chain',
      quoteMode: 'discount',
    });
    // 4 / 66666 BTC, rounded to whole sats
    expect(quote).toEqual({ amount: 150000, discount: 6000, discountFiat: 4 });
  });

  it('creates the order with balances opted out and the contact mapped to giftPersonalization', async () => {
    const { provider, api } = makeProvider();
    api.purchaseBitcoin.mockResolvedValue(bitcoinOrder);

    const order = await provider.createOrder('wallet-1', product, 500, contact);

    expect(api.purchaseBitcoin).toHaveBeenCalledWith('access-token', {
      productId: product.id,
      cardValue: 500,
      quantity: 1,
      quoteMode: 'discount',
      useUsdBalance: false,
      useSatsBalance: false,
      giftPersonalization: {
        email: 'bob@example.com',
        to: 'Bob',
        from: 'Alice',
        message: 'Happy birthday',
      },
    });
    expect(order).toEqual({
      uuid: 'order-uuid',
      payment: { method: GiftCardPaymentMethodId.ON_CHAIN, address: 'bc1qexample', amount: 150000 },
    });
  });
});
