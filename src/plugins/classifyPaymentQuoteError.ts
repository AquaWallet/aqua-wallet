import { GdkError, NETWORK_NOT_INITIALIZED, gdkErrorMessageKey } from '../services/gdk/errors';
import { isNetworkUnavailableError } from '../services/errors/NetworkUnavailableError';
import { SwapProviderError, SwapProviderErrorCode } from '../services/swap/errors';
import { LwkServiceError } from '../services/lwk/LwkError';
import { PluginPaymentQuoteError, isRetryableHttpStatus } from './PluginPaymentQuoteError';

export function classifyPaymentQuoteError(error: unknown): PluginPaymentQuoteError {
  if (error instanceof PluginPaymentQuoteError) return error;
  if (error instanceof SwapProviderError) {
    const reason =
      error.code === SwapProviderErrorCode.SERVICE_UNAVAILABLE
        ? 'temporary'
        : error.code === SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS ||
          error.code === SwapProviderErrorCode.PEG_INSUFFICIENT_FEE_BALANCE
        ? 'insufficientFunds'
        : 'unavailable';
    return new PluginPaymentQuoteError(reason, error);
  }
  if (error instanceof GdkError) {
    if (error.code === NETWORK_NOT_INITIALIZED) return new PluginPaymentQuoteError('temporary');
    const key = gdkErrorMessageKey(error.code);
    if (
      key &&
      [
        'insufficientBalanceFeeMessage',
        'errorInsufficientFunds',
        'errorChangeBelowDustThreshold',
      ].includes(key)
    )
      return new PluginPaymentQuoteError('insufficientFunds', error);
    return new PluginPaymentQuoteError('unavailable', key ? error : undefined);
  }
  if (error instanceof Error && error.message.startsWith('No UTXOs found for asset '))
    return new PluginPaymentQuoteError('insufficientFunds');
  if (
    error instanceof Error &&
    error.name !== 'AnkaraTimeoutError' &&
    'status' in error &&
    typeof error.status === 'number'
  )
    return new PluginPaymentQuoteError(
      isRetryableHttpStatus(error.status) ? 'temporary' : 'unavailable',
    );
  const temporary =
    isNetworkUnavailableError(error) ||
    error instanceof LwkServiceError ||
    error instanceof TypeError ||
    (error instanceof Error &&
      (error.name === 'AbortError' || error.name === 'AnkaraTimeoutError'));
  return new PluginPaymentQuoteError(temporary ? 'temporary' : 'unavailable');
}
