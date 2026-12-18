import { logger } from '../../../utils/logger';
import { fetchOrThrowNetworkUnavailable } from '../../errors/NetworkUnavailableError';
import { SIDESHIFT_CONFIG } from './SideShiftConfig';
import type {
  SideShiftPermissionsResponse,
  SideShiftPairInfo,
  SideShiftQuoteRequest,
  SideShiftQuoteResponse,
  SideShiftVariableOrderRequest,
  SideShiftVariableOrderResponse,
  SideShiftFixedOrderRequest,
  SideShiftFixedOrderResponse,
  SideShiftOrderStatusResponse,
  SideShiftApiError,
} from './SideShiftTypes';

const LOG_TAG = 'SideShiftClient';

/**
 * HTTP error from SideShift API with status code preserved.
 * Used by SideShiftProvider to distinguish 404 (order not found) from other errors.
 */
export class SideShiftHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'SideShiftHttpError';
    this.status = status;
  }
}

export class SideShiftClient {
  private readonly baseUrl: string;

  constructor() {
    this.baseUrl = SIDESHIFT_CONFIG.apiUrl;
  }

  // ============================================
  // HTTP HELPERS
  // ============================================

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const url = `${this.baseUrl}${path}`;

    logger.debug(LOG_TAG, `${method} ${path}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), SIDESHIFT_CONFIG.httpTimeoutMs);

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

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
        const error = json as SideShiftApiError;
        const message = error?.error?.message || `HTTP ${response.status}`;
        logger.error(LOG_TAG, `Error from ${method} ${path}`, { status: response.status, message });
        throw new SideShiftHttpError(response.status, message);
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

  private async get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  private async post<TReq, TRes>(path: string, body: TReq): Promise<TRes> {
    return this.request<TRes>('POST', path, body);
  }

  // ============================================
  // API METHODS
  // ============================================

  /**
   * Check geo-blocking permissions
   * GET /permissions
   */
  async checkPermissions(): Promise<SideShiftPermissionsResponse> {
    return this.get<SideShiftPermissionsResponse>('/permissions');
  }

  /**
   * Get pair info (rate + min/max limits)
   * GET /pair/{fromId}/{toId}
   *
   * @param fromId - SideShift asset ID (e.g., "usdt-ethereum")
   * @param toId - SideShift asset ID (e.g., "usdt-liquid")
   */
  async getPairInfo(fromId: string, toId: string): Promise<SideShiftPairInfo> {
    return this.get<SideShiftPairInfo>(
      `/pair/${fromId}/${toId}?affiliateId=${SIDESHIFT_CONFIG.affiliateId}`,
    );
  }

  /**
   * Request a fixed-rate quote
   * POST /quotes
   */
  async requestQuote(request: SideShiftQuoteRequest): Promise<SideShiftQuoteResponse> {
    return this.post<SideShiftQuoteRequest, SideShiftQuoteResponse>('/quotes', request);
  }

  /**
   * Create a variable-rate order (no amount locked)
   * POST /shifts/variable
   */
  async createVariableOrder(
    request: SideShiftVariableOrderRequest,
  ): Promise<SideShiftVariableOrderResponse> {
    return this.post<SideShiftVariableOrderRequest, SideShiftVariableOrderResponse>(
      '/shifts/variable',
      request,
    );
  }

  /**
   * Create a fixed-rate order (uses quoteId)
   * POST /shifts/fixed
   */
  async createFixedOrder(
    request: SideShiftFixedOrderRequest,
  ): Promise<SideShiftFixedOrderResponse> {
    return this.post<SideShiftFixedOrderRequest, SideShiftFixedOrderResponse>(
      '/shifts/fixed',
      request,
    );
  }

  /**
   * Get order status (for polling)
   * GET /shifts/{orderId}
   */
  async getOrderStatus(orderId: string): Promise<SideShiftOrderStatusResponse> {
    return this.get<SideShiftOrderStatusResponse>(`/shifts/${orderId}`);
  }
}

// ============================================
// SINGLETON
// ============================================

let sideShiftClient: SideShiftClient | null = null;

export function getSideShiftClient(): SideShiftClient {
  if (!sideShiftClient) {
    sideShiftClient = new SideShiftClient();
  }
  return sideShiftClient;
}

export function resetSideShiftClient(): void {
  sideShiftClient = null;
}
