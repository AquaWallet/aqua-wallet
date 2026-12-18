/**
 * useGiftCardPurchase — one reserved order per set of purchase inputs (method included), and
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
const onChainOrder = {
  uuid: 'order-uuid',
  payment: { method: GiftCardPaymentMethodId.ON_CHAIN, address: 'bc1qexample', amount: 40000 },
};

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
const mockOnChainPay = jest.fn();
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
    onChain: {
      id: 'onChain',
      assetIds: ['btc'],
      pay: (...args: unknown[]) => mockOnChainPay(...args),
    },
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
    switch (methodId) {
      case 'onChain':
        return { kind: 'onChain', sendFee: { selectedFee: { feeRate: 5 } }, canPay: true };
      case 'lightning':
        return {
          kind: 'lightning',
          swapFee: null,
          approvedFees: mockApprovedLnFees,
          problem: null,
          feesUnavailable: false,
          refreshFees: mockRefreshLnFees,
          canPay: mockLightningCanPay,
        };
      default:
        return { kind: 'none', canPay: false };
    }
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

const btcAsset = Asset.fromId(AssetId.BTC);
const lightningAsset = Asset.fromId(AssetId.LIGHTNING);

type Hook = Awaited<ReturnType<typeof renderHook<ReturnType<typeof useGiftCardPurchase>, unknown>>>;

async function reachConfirm(hook: Hook, amount: number, asset: Asset = btcAsset) {
  await act(() => hook.result.current.setAmount(amount));
  await act(() => hook.result.current.confirmAmount());
  await act(() => hook.result.current.setContactField('email', 'buyer@example.com'));
  await act(() => hook.result.current.confirmContact());
  await act(() => hook.result.current.selectPaymentAsset(asset));
  await waitFor(() => expect(hook.result.current.checkout.status).toBe('ready'));
}

async function renderPurchase() {
  const hook = await renderHook(() => useGiftCardPurchase(GiftCardProviderId.TBC, product.id));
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
  mockMethodIds = [GiftCardPaymentMethodId.ON_CHAIN];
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
      methodId: string,
      onQuote?: (q: typeof quote) => void,
    ) => {
      onQuote?.(quote);
      const order =
        methodId === GiftCardPaymentMethodId.LIGHTNING ? lightningOrder() : onChainOrder;
      return { quote, order };
    },
  );
});

describe('useGiftCardPurchase', () => {
  it('reserves one order for unchanged inputs, even after going back to the payment step', async () => {
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await act(() => hook.result.current.goToPreviousStep());
    await act(() => hook.result.current.selectPaymentAsset(btcAsset));

    expect(mockPrepareCheckout).toHaveBeenCalledTimes(1);
    expect(hook.result.current.checkout).toEqual({ status: 'ready', quote, order: onChainOrder });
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

  it('pays an on-chain order through its method at the selected fee rate', async () => {
    const result = { txId: 'tx-1', assetId: AssetId.BTC, amount: 40000, recipient: 'bc1qexample' };
    mockOnChainPay.mockResolvedValue(result);
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    const payment = await pay(hook);

    expect(mockOnChainPay).toHaveBeenCalledWith(onChainOrder.payment, AssetId.BTC, { feeRate: 5 });
    expect(payment).toEqual(result);
    expect(hook.result.current.payError).toBeNull();
  });

  it('marks the order paid, so returning to Confirm can never pay it again', async () => {
    mockOnChainPay.mockResolvedValue({ txId: 'tx-1' });
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await pay(hook);
    expect(hook.result.current.checkout).toEqual({
      status: 'paid',
      quote,
      order: onChainOrder,
    });

    expect(await pay(hook)).toBeNull();
    await act(() => hook.result.current.goToPreviousStep());
    await act(() => hook.result.current.selectPaymentAsset(btcAsset));
    expect(await pay(hook)).toBeNull();

    expect(mockOnChainPay).toHaveBeenCalledTimes(1);
    expect(mockPrepareCheckout).toHaveBeenCalledTimes(1);
  });

  it('pays once when confirm fires twice before the first payment settles', async () => {
    let settle: (value: unknown) => void = () => undefined;
    mockOnChainPay.mockReturnValue(new Promise(resolve => (settle = resolve)));
    const hook = await renderPurchase();
    await reachConfirm(hook, 25);

    await act(async () => {
      const first = hook.result.current.confirmPay();
      const second = hook.result.current.confirmPay();
      settle({ txId: 'tx-1' });
      await Promise.all([first, second]);
    });

    expect(mockOnChainPay).toHaveBeenCalledTimes(1);
  });

  describe('with a Lightning-paid provider', () => {
    beforeEach(() => {
      mockMethodIds = [GiftCardPaymentMethodId.ON_CHAIN, GiftCardPaymentMethodId.LIGHTNING];
    });

    it('reserves a new order when the user switches to another method', async () => {
      const hook = await renderPurchase();
      await reachConfirm(hook, 25);

      await act(() => hook.result.current.goToPreviousStep());
      await act(() => hook.result.current.selectPaymentAsset(lightningAsset));
      await waitFor(() =>
        expect(hook.result.current.checkout).toMatchObject({
          status: 'ready',
          order: { payment: { method: GiftCardPaymentMethodId.LIGHTNING } },
        }),
      );

      expect(mockPrepareCheckout).toHaveBeenCalledTimes(2);
      expect(mockPrepareCheckout.mock.calls[1][5]).toBe(GiftCardPaymentMethodId.LIGHTNING);
    });

    it('pays the invoice through the Lightning method with the fees shown, and no fee rate', async () => {
      mockLightningPay.mockResolvedValue({ txId: 'lockup-tx' });
      const hook = await renderPurchase();
      await reachConfirm(hook, 25, lightningAsset);

      await pay(hook);

      expect(mockLightningPay).toHaveBeenCalledWith(lightningOrder().payment, AssetId.LIGHTNING, {
        feeRate: undefined,
        approvedLnFees: mockApprovedLnFees,
      });
      expect(mockOnChainPay).not.toHaveBeenCalled();
    });

    it('pays nothing when the order cannot be recorded first', async () => {
      mockDeviceOrders = {
        record: jest.fn().mockRejectedValue(new Error('disk full')),
        markPaid: jest.fn(),
      };
      const hook = await renderPurchase();
      await reachConfirm(hook, 25, lightningAsset);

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
      await reachConfirm(hook, 25, lightningAsset);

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
      await reachConfirm(hook, 25, lightningAsset);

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
        await reachConfirm(hook, 25, lightningAsset);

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
      await reachConfirm(hook, 25, lightningAsset);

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
        await reachConfirm(hook, 25, lightningAsset);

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
      await reachConfirm(hook, 25, lightningAsset);

      await pay(hook);
      expect(hook.result.current.payError).toEqual(new Error('lockup broadcast failed'));
      await pay(hook);

      expect(mockPrepareCheckout).toHaveBeenCalledTimes(1);
      expect(mockLightningPay).toHaveBeenCalledTimes(2);
      expect(mockLightningPay.mock.calls[1][0]).toEqual(mockLightningPay.mock.calls[0][0]);
    });
  });
});
