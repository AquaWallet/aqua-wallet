import { classifyPaymentQuoteError } from '../../src/plugins/classifyPaymentQuoteError';
import { PluginPaymentQuoteError } from '../../src/plugins/PluginPaymentQuoteError';
import { GdkError } from '../../src/services/gdk/errors';
import { SwapProviderError, SwapProviderErrorCode } from '../../src/services/swap/errors';

it.each([
  [new GdkError('id_insufficient_funds'), 'insufficientFunds'],
  [new GdkError('Insufficient funds for fees'), 'insufficientFunds'],
  [new GdkError('Fee change below the dust threshold'), 'insufficientFunds'],
  [new Error('No UTXOs found for asset lbtc'), 'insufficientFunds'],
  [new GdkError('Network not initialized'), 'temporary'],
  [new TypeError('Network request failed'), 'temporary'],
  [Object.assign(new Error('timeout'), { name: 'AnkaraTimeoutError', status: 0 }), 'temporary'],
  ...[408, 429, 500, 502, 503, 504].map<[Error, string]>(status => [
    Object.assign(new Error('HTTP'), { status }),
    'temporary',
  ]),
  [Object.assign(new Error('HTTP'), { status: 400 }), 'unavailable'],
  [new Error('private response'), 'unavailable'],
  [new GdkError('private native response'), 'unavailable'],
])(
  'classifies a payment adapter failure without exposing raw provider text: %s',
  (error, reason) => {
    const result = classifyPaymentQuoteError(error);
    expect(result).toBeInstanceOf(PluginPaymentQuoteError);
    expect(result.reason).toBe(reason);
    expect(result.message).not.toContain('private');
  },
);

it('preserves localized limits and recognized GDK messages', () => {
  const minimum = new SwapProviderError({
    code: SwapProviderErrorCode.BELOW_MINIMUM,
    message: 'minimum',
    minAmount: 1000,
  });
  expect(classifyPaymentQuoteError(minimum).localized).toBe(minimum);
  const funds = new GdkError('id_insufficient_funds');
  expect(classifyPaymentQuoteError(funds).localized).toBe(funds);
  expect(
    classifyPaymentQuoteError(new GdkError('private native response')).localized,
  ).toBeUndefined();
});
