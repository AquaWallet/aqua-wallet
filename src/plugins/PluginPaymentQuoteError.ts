import type { LocalizableError } from '../services/errors/LocalizableError';

export type PluginPaymentQuoteFailure = 'insufficientFunds' | 'temporary' | 'unavailable';

export class PluginPaymentQuoteError extends Error {
  constructor(readonly reason: PluginPaymentQuoteFailure, readonly localized?: LocalizableError) {
    super('Plugin payment quote unavailable');
    this.name = 'PluginPaymentQuoteError';
  }
}

export function isRetryableHttpStatus(status: number): boolean {
  return [408, 429, 500, 502, 503, 504].includes(status);
}
