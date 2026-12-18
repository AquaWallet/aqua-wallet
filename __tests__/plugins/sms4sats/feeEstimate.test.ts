import { estimateSms4SatsFee, Sms4SatsFeeError } from '../../../src/plugins/sms4sats/feeEstimate';
import { SwapProviderError, SwapProviderErrorCode } from '../../../src/services/swap/errors';
import { classifyPaymentQuoteError } from '../../../src/plugins/classifyPaymentQuoteError';
import { GdkError } from '../../../src/services/gdk/errors';
import { Asset, AssetId } from '../../../src/services/wallet/types';
import type { PluginPaymentsAPI } from '../../../src/plugins/PluginContext';
import type { ErrorLocalizationContext } from '../../../src/services/errors/LocalizableError';

const getSwapQuote = jest.fn();
const payments = { getSwapQuote } as unknown as PluginPaymentsAPI;
const localize = {
  t: (key: string, options?: { amount?: string }) =>
    `${key}${options?.amount ? `:${options.amount}` : ''}`,
  formatCrypto: (amount: number) => `${amount} sats`,
} as unknown as ErrorLocalizationContext;

describe('SMS4Sats payment fee boundary', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    getSwapQuote.mockReset();
  });
  afterEach(() => jest.useRealTimers());
  it('preserves the live payment minimum without retrying', async () => {
    getSwapQuote.mockRejectedValue(
      classifyPaymentQuoteError(
        new SwapProviderError({
          code: SwapProviderErrorCode.BELOW_MINIMUM,
          message: 'private-invoice private-token',
          minAmount: 1000,
          asset: Asset.fromId(AssetId.LBTC),
        }),
      ),
    );
    const error = await estimateSms4SatsFee(
      payments,
      'private-invoice',
      100,
      new AbortController().signal,
    ).catch(e => e);
    expect(error).toBeInstanceOf(Sms4SatsFeeError);
    expect(error.toLocalizedMessage(localize)).toBe('errorSwapAmountTooLow:1000 sats');
    expect(error.retryable).toBe(false);
    expect(getSwapQuote).toHaveBeenCalledTimes(1);
  });
  it('recovers temporary errors automatically and returns only a validated total', async () => {
    getSwapQuote
      .mockRejectedValueOnce(classifyPaymentQuoteError(new TypeError('Network request failed')))
      .mockResolvedValue({ totalCost: 150, fees: 50 });
    const promise = estimateSms4SatsFee(payments, 'invoice', 100, new AbortController().signal);
    await jest.advanceTimersByTimeAsync(500);
    await expect(promise).resolves.toEqual({ totalCost: 150, fees: 50 });
    expect(getSwapQuote).toHaveBeenCalledTimes(2);
  });
  it.each([
    Object.assign(new Error('private-response'), { name: 'AnkaraHttpError', status: 503 }),
    Object.assign(new Error('private-timeout'), { name: 'AnkaraTimeoutError', status: 0 }),
  ])('recovers transient failures from the actual payment client error shape', async error => {
    getSwapQuote
      .mockRejectedValueOnce(classifyPaymentQuoteError(error))
      .mockResolvedValue({ totalCost: 150, fees: 50 });
    const result = estimateSms4SatsFee(payments, 'invoice', 100, new AbortController().signal);
    await jest.advanceTimersByTimeAsync(500);
    await expect(result).resolves.toEqual({ totalCost: 150, fees: 50 });
    expect(getSwapQuote).toHaveBeenCalledTimes(2);
  });
  it('bounds a failed burst and cancels retry delays on exit', async () => {
    getSwapQuote.mockRejectedValue(classifyPaymentQuoteError(new TypeError('private-token')));
    const failed = estimateSms4SatsFee(
      payments,
      'invoice',
      100,
      new AbortController().signal,
    ).catch(e => e);
    await jest.advanceTimersByTimeAsync(1500);
    expect((await failed).retryable).toBe(true);
    expect(getSwapQuote).toHaveBeenCalledTimes(3);
    getSwapQuote.mockClear();
    const controller = new AbortController();
    const cancelled = estimateSms4SatsFee(payments, 'invoice', 100, controller.signal).catch(
      e => e,
    );
    await jest.advanceTimersByTimeAsync(0);
    controller.abort();
    expect((await cancelled).name).toBe('AbortError');
    await jest.advanceTimersByTimeAsync(10000);
    expect(getSwapQuote).toHaveBeenCalledTimes(1);
  });
  it.each([
    new GdkError('id_insufficient_funds'),
    new GdkError('Fee change below the dust threshold'),
    new Error('No UTXOs found for asset private-asset'),
  ])('identifies insufficient spendable funds without repeatedly dry-running', async error => {
    getSwapQuote.mockRejectedValue(classifyPaymentQuoteError(error));
    const failure = await estimateSms4SatsFee(
      payments,
      'invoice',
      100,
      new AbortController().signal,
    ).catch(e => e);
    expect(failure.needsFunds).toBe(true);
    expect(failure.retryable).toBe(false);
    expect(getSwapQuote).toHaveBeenCalledTimes(1);
  });
  it.each([
    { totalCost: NaN, fees: 10 },
    { totalCost: 150, fees: undefined },
    { totalCost: 150, fees: -50 },
    { totalCost: 150, fees: 40 },
    null,
  ])('rejects malformed estimates before rendering or enabling payment', async quote => {
    getSwapQuote.mockResolvedValue(quote);
    const error = await estimateSms4SatsFee(
      payments,
      'invoice',
      100,
      new AbortController().signal,
    ).catch(e => e);
    expect(error).toBeInstanceOf(Sms4SatsFeeError);
    expect(error.retryable).toBe(false);
    expect(getSwapQuote).toHaveBeenCalledTimes(1);
  });
});
