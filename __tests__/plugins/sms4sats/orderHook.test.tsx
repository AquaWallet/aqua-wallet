import '../../kit/smsUiSetup';
import { act, renderHook } from '@testing-library/react-native';
import { createSmsHarness, settleSms } from '../../kit/smsHarness';
import { useSms4SatsOrder } from '../../../src/plugins/sms4sats/hooks/useSms4SatsOrder';
import { t } from '../../../src/i18n';
import { sms4SatsOrder as order } from '../../kit/models';
import { classifyPaymentQuoteError } from '../../../src/plugins/classifyPaymentQuoteError';
import { GdkError } from '../../../src/services/gdk/errors';

let harness: Awaited<ReturnType<typeof createSmsHarness>>;
beforeEach(async () => {
  jest.useFakeTimers();
  harness = await createSmsHarness(order(), [order()]);
});
afterEach(() => {
  harness.service.shutdown();
  jest.useRealTimers();
});

it('refreshes spendable funds on foreground and while focused', async () => {
  const screen = await renderHook(() => useSms4SatsOrder(harness.service), {
    wrapper: harness.Wrapper,
  });
  await act(settleSms);
  expect(screen.result.current.lbtcBalance).toBe(1000);
  harness.setBalance(2000);
  await act(async () => harness.foreground());
  expect(screen.result.current.lbtcBalance).toBe(2000);
  harness.setBalance(3000);
  await act(async () => jest.advanceTimersByTimeAsync(5000));
  expect(screen.result.current.lbtcBalance).toBe(3000);
  await screen.unmount();
});

it('recovers a dust refusal after funding and never pays while estimating', async () => {
  jest
    .mocked(harness.context.payments.getSwapQuote)
    .mockRejectedValue(
      classifyPaymentQuoteError(new GdkError('Fee change below the dust threshold')),
    );
  const screen = await renderHook(() => useSms4SatsOrder(harness.service), {
    wrapper: harness.Wrapper,
  });
  await act(settleSms);
  expect(screen.result.current.feePreviewNeedsFunds).toBe(true);
  expect(screen.result.current.feePreviewError).toBe(t('errorChangeBelowDustThreshold'));
  jest
    .mocked(harness.context.payments.getSwapQuote)
    .mockResolvedValue({ totalCost: 400, fees: 50 });
  harness.setBalance(2000);
  await act(async () => harness.foreground());
  await act(settleSms);
  expect(screen.result.current.feePreviewNeedsFunds).toBe(false);
  expect(screen.result.current.isPayFromWalletDisabled).toBe(false);
  expect(harness.context.payments.payLightningInvoice).not.toHaveBeenCalled();
  await screen.unmount();
});

it('automatically retries transient fee failures after cooldown and cleans up on blur', async () => {
  jest
    .mocked(harness.context.payments.getSwapQuote)
    .mockRejectedValue(classifyPaymentQuoteError(new TypeError('transport failed')));
  const screen = await renderHook(() => useSms4SatsOrder(harness.service), {
    wrapper: harness.Wrapper,
  });
  await act(async () => jest.advanceTimersByTimeAsync(1500));
  expect(screen.result.current.feePreviewError).toBe(t('sms4satsFeeTemporarilyUnavailable'));
  jest
    .mocked(harness.context.payments.getSwapQuote)
    .mockResolvedValue({ totalCost: 400, fees: 50 });
  await act(async () => jest.advanceTimersByTimeAsync(30000));
  expect(screen.result.current.requiredLbtcAmount).toBe(400);
  await act(async () => harness.focus(false));
  const calls = jest.mocked(harness.context.payments.getSwapQuote).mock.calls.length;
  await act(async () => jest.advanceTimersByTimeAsync(30000));
  expect(harness.context.payments.getSwapQuote).toHaveBeenCalledTimes(calls);
  await screen.unmount();
});

it('ignores a late fee estimate after leaving an order and starting another estimate', async () => {
  let finish: (value: { totalCost: number; fees: number }) => void = () => {};
  jest.mocked(harness.context.payments.getSwapQuote).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const screen = await renderHook(() => useSms4SatsOrder(harness.service), {
    wrapper: harness.Wrapper,
  });
  await act(settleSms);
  expect(screen.result.current.isLoadingEstimateFee).toBe(true);
  await act(() => harness.service.closeOrder());
  await act(async () => harness.service.openOrder('order-1'));
  await act(settleSms);
  expect(screen.result.current.requiredLbtcAmount).toBe(400);
  await act(async () => finish({ totalCost: 900, fees: 550 }));
  expect(screen.result.current.requiredLbtcAmount).toBe(400);
  expect(harness.context.payments.payLightningInvoice).not.toHaveBeenCalled();
  await screen.unmount();
});
