/** GiftCardService — the quote-then-order checkout and provider dispatch. */

jest.mock('../../src/services/storage', () => ({
  secureStorage: {
    get: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  },
  SecureStorageKeys: {
    giftCardTbcTokens: (walletId: string) => `giftcard_tbc_tokens_${walletId}`,
  },
}));

import { GiftCardService } from '../../src/services/giftCards/GiftCardService';
import { GiftCardPriceChangedError } from '../../src/services/giftCards/payment/errors';
import { GiftCardPaymentMethodId } from '../../src/services/giftCards/payment/types';
import type { GiftCardProvider } from '../../src/services/giftCards/GiftCardProvider';
import { EMPTY_GIFT_CARD_CONTACT } from '../../src/services/giftCards/giftCardContact';
import { GiftCardProviderId, type GiftCardProduct } from '../../src/services/giftCards/types';

const product: GiftCardProduct = {
  id: 'GiftCard_1',
  name: 'Test Card',
  amounts: { fixed: [25, 50], ranges: [] },
  priceRange: { min: 25, max: 50 },
  currency: 'USD',
  currencySymbol: '$',
  discountPercentage: 2,
  description: [],
  categories: [],
  countries: ['US'],
};

const quote = { amount: 40000, discount: 800, discountFiat: 0.5 };
const order = {
  uuid: 'order-uuid',
  payment: { method: GiftCardPaymentMethodId.ON_CHAIN, address: 'bc1qexample', amount: 40000 },
};

function makeProvider(
  paymentMethods: GiftCardPaymentMethodId[] = [GiftCardPaymentMethodId.ON_CHAIN],
) {
  return {
    id: GiftCardProviderId.TBC,
    paymentMethods,
    collectsContact: true,
    listProducts: jest.fn(),
    getProduct: jest.fn(),
    quote: jest.fn().mockResolvedValue(quote),
    createOrder: jest.fn().mockResolvedValue(order),
    listOrders: jest.fn(),
    clearWallet: jest.fn().mockResolvedValue(undefined),
  };
}

const serviceWith = (providers: Record<string, GiftCardProvider>) =>
  new GiftCardService(providers as Record<GiftCardProviderId, GiftCardProvider>);

describe('prepareCheckout', () => {
  it('quotes first, reports the quote, then creates the order with the contact', async () => {
    const provider = makeProvider();
    const service = serviceWith({ [GiftCardProviderId.TBC]: provider });
    const onQuote = jest.fn();

    const checkout = await service.prepareCheckout(
      GiftCardProviderId.TBC,
      'wallet-1',
      product,
      25,
      EMPTY_GIFT_CARD_CONTACT,
      GiftCardPaymentMethodId.ON_CHAIN,
      onQuote,
    );

    expect(provider.quote).toHaveBeenCalledWith('wallet-1', product, 25);
    expect(onQuote).toHaveBeenCalledWith(quote);
    expect(provider.createOrder).toHaveBeenCalledWith(
      'wallet-1',
      product,
      25,
      EMPTY_GIFT_CARD_CONTACT,
    );
    expect(onQuote.mock.invocationCallOrder[0]).toBeLessThan(
      provider.createOrder.mock.invocationCallOrder[0],
    );
    expect(checkout).toEqual({ quote, order });
  });

  it('propagates a quote failure without creating an order', async () => {
    const provider = makeProvider();
    provider.quote.mockRejectedValue(new Error('quote failed'));
    const service = serviceWith({ [GiftCardProviderId.TBC]: provider });

    await expect(
      service.prepareCheckout(
        GiftCardProviderId.TBC,
        'wallet-1',
        product,
        25,
        EMPTY_GIFT_CARD_CONTACT,
        GiftCardPaymentMethodId.ON_CHAIN,
      ),
    ).rejects.toThrow('quote failed');
    expect(provider.createOrder).not.toHaveBeenCalled();
  });

  it('refuses a method the provider does not list, before asking it for a quote', async () => {
    const provider = makeProvider();
    const service = serviceWith({ [GiftCardProviderId.TBC]: provider });

    await expect(
      service.prepareCheckout(
        GiftCardProviderId.TBC,
        'wallet-1',
        product,
        25,
        EMPTY_GIFT_CARD_CONTACT,
        GiftCardPaymentMethodId.LIGHTNING,
      ),
    ).rejects.toThrow('does not accept lightning');
    expect(provider.quote).not.toHaveBeenCalled();
  });

  it('rejects an order whose payment is for a different method than the one chosen', async () => {
    const provider = makeProvider([
      GiftCardPaymentMethodId.ON_CHAIN,
      GiftCardPaymentMethodId.LIGHTNING,
    ]);
    const service = serviceWith({ [GiftCardProviderId.TBC]: provider });

    await expect(
      service.prepareCheckout(
        GiftCardProviderId.TBC,
        'wallet-1',
        product,
        25,
        EMPTY_GIFT_CARD_CONTACT,
        GiftCardPaymentMethodId.LIGHTNING,
      ),
    ).rejects.toThrow('returned a onChain order for lightning');
  });

  const checkoutAt = (orderedAmount: number) => {
    const provider = makeProvider();
    provider.createOrder.mockResolvedValue({
      ...order,
      payment: { ...order.payment, amount: orderedAmount },
    });
    return serviceWith({ [GiftCardProviderId.TBC]: provider }).prepareCheckout(
      GiftCardProviderId.TBC,
      'wallet-1',
      product,
      25,
      EMPTY_GIFT_CARD_CONTACT,
      GiftCardPaymentMethodId.ON_CHAIN,
    );
  };

  it('stops when the order asks for more than 1% above the quote the user saw', async () => {
    await expect(checkoutAt(quote.amount * 1.01 + 1)).rejects.toBeInstanceOf(
      GiftCardPriceChangedError,
    );
  });

  it('accepts an order up to 1% above the quote', async () => {
    await expect(checkoutAt(quote.amount * 1.01)).resolves.toMatchObject({
      order: { payment: { amount: quote.amount * 1.01 } },
    });
  });
});

describe('clearProviderSessions', () => {
  it('clears every provider and still reports a failure', async () => {
    const failing = makeProvider();
    failing.clearWallet.mockRejectedValue(new Error('keychain unavailable'));
    const other = makeProvider();
    const service = serviceWith({ [GiftCardProviderId.TBC]: failing, other });

    await expect(service.clearProviderSessions('wallet-1')).rejects.toThrow('keychain unavailable');
    expect(other.clearWallet).toHaveBeenCalledWith('wallet-1');
  });
});
