import { HttpClient } from '../../../http/HttpClient';
import { getTbcBaseUrl, TBC_HTTP_TIMEOUT_MS } from './config';
import type {
  TbcAnonBitcoinOrder,
  TbcAnonPurchaseRequest,
  TbcGiftCardOffer,
  TbcGiftCardQuote,
  TbcOrder,
  TbcQuoteRequest,
  TbcTokenPair,
  TbcTokens,
} from './types';

const LOG_TAG = 'TbcApiClient';

// Some TBC responses wrap the payload as `{ result: … }`, occasionally alongside
// envelope metadata such as `{ statusCode, result }`. Only unwrap when every other
// top-level key is known metadata, so a payload that legitimately carries its own
// `result` field is never mistaken for an envelope.
const ENVELOPE_METADATA_KEYS = new Set(['statusCode']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export class TbcApiClient extends HttpClient {
  constructor(baseUrl: string | (() => string) = getTbcBaseUrl) {
    super(baseUrl, LOG_TAG, { timeoutMs: TBC_HTTP_TIMEOUT_MS });
  }

  protected unwrapResponse(json: unknown): unknown {
    if (isRecord(json) && 'result' in json) {
      const otherKeys = Object.keys(json).filter(key => key !== 'result');
      if (otherKeys.every(key => ENVELOPE_METADATA_KEYS.has(key))) {
        return json.result;
      }
    }
    return json;
  }

  // ───────────────────────── Auth ─────────────────────────

  async signUpAnon(referralCode: string): Promise<TbcTokens> {
    return this.request<TbcTokens>('GET', '/auth/sign-up-anon', {
      query: { referralCode },
    });
  }

  /** The refresh endpoint expects the raw refresh token in `Authorization`, without a `Bearer` prefix. */
  async refreshToken(refreshToken: string): Promise<TbcTokenPair> {
    return this.request<TbcTokenPair>('GET', '/auth/refresh-token', {
      authorization: refreshToken,
    });
  }

  async loginAnon(recoveryToken: string): Promise<TbcTokenPair> {
    return this.request<TbcTokenPair>('POST', '/auth/login-anon', {
      body: { recoveryToken },
    });
  }

  // ──────────────────────── Catalog ───────────────────────

  /**
   * Public: the offer catalog needs no account, so browsing provisions nothing.
   * Only the catalog routes carry the `/v2` prefix; auth and commerce live at the host root.
   */
  async getOffers(country: string): Promise<TbcGiftCardOffer[]> {
    return this.request<TbcGiftCardOffer[]>('GET', '/v2/giftcards', {
      query: { country },
    });
  }

  async getGiftCard(cardId: string): Promise<TbcGiftCardOffer> {
    return this.request<TbcGiftCardOffer>('GET', `/v2/giftcards/${encodeURIComponent(cardId)}`);
  }

  // ─────────────────────── Commerce ───────────────────────

  async quoteCard(accessToken: string, req: TbcQuoteRequest): Promise<TbcGiftCardQuote> {
    return this.request<TbcGiftCardQuote>('POST', '/v2/giftcards/quote', {
      token: accessToken,
      body: req,
    });
  }

  async purchaseBitcoin(
    accessToken: string,
    req: TbcAnonPurchaseRequest,
  ): Promise<TbcAnonBitcoinOrder> {
    return this.request<TbcAnonBitcoinOrder>('POST', '/giftcards/purchase/bitcoin', {
      token: accessToken,
      body: req,
    });
  }

  async listOrders(accessToken: string): Promise<TbcOrder[]> {
    return this.request<TbcOrder[]>('GET', '/v2/giftcards/orders', { token: accessToken });
  }
}

let client: TbcApiClient | null = null;

export function getTbcApiClient(): TbcApiClient {
  if (!client) {
    client = new TbcApiClient();
  }
  return client;
}
