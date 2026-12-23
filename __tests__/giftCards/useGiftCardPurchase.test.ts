/**
 * useGiftCardPurchase — one reserved order per set of purchase inputs, and
 * paying it through the selected payment method. Everything the hook composes (details,
 * favorites, fee quoting, the methods themselves) is stubbed; the checkout is covered by
 * GiftCardService.test and each method by its own test.
 */

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useGiftCardPurchase } from '../../src/services/giftCards/hooks/useGiftCardPurchase';
import { GiftCardInvoiceExpiredError } from '../../src/services/giftCards/payment/errors';
import { GiftCardPaymentMethodId } from '../../src/services/giftCards/payment/types';
import { GiftCardProviderId, type GiftCardProduct } from '../../src/services/giftCards/types';
import { Asset, AssetId } from '../../src/services/wallet/types';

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
let mockInvoiceExpiresAt = 0;
const lightningOrder = () => ({
  uuid: 'ln-order-uuid',
  payment: {
    method: GiftCardPaymentMethodId.LIGHTNING,
    invoice: 'lnbc1example',
    amount: 9639,
    expiresAt: mockInvoiceExpiresAt,
  },
});

const mockPrepareCheckout = jest.fn();
const mockLightningPay = jest.fn();
const mockApprovedLnFees = { percentageFee: 0.1, minerFee: 19 };
const mockRefreshLnFees = jest.fn();
let mockLightningCanPay = true;

let mockMethodIds: GiftCardPaymentMethodId[] = [];
let mockDeviceOrders: { record: jest.Mock; markPaid: jest.Mock } | undefined;

// The real registry pays through the wallet and swap services; these fakes record the call.
jest.mock('../../src/services/giftCards/payment', () => ({
  ...jest.requireActual('../../src/services/giftCards/payment/errors'),
  giftCardPaymentMethods: {
    lightning: {
      id: 'lightning',
      assetIds: ['lightning'],
      pay: (...args: unknown[]) => mockLightningPay(...args),
    },
  },
}));

jest.mock('../../src/services/giftCards/GiftCardService', () => ({
  giftCardService: {
    prepareCheckout: (...args: unknown[]) => mockPrepareCheckout(...args),
    paymentMethodIds: () => mockMethodIds,
    collectsContact: () => true,
    deviceOrders: () => mockDeviceOrders,
  },
}));

jest.mock('../../src/services/giftCards/hooks/useGiftCardPaymentFee', () => ({
  useGiftCardPaymentFee: ({ methodId }: { methodId: string | null }) => {
    return methodId === 'lightning'
      ? {
          kind: 'lightning',
          swapFee: null,
          approvedFees: mockApprovedLnFees,
          problem: null,
          feesUnavailable: false,
          refreshFees: mockRefreshLnFees,
          canPay: mockLightningCanPay,
        }
      : { kind: 'none', canPay: false };
  },
}));

jest.mock('../../src/services/useApp', () => ({
  useApp: () => ({ currentWallet: { id: 'wallet-1' } }),
}));

jest.mock('../../src/services/settings/hooks/useWalletSettings', () => ({
  useWalletSettings: () => ({ region: 'US' }),
}));

jest.mock('../../src/services/giftCards/hooks/useGiftCardDetails', () => ({
  useGiftCardDetails: () => ({ product, isLoading: false, error: null, retry: jest.fn() }),
}));

jest.mock('../../src/services/giftCards/hooks/useGiftCardFavoriteToggle', () => ({
  useGiftCardFavoriteToggle: () => ({ isSaved: false, toggle: jest.fn() }),
}));

const lightningAsset = Asset.fromId(AssetId.LIGHTNING);

type Hook = Awaited<ReturnType<typeof renderHook<ReturnType<typeof useGiftCardPurchase>, unknown>>>;

async function reachConfirm(hook: Hook, amount: number) {
  await act(() => hook.result.current.setAmount(amount));
  await act(() => hook.result.current.confirmAmount());
  await act(() => hook.result.current.setContactField('email', 'buyer@example.com'));
  await act(() => hook.result.current.confirmContact());
  await act(() => hook.result.current.selectPaymentAsset(lightningAsset));
  await waitFor(() => expect(hook.result.current.checkout.status).toBe('ready'));
}

async function renderPurchase() {
  const hook = await renderHook(() =>
    useGiftCardPurchase(GiftCardProviderId.USEBITCOIN, product.id),
  );
  await act(() => hook.result.current.onBuy());
  return hook;
}

async function pay(hook: Hook) {
  let payment;
  await act(async () => {
    payment = await hook.result.current.confirmPay();
  });
  return payment;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMethodIds = [GiftCardPaymentMethodId.LIGHTNING];
  mockLightningCanPay = true;
  mockDeviceOrders = undefined;
  mockInvoiceExpiresAt = Date.now() + 5 * 60 * 1000;
  mockPrepareCheckout.mockImplementation(
    async (
      _provider: unknown,
      _walletId: unknown,
      _product: unknown,
      _amount: unknown,
      _contact: unknown,
      _methodId: unknown,
      onQuote?: (q: typeof quote) => void,
    ) => {
      onQuote?.(quote);
      return { quote, order: lightningOrder() };
    },
  );
});

describe('useGiftCardPurchase', () => {
  it('reserves one order for unchanged inputs, even after going back to the payment step', async () => {
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await act(() => hook.result.current.goToPreviousStep());
    await act(() => hook.result.current.selectPaymentAsset(lightningAsset));

    expect(mockPrepareCheckout).toHaveBeenCalledTimes(1);
    expect(hook.result.current.checkout).toEqual({
      status: 'ready',
      quote,
      order: lightningOrder(),
    });
  });

  it('reserves a new order once the amount changes', async () => {
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await act(() => hook.result.current.goToPreviousStep());
    await act(() => hook.result.current.goToPreviousStep());
    await act(() => hook.result.current.goToPreviousStep());
    await reachConfirm(hook, 50);

    expect(mockPrepareCheckout).toHaveBeenCalledTimes(2);
    expect(mockPrepareCheckout.mock.calls[1][3]).toBe(50);
  });

  it('marks the order paid, so returning to Confirm can never pay it again', async () => {
    mockLightningPay.mockResolvedValue({ txId: 'lockup-tx' });
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await pay(hook);
    expect(hook.result.current.checkout).toEqual({
      status: 'paid',
      quote,
      order: lightningOrder(),
    });

    expect(await pay(hook)).toBeNull();
    await act(() => hook.result.current.goToPreviousStep());
    await act(() => hook.result.current.selectPaymentAsset(lightningAsset));
    expect(await pay(hook)).toBeNull();

    expect(mockLightningPay).toHaveBeenCalledTimes(1);
    expect(mockPrepareCheckout).toHaveBeenCalledTimes(1);
  });

  it('pays once when confirm fires twice before the first payment settles', async () => {
    let settle: (value: unknown) => void = () => undefined;
    mockLightningPay.mockReturnValue(new Promise(resolve => (settle = resolve)));
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await act(async () => {
      const first = hook.result.current.confirmPay();
      const second = hook.result.current.confirmPay();
      settle({ txId: 'tx-1' });
      await Promise.all([first, second]);
    });

    expect(mockLightningPay).toHaveBeenCalledTimes(1);
  });

  it('pays the invoice through the Lightning method with the fees shown', async () => {
    mockLightningPay.mockResolvedValue({ txId: 'lockup-tx' });
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await pay(hook);

    expect(mockLightningPay).toHaveBeenCalledWith(lightningOrder().payment, AssetId.LIGHTNING, {
      approvedLnFees: mockApprovedLnFees,
    });
  });

  it('pays nothing when the order cannot be recorded first', async () => {
    mockDeviceOrders = {
      record: jest.fn().mockRejectedValue(new Error('disk full')),
      markPaid: jest.fn(),
    };
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    expect(await pay(hook)).toBeNull();
    expect(mockLightningPay).not.toHaveBeenCalled();
    expect(mockDeviceOrders.markPaid).not.toHaveBeenCalled();
  });

  it('records the order before paying and marks it paid after', async () => {
    const devices = {
      record: jest.fn().mockResolvedValue(undefined),
      markPaid: jest.fn().mockResolvedValue(undefined),
    };
    mockDeviceOrders = devices;
    mockLightningPay.mockResolvedValue({ txId: 'lockup-tx' });
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await pay(hook);

    expect(devices.markPaid).toHaveBeenCalledWith('wallet-1', lightningOrder().uuid);
    const [recorded] = devices.record.mock.invocationCallOrder;
    const [paid] = mockLightningPay.mock.invocationCallOrder;
    const [marked] = devices.markPaid.mock.invocationCallOrder;
    expect(recorded).toBeLessThan(paid);
    expect(paid).toBeLessThan(marked);
  });

  it('does not pay while the fee check blocks it (swap limits, balance)', async () => {
    mockLightningCanPay = false;
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    expect(await pay(hook)).toBeNull();
    expect(mockLightningPay).not.toHaveBeenCalled();
  });

  it('drops an order whose invoice expires, and a retry reserves a fresh one', async () => {
    // Fake timers so expiry happens exactly when advanced, never before the order is seen.
    jest.useFakeTimers();
    try {
      const lifetime = 60_000;
      mockInvoiceExpiresAt = Date.now() + lifetime;
      const hook = await renderPurchase();
      await reachConfirm(hook, 25);

      await act(() => jest.advanceTimersByTime(lifetime));
      const checkout = hook.result.current.checkout;
      expect(checkout.status === 'error' && checkout.error).toBeInstanceOf(
        GiftCardInvoiceExpiredError,
      );

      mockInvoiceExpiresAt = Date.now() + lifetime;
      await act(() => hook.result.current.retryCheckout());
      await waitFor(() => expect(hook.result.current.checkout.status).toBe('ready'));
      expect(mockPrepareCheckout).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('treats an invoice expiring during payment the same way, not as a payment failure', async () => {
    mockLightningPay.mockRejectedValue(new GiftCardInvoiceExpiredError());
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    expect(await pay(hook)).toBeNull();

    expect(hook.result.current.payError).toBeNull();
    expect(hook.result.current.checkout.status).toBe('error');
  });

  it('never expires an order once it is paid', async () => {
    jest.useFakeTimers();
    try {
      const lifetime = 60_000;
      mockInvoiceExpiresAt = Date.now() + lifetime;
      mockLightningPay.mockResolvedValue({ txId: 'lockup-tx' });
      const hook = await renderPurchase();
      await reachConfirm(hook, 25);

      await pay(hook);
      await act(() => jest.advanceTimersByTime(lifetime));

      expect(hook.result.current.checkout.status).toBe('paid');
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the order after a failed payment, so a retry pays the same invoice', async () => {
    mockLightningPay
      .mockRejectedValueOnce(new Error('lockup broadcast failed'))
      .mockResolvedValueOnce({ txId: 'lockup-tx' });
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await pay(hook);
    expect(hook.result.current.payError).toEqual(new Error('lockup broadcast failed'));
    await pay(hook);

    expect(mockPrepareCheckout).toHaveBeenCalledTimes(1);
    expect(mockLightningPay).toHaveBeenCalledTimes(2);
    expect(mockLightningPay.mock.calls[1][0]).toEqual(mockLightningPay.mock.calls[0][0]);
  });
});
