/**
 * useGiftCardPaymentFee — which fee shows for the selected method and whether the order can be
 * paid. The hooks it composes are stubbed; each is tested where it lives.
 */

import { renderHook } from '@testing-library/react-native';
import { t } from '../../src/i18n';
import { useGiftCardPaymentFee } from '../../src/services/giftCards/hooks/useGiftCardPaymentFee';
import {
  GiftCardPaymentMethodId,
  type GiftCardPaymentTarget,
} from '../../src/services/giftCards/payment/types';
import { AssetId } from '../../src/services/wallet/types';

const mockUseSendFee = jest.fn();
const mockUseLnSendLimits = jest.fn();
const mockValidateLightningSendAmount = jest.fn();
const mockUseAmountValidation = jest.fn();
const mockUseLnSendLockupFee = jest.fn();
const mockRefreshLnFees = jest.fn();
const LIVE_FEES = { percentageFee: 0.001, minerFee: 19 };

jest.mock('../../src/services/fee/hooks/useSendFee', () => ({
  useSendFee: (args: unknown) => mockUseSendFee(args),
}));

jest.mock('../../src/services/swap/lightning/useLnSwapLimits', () => ({
  useLnSendLimits: (enabled: boolean) => mockUseLnSendLimits(enabled),
}));

jest.mock('../../src/services/swap/hooks/useLnSendLockupFee', () => ({
  useLnSendLockupFee: (lockupAmount: number | undefined) => mockUseLnSendLockupFee(lockupAmount),
}));

jest.mock('../../src/services/validation/useAmountValidation', () => ({
  useAmountValidation: (args: unknown) => mockUseAmountValidation(args),
}));

jest.mock('../../src/services/wallet/hooks/useWallet', () => ({
  useSpendableBalance: () => 50_000,
}));

jest.mock('../../src/services/utils/useUtils', () => ({
  useUtils: () => ({ displayUnit: 'btc', currency: 'USD' }),
}));

const onChainOrder: GiftCardPaymentTarget = {
  method: GiftCardPaymentMethodId.ON_CHAIN,
  address: 'bc1qexample',
  amount: 40_000,
};

const lightningOrder: GiftCardPaymentTarget = {
  method: GiftCardPaymentMethodId.LIGHTNING,
  invoice: 'lnbc1example',
  amount: 10_000,
  expiresAt: Date.now() + 60_000,
};

async function render(
  methodId: GiftCardPaymentMethodId | null,
  payment: GiftCardPaymentTarget | null,
  assetId: AssetId | null = null,
) {
  const hook = await renderHook(() => useGiftCardPaymentFee({ methodId, payment, assetId }));
  return hook.result.current;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSendFee.mockReturnValue({ canSend: true });
  mockValidateLightningSendAmount.mockReturnValue({ isValid: true });
  mockUseLnSendLimits.mockReturnValue({
    fees: LIVE_FEES,
    isLive: true,
    isLoading: false,
    refresh: mockRefreshLnFees,
    validateLightningSendAmount: mockValidateLightningSendAmount,
  });
  mockUseAmountValidation.mockReturnValue({ isValid: true, error: null });
  mockUseLnSendLockupFee.mockReturnValue(31);
});

describe('useGiftCardPaymentFee', () => {
  it('cannot pay before a method is chosen, and asks no Lightning host', async () => {
    expect(await render(null, null)).toEqual({ kind: 'none', canPay: false });
    expect(mockUseLnSendLimits).toHaveBeenCalledWith(false);
  });

  describe('on-chain', () => {
    it('cannot pay when no fee can be paid', async () => {
      mockUseSendFee.mockReturnValue({ canSend: false });

      expect(
        await render(GiftCardPaymentMethodId.ON_CHAIN, onChainOrder, AssetId.BTC),
      ).toMatchObject({
        canPay: false,
      });
    });
  });

  describe('Lightning', () => {
    it('totals the swap fees and the lockup fee, and can pay when limits and balance allow it', async () => {
      const fee = await render(
        GiftCardPaymentMethodId.LIGHTNING,
        lightningOrder,
        AssetId.LIGHTNING,
      );

      expect(mockUseLnSendLockupFee).toHaveBeenCalledWith(10_029);
      expect(fee).toEqual({
        kind: 'lightning',
        swapFee: { totalFee: 60, percentageFee: 0.001 },
        approvedFees: LIVE_FEES,
        problem: null,
        feesUnavailable: false,
        refreshFees: mockRefreshLnFees,
        canPay: true,
      });
    });

    it.each([
      ['while they load', true],
      ['when they could not be fetched', false],
    ])(
      'cannot pay, and shows or approves no fees, without the provider fees %s',
      async (_label, isLoading) => {
        mockUseLnSendLimits.mockReturnValue({
          fees: LIVE_FEES,
          isLive: false,
          isLoading,
          refresh: mockRefreshLnFees,
          validateLightningSendAmount: mockValidateLightningSendAmount,
        });

        const fee = await render(
          GiftCardPaymentMethodId.LIGHTNING,
          lightningOrder,
          AssetId.LIGHTNING,
        );

        expect(fee).toMatchObject({
          swapFee: null,
          approvedFees: null,
          feesUnavailable: !isLoading,
          problem: isLoading ? null : t('feeEstimationFailed'),
          canPay: false,
        });
        expect(mockUseLnSendLockupFee).toHaveBeenCalledWith(undefined);
      },
    );

    it('shows the provider fees and can still pay while the lockup fee is estimated', async () => {
      mockUseLnSendLockupFee.mockReturnValue(undefined);

      const fee = await render(
        GiftCardPaymentMethodId.LIGHTNING,
        lightningOrder,
        AssetId.LIGHTNING,
      );

      expect(fee).toMatchObject({ swapFee: { totalFee: 29 }, canPay: true });
      expect(mockUseAmountValidation).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 10_029 }),
      );
    });

    it.each([
      [
        'the swap limits refuse the amount',
        () =>
          mockValidateLightningSendAmount.mockReturnValue({ isValid: false, error: 'Below min' }),
        'Below min',
      ],
      [
        'L-BTC cannot cover the invoice plus fees',
        () => mockUseAmountValidation.mockReturnValue({ isValid: false, error: 'Not enough' }),
        'Not enough',
      ],
    ])('cannot pay when %s, and says why', async (_label, refuse, problem) => {
      refuse();

      expect(
        await render(GiftCardPaymentMethodId.LIGHTNING, lightningOrder, AssetId.LIGHTNING),
      ).toMatchObject({ problem, canPay: false });
    });

    it('checks the balance against the invoice, the swap fees and the lockup fee', async () => {
      await render(GiftCardPaymentMethodId.LIGHTNING, lightningOrder, AssetId.LIGHTNING);

      expect(mockUseAmountValidation).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 10_060, balance: 50_000 }),
      );
    });
  });
});
