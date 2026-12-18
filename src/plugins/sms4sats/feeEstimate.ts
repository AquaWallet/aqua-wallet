import { logger } from '../../utils/logger';
import type { PluginPaymentsAPI, PluginSwapQuote } from '../PluginContext';
import type {
  ErrorLocalizationContext,
  LocalizableError,
} from '../../services/errors/LocalizableError';
import { PluginPaymentQuoteError } from '../PluginPaymentQuoteError';
import { abortError, retryDelay, waitForRetry } from './retry';

const LOG_TAG = 'Sms4SatsFeeEstimate';

export class Sms4SatsFeeError extends Error implements LocalizableError {
  constructor(
    readonly retryable: boolean,
    readonly needsFunds = false,
    private readonly localized?: LocalizableError,
  ) {
    super('SMS4Sats fee estimate unavailable');
    this.name = 'Sms4SatsFeeError';
  }
  toLocalizedMessage(ctx: ErrorLocalizationContext): string {
    if (this.localized) return this.localized.toLocalizedMessage(ctx);
    if (this.needsFunds) return ctx.t('sms4satsNotEnoughFunds');
    return ctx.t(this.retryable ? 'sms4satsFeeTemporarilyUnavailable' : 'sms4satsFeeUnavailable');
  }
}

function feeError(error: unknown): Sms4SatsFeeError {
  if (error instanceof Sms4SatsFeeError) return error;
  if (error instanceof PluginPaymentQuoteError)
    return new Sms4SatsFeeError(
      error.reason === 'temporary',
      error.reason === 'insufficientFunds',
      error.localized,
    );
  return new Sms4SatsFeeError(false);
}

export async function estimateSms4SatsFee(
  payments: PluginPaymentsAPI,
  invoice: string,
  amount: number,
  signal: AbortSignal,
  retrySwapId?: string,
): Promise<PluginSwapQuote> {
  for (let attempt = 1; ; attempt++) {
    if (signal.aborted) throw abortError();
    try {
      const quote = await payments.getSwapQuote(invoice, retrySwapId);
      if (signal.aborted) throw abortError();
      if (
        !quote ||
        !Number.isSafeInteger(quote.fees) ||
        quote.fees < 0 ||
        !Number.isSafeInteger(quote.totalCost) ||
        quote.totalCost !== amount + quote.fees
      )
        throw new Sms4SatsFeeError(false);
      return quote;
    } catch (error) {
      if (signal.aborted) throw abortError();
      const failure = feeError(error);
      if (!failure.retryable || attempt >= 3) {
        logger.warn(LOG_TAG, 'Fee estimate unavailable', {
          retryable: failure.retryable,
          needsFunds: failure.needsFunds,
        });
        throw failure;
      }
      await waitForRetry(retryDelay(attempt), signal);
    }
  }
}
