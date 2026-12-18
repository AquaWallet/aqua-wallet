import { t } from '../../i18n';
import type {
  ErrorLocalizationContext,
  LocalizableError,
} from '../../services/errors/LocalizableError';
import {
  isNetworkUnavailableError,
  fetchOrThrowNetworkUnavailable,
} from '../../services/errors/NetworkUnavailableError';
import { isRetryableHttpStatus } from '../PluginPaymentQuoteError';
import { SMS4SATS_API_BASE_URL } from './urls';
import type {
  Sms4SatsCountry,
  Sms4SatsCreateOrderRequest,
  Sms4SatsCreateOrderResponse,
  Sms4SatsOrderSnapshot,
  Sms4SatsService,
} from './types';

import { abortError, retryDelay, waitForRetry } from './retry';

export type Sms4SatsApi = Pick<Sms4SatsApiClient, keyof Sms4SatsApiClient>;

const ROOT = '/v2/receive-sms';
const TIMEOUT = 20000;
const QUOTE_ATTEMPTS = 3;

export function isRetryableSms4SatsQuoteError(error: unknown): boolean {
  if (error instanceof Sms4SatsHttpError)
    return error.code !== 'INVALID_RESPONSE' && isRetryableHttpStatus(error.status);
  return (
    isNetworkUnavailableError(error) ||
    error instanceof TypeError ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

export class Sms4SatsHttpError extends Error implements LocalizableError {
  constructor(readonly status: number, readonly code: string, readonly retryAfterMs = 0) {
    super(code);
    this.name = 'Sms4SatsHttpError';
  }
  toLocalizedMessage({ t: translate }: ErrorLocalizationContext): string {
    if (this.code === 'STORAGE_UNAVAILABLE') return translate('sms4satsStorageUnavailable');
    if (this.code === 'NEW_INVOICE_REQUIRED') return translate('sms4satsNewInvoiceRequired');
    if (this.code === 'PAYMENT_REFUSED') return translate('sms4satsPaymentRefused');
    if (this.code === 'INVALID_RESPONSE') return translate('sms4satsInvalidResponse');
    if (this.code === 'ORDER_DETAILS_CHANGED') return translate('sms4satsOrderDetailsChanged');
    if (this.code === 'INVALID_INVOICE') return translate('sms4satsInvalidInvoice');
    if (this.code === 'INSUFFICIENT_FUNDS') return translate('sms4satsNotEnoughFunds');
    if (this.code === 'PRICE_CHANGED') return translate('sms4satsPriceChanged');
    if (this.code === 'CHECKOUT_PENDING') return translate('sms4satsCheckoutPending');
    if (this.code === 'UNAVAILABLE') return translate('sms4satsServiceUnavailable');
    if (this.status === 401 || this.status === 403) return translate('sms4satsOrderAccessFailed');
    if (this.status === 429) return translate('sms4satsRateLimited');
    if (this.status >= 500) return translate('sms4satsReconciliationPending');
    if (this.code === 'CANCEL_NOT_AVAILABLE_YET' || this.code === 'ORDER_NOT_CANCELLABLE')
      return translate('sms4satsUnableToCancel');
    return translate('sms4satsRequestFailed');
  }
}

export function normalizeSms4SatsError(error: unknown): string {
  if (error instanceof Sms4SatsHttpError)
    return error.toLocalizedMessage({ t, formatCrypto: () => '' });
  if (isNetworkUnavailableError(error)) return t('errorNoInternetConnection');
  if (error instanceof Error && error.name === 'AbortError') return t('sms4satsRequestTimedOut');
  // Provider/native errors can contain invoices or tokens.
  return t('sms4satsRequestFailed');
}

export function normalizeSms4SatsQuoteError(error: unknown): string {
  if (error instanceof Sms4SatsHttpError) {
    if (error.code === 'UNAVAILABLE') return t('sms4satsServiceUnavailable');
    if (error.status === 429) return t('sms4satsQuoteRateLimited');
    if (error.status >= 500) return t('sms4satsQuoteUnavailable');
    return t('sms4satsRequestFailed');
  }
  if (error instanceof Error && error.name === 'AbortError') return t('sms4satsQuoteTimedOut');
  if (isNetworkUnavailableError(error)) return t('sms4satsQuoteNetworkUnavailable');
  return normalizeSms4SatsError(error);
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
  return value as Record<string, unknown>;
}
function string(value: unknown): string {
  if (typeof value !== 'string' || !value.length)
    throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
  return value;
}
function price(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
  return value;
}
function date(value: unknown): string | null {
  if (value == null) return null;
  const result = string(value);
  if (!Number.isFinite(Date.parse(result))) throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
  return result;
}

export class Sms4SatsApiClient {
  private async request(
    method: 'GET' | 'POST',
    path: string,
    options: {
      body?: unknown;
      token?: string;
      key?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT);
    const cancel = () => controller.abort();
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) controller.abort();
    try {
      const response = await fetchOrThrowNetworkUnavailable(
        `${SMS4SATS_API_BASE_URL}${ROOT}${path}`,
        {
          method,
          headers: {
            Accept: 'application/json',
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
            ...(options.key ? { 'Idempotency-Key': options.key } : {}),
          },
          ...(options.body ? { body: JSON.stringify(options.body) } : {}),
          signal: controller.signal,
        },
        'SMS4Sats request',
      );
      const raw = await response.text();
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        value = null;
      }
      if (!response.ok) {
        const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
        const retry = response.headers.get('retry-after');
        const seconds = retry ? Number(retry) : NaN;
        const retryAfterMs = retry
          ? Number.isFinite(seconds)
            ? seconds * 1000
            : Math.max(0, Date.parse(retry) - Date.now())
          : 0;
        throw new Sms4SatsHttpError(
          response.status,
          typeof row.error === 'string' ? row.error : 'HTTP_ERROR',
          Number.isFinite(retryAfterMs) ? retryAfterMs : 0,
        );
      }
      if (value === null) throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
      return value;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
    }
  }

  async getCountries(): Promise<Sms4SatsCountry[]> {
    const row = object(await this.request('GET', '/countries'));
    if (!Array.isArray(row.countries)) throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
    return row.countries.map(value => {
      const item = object(value);
      return { id: string(item.id), name: string(item.name) };
    });
  }
  async getCatalog(country: string): Promise<Sms4SatsService[]> {
    const row = object(
      await this.request('GET', `/catalog?country=${encodeURIComponent(country)}`),
    );
    if (!Array.isArray(row.services)) throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
    return row.services.map(value => {
      const item = object(value);
      const code = string(item.code);
      return { code, name: string(item.name) };
    });
  }
  async getQuote(
    country: string,
    service: string,
    signal?: AbortSignal,
  ): Promise<{ priceSats: number; availability: number; country: string }> {
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) throw abortError();
      try {
        const row = object(
          await this.request('POST', '/quote', {
            body: { country, service },
            signal,
          }),
        );
        if (typeof row.availability !== 'number' || !Number.isSafeInteger(row.availability))
          throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
        if (row.availability <= 0) throw new Sms4SatsHttpError(409, 'UNAVAILABLE');
        return {
          priceSats: price(row.priceSats),
          availability: row.availability,
          country: string(row.country),
        };
      } catch (error) {
        if (signal?.aborted) throw abortError();
        const retry = attempt < QUOTE_ATTEMPTS && isRetryableSms4SatsQuoteError(error);
        const delay = Math.max(
          retryDelay(attempt),
          error instanceof Sms4SatsHttpError ? error.retryAfterMs : 0,
        );
        if (!retry || delay > 3000) throw error;
        await waitForRetry(delay, signal);
      }
    }
  }
  async createOrder(
    body: Sms4SatsCreateOrderRequest,
    key: string,
  ): Promise<Sms4SatsCreateOrderResponse> {
    const row = object(
      await this.request('POST', '/orders', {
        body,
        key,
      }),
    );
    return {
      orderId: string(row.orderId),
      accessToken: string(row.accessToken),
      invoice: string(row.invoice),
      priceSats: price(row.priceSats),
      status: string(row.status),
    };
  }
  private parseOrder(value: unknown, orderId: string): Sms4SatsOrderSnapshot {
    const row = object(value);
    // The v2 service omits empty optional fields, including messages on unpaid orders.
    const messages = row.messages ?? [];
    if ((row.orderId ?? row.id) !== orderId || !Array.isArray(messages))
      throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
    const cancellation = object(row.cancellation);
    if (typeof cancellation.eligible !== 'boolean')
      throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
    const createdAt = date(row.createdAt);
    if (!createdAt) throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
    return {
      orderId,
      status: string(row.status ?? row.orderStatus),
      country: string(row.country),
      countryName: typeof row.countryName === 'string' ? row.countryName.trim() || null : null,
      countryCallingCode:
        typeof row.countryCallingCode === 'string' &&
        /^\+[1-9]\d{0,2}$/.test(row.countryCallingCode)
          ? row.countryCallingCode
          : null,
      countryIsoCode:
        typeof row.countryIsoCode === 'string' && /^[A-Z]{2}$/.test(row.countryIsoCode)
          ? row.countryIsoCode
          : null,
      service: string(row.service),
      priceSats: price(row.priceSats),
      phoneNumber: typeof row.phoneNumber === 'string' ? row.phoneNumber : undefined,
      messages: messages.map(value => {
        const message = object(value);
        return {
          id: string(message.id),
          code: typeof message.code === 'string' ? message.code : undefined,
          content: typeof message.content === 'string' ? message.content : undefined,
          receivedAt: date(message.receivedAt) ?? undefined,
        };
      }),
      createdAt,
      updatedAt: date(row.updatedAt),
      paidAt: date(row.paidAt),
      expiresAt: date(row.expiresAt),
      completedAt: date(row.completedAt),
      cancellation: {
        eligible: cancellation.eligible,
        availableAt: date(cancellation.availableAt),
      },
    };
  }
  async getOrder(orderId: string, accessToken: string): Promise<Sms4SatsOrderSnapshot> {
    return this.parseOrder(
      await this.request('GET', `/orders/${encodeURIComponent(orderId)}`, { token: accessToken }),
      orderId,
    );
  }
  async cancelOrder(orderId: string, accessToken: string): Promise<Sms4SatsOrderSnapshot> {
    return this.parseOrder(
      await this.request('POST', `/orders/${encodeURIComponent(orderId)}/cancel`, {
        token: accessToken,
      }),
      orderId,
    );
  }
}
let client: Sms4SatsApiClient | null = null;
export function getSms4SatsApi(): Sms4SatsApiClient {
  return (client ??= new Sms4SatsApiClient());
}
export function resetSms4SatsApi(): void {
  client = null;
}
