/**
 * Proxied through Ankara (ankara.aquabtc.com), which injects the Changelly API
 * key server-side — no client-side auth needed.
 */

import { logger } from '../../../utils/logger';
import { getChangellyApiUrl, getAnkaraRequestHeaders } from '../../../config/urls';
import { fetchOrThrowNetworkUnavailable } from '../../errors/NetworkUnavailableError';
import { CHANGELLY_CONFIG } from './ChangellyConfig';
import type {
  ChangellyFixedRateRequest,
  ChangellyFixedQuoteResponse,
  ChangellyQuoteRequest,
  ChangellyQuoteResponse,
  ChangellyFixedOrderRequest,
  ChangellyFixedOrderResponse,
  ChangellyVariableOrderRequest,
  ChangellyVariableOrderResponse,
  ChangellyOrderStatusValue,
} from './ChangellyTypes';

const LOG_TAG = 'ChangellyClient';

/**
 * HTTP error from Changelly API with status code preserved.
 * Used by ChangellyProvider to distinguish 404 (order not found) from other errors.
 */
export class ChangellyHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ChangellyHttpError';
    this.status = status;
  }
}

export class ChangellyClient {
  private get baseUrl(): string {
    return getChangellyApiUrl();
  }

  // ============================================
  // HTTP HELPERS
  // ============================================

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const url = `${this.baseUrl}${path}`;

    logger.debug(LOG_TAG, `${method} ${path}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CHANGELLY_CONFIG.httpTimeoutMs);

    try {
      const headers = getAnkaraRequestHeaders({
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      });

      const response = await fetchOrThrowNetworkUnavailable(
        url,
        {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        },
        `${method} ${path}`,
      );

      clearTimeout(timeoutId);

      // A non-JSON body is the proxy failing rather than Changelly answering; reporting the
      // content type beats the opaque SyntaxError response.json() would throw on it.
      const contentType = response.headers.get('content-type');
      if (!contentType?.includes('application/json')) {
        const text = await response.text();
        logger.error(LOG_TAG, `Non-JSON response from ${method} ${path}`, {
          status: response.status,
          contentType,
          bodyPreview: text.substring(0, 200),
        });
        throw new Error(
          `Unexpected response type: ${contentType || 'unknown'} (HTTP ${response.status})`,
        );
      }

      const json = await response.json();

      if (!response.ok) {
        // Headline only: the rest of the body can echo the request payload, which carries addresses.
        const message = json?.message || json?.error?.message || `HTTP ${response.status}`;
        logger.error(LOG_TAG, `Error from ${method} ${path}`, { status: response.status, message });
        throw new ChangellyHttpError(response.status, message);
      }

      logger.debug(LOG_TAG, `Response from ${method} ${path}`);
      return json as T;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Request timeout: ${method} ${path}`);
      }

      throw error;
    }
  }

  /**
   * Make a request that returns plain text (not JSON).
   * Used for the status endpoint which returns a bare status string.
   */
  private async requestText(method: 'GET', path: string): Promise<string> {
    const url = `${this.baseUrl}${path}`;
    logger.log(LOG_TAG, `${method} ${path} (text)`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CHANGELLY_CONFIG.httpTimeoutMs);

    try {
      const response = await fetchOrThrowNetworkUnavailable(
        url,
        { method, headers: getAnkaraRequestHeaders(), signal: controller.signal },
        `${method} ${path}`,
      );

      clearTimeout(timeoutId);
      const text = await response.text();

      if (!response.ok) {
        logger.error(LOG_TAG, `Error from ${method} ${path}`, { status: response.status });
        throw new ChangellyHttpError(response.status, text || `HTTP ${response.status}`);
      }

      // Strip surrounding quotes and whitespace (status may come as "finished" or finished)
      const cleaned = text.replace(/^["'\s]+|["'\s]+$/g, '');
      logger.debug(LOG_TAG, `Text response from ${method} ${path}: ${cleaned}`);
      return cleaned;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Request timeout: ${method} ${path}`);
      }

      throw error;
    }
  }

  private async get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  private async post<TReq, TRes>(path: string, body: TReq): Promise<TRes> {
    return this.request<TRes>('POST', path, body);
  }

  // ============================================
  // API METHODS
  // ============================================

  async getCurrencies(): Promise<{ result: string[] }> {
    return this.get<{ result: string[] }>('/currencies');
  }

  async getPairs(req: { from?: string; to?: string }): Promise<{ from: string; to: string }[]> {
    return this.post<{ from?: string; to?: string }, { from: string; to: string }[]>('/pairs', req);
  }

  /**
   * Request a fixed-rate quote
   * POST /get-fix-rate-for-amount
   *
   * Returns a quote with rateId for creating fixed-rate orders.
   */
  async requestFixedQuote(req: ChangellyFixedRateRequest): Promise<ChangellyFixedQuoteResponse> {
    return this.post<ChangellyFixedRateRequest, ChangellyFixedQuoteResponse>(
      '/get-fix-rate-for-amount',
      req,
    );
  }

  async requestQuote(req: ChangellyQuoteRequest): Promise<ChangellyQuoteResponse[]> {
    return this.post<ChangellyQuoteRequest, ChangellyQuoteResponse[]>('/quote', req);
  }

  /**
   * Create a fixed-rate order
   * POST /create-fix-transaction
   *
   * Requires rateId from requestFixedQuote().
   */
  async createFixedOrder(req: ChangellyFixedOrderRequest): Promise<ChangellyFixedOrderResponse> {
    return this.post<ChangellyFixedOrderRequest, ChangellyFixedOrderResponse>(
      '/create-fix-transaction',
      req,
    );
  }

  async createVariableOrder(
    req: ChangellyVariableOrderRequest,
  ): Promise<ChangellyVariableOrderResponse> {
    return this.post<ChangellyVariableOrderRequest, ChangellyVariableOrderResponse>(
      '/create-transaction',
      req,
    );
  }

  /**
   * Get order status
   * GET /status/{orderId}
   *
   * Returns plain text status string (not JSON), e.g. "finished", "waiting".
   */
  async getOrderStatus(orderId: string): Promise<ChangellyOrderStatusValue> {
    const status = await this.requestText('GET', `/status/${orderId}`);
    return status as ChangellyOrderStatusValue;
  }
}

// ============================================
// SINGLETON
// ============================================

let changellyClient: ChangellyClient | null = null;

export function getChangellyClient(): ChangellyClient {
  if (!changellyClient) {
    changellyClient = new ChangellyClient();
  }
  return changellyClient;
}

export function resetChangellyClient(): void {
  changellyClient = null;
}
