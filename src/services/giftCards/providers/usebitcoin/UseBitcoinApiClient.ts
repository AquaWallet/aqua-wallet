import { HttpClient } from '../../../http/HttpClient';
import { getUseBitcoinApiKey, getUseBitcoinBaseUrl } from './config';
import type {
  UseBitcoinInvoice,
  UseBitcoinInvoiceRequest,
  UseBitcoinLanguage,
  UseBitcoinOrder,
  UseBitcoinProduct,
  UseBitcoinProductsResponse,
} from './types';

const LOG_TAG = 'UseBitcoinApiClient';

const baseUrl = '/api/v1';

export class UseBitcoinApiClient extends HttpClient {
  constructor() {
    super(getUseBitcoinBaseUrl, LOG_TAG, {
      convertToCamel: true,
      headers: () => ({ Authorization: `Bearer ${getUseBitcoinApiKey()}` }),
    });
  }

  /** Every product with all its variants, so one call covers both the catalog and card details. */
  async getProducts(language: UseBitcoinLanguage): Promise<UseBitcoinProduct[]> {
    const { products } = await this.request<UseBitcoinProductsResponse>(
      'GET',
      `${baseUrl}/products`,
      { query: { language } },
    );
    return products;
  }

  createInvoice(request: UseBitcoinInvoiceRequest): Promise<UseBitcoinInvoice> {
    return this.request<UseBitcoinInvoice>('POST', `${baseUrl}/invoices`, { body: request });
  }

  /** A read despite the POST verb, which is what the API defines. */
  getOrder(orderId: string): Promise<UseBitcoinOrder> {
    return this.request<UseBitcoinOrder>(
      'POST',
      `${baseUrl}/orders/${encodeURIComponent(orderId)}`,
      // The id may unlock the codes; keep it out of logs.
      { logPath: `${baseUrl}/orders/<orderId>` },
    );
  }
}

export const usebitcoinApiClient = new UseBitcoinApiClient();
