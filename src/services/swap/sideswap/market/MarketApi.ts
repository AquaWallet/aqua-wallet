/**
 * SideSwap market API client — wraps the shared WebSocket with the `market` envelope.
 */

import { EventEmitter } from 'events';
import { logger } from '../../../../utils/logger';
import { WEBSOCKET_CONFIG } from '../SideSwapConfig';
import type { SideSwapWebSocket } from '../SideSwapWebSocket';
import type {
  GetQuoteParams,
  GetQuoteResult,
  ListMarketsResult,
  MarketQuoteNotification,
  StartQuotesParams,
  StartQuotesResult,
  TakerSignParams,
  TakerSignResult,
} from './MarketTypes';

const LOG_TAG = 'MarketApi';

export class MarketApi extends EventEmitter {
  /**
   * One active `start_quotes` subscription at a time (matches `stop_quotes`, which
   * stops the session stream). `latestQuote` covers the race before waitForQuote.
   */
  private activeQuoteSubId: number | null = null;
  private latestQuote: MarketQuoteNotification | null = null;

  constructor(private readonly ws: SideSwapWebSocket) {
    super();
    this.ws.on('marketQuote', this.onMarketQuote);
  }

  private onMarketQuote = (quote: MarketQuoteNotification): void => {
    if (this.activeQuoteSubId === quote.quote_sub_id) {
      this.latestQuote = quote;
    }
    this.emit('quote', quote);
  };

  /** Detach from the shared WebSocket (e.g. tests / provider teardown). */
  destroy(): void {
    this.ws.off('marketQuote', this.onMarketQuote);
    this.clearQuoteBuffer();
    this.removeAllListeners();
  }

  private clearQuoteBuffer(): void {
    this.activeQuoteSubId = null;
    this.latestQuote = null;
  }

  async listMarkets(): Promise<ListMarketsResult> {
    return this.ws.callMarket<ListMarketsResult>('list_markets', {});
  }

  async startQuotes(params: StartQuotesParams): Promise<StartQuotesResult> {
    const result = await this.ws.callMarket<StartQuotesResult>('start_quotes', params);
    this.activeQuoteSubId = result.quote_sub_id;
    this.latestQuote = null;
    return result;
  }

  async stopQuotes(): Promise<void> {
    try {
      await this.ws.callMarket<Record<string, never>>('stop_quotes', {});
    } finally {
      this.clearQuoteBuffer();
    }
  }

  async getQuote(params: GetQuoteParams): Promise<GetQuoteResult> {
    return this.ws.callMarket<GetQuoteResult>('get_quote', params);
  }

  async takerSign(params: TakerSignParams): Promise<TakerSignResult> {
    return this.ws.callMarket<TakerSignResult>('taker_sign', params);
  }

  /**
   * Listen to every notification of one `start_quotes` subscription (SideSwap re-quotes
   * about every 5 s). A quote buffered before the call is delivered first. Returns the
   * unsubscribe function.
   */
  subscribeQuotes(
    quoteSubId: number,
    listener: (quote: MarketQuoteNotification) => void,
  ): () => void {
    const onQuote = (quote: MarketQuoteNotification): void => {
      if (quote.quote_sub_id === quoteSubId) {
        listener(quote);
      }
    };
    this.on('quote', onQuote);

    if (this.latestQuote?.quote_sub_id === quoteSubId) {
      const buffered = this.latestQuote;
      this.latestQuote = null;
      listener(buffered);
    }

    return () => {
      this.off('quote', onQuote);
    };
  }

  /**
   * Wait for a quote notification, optionally matching `quote_sub_id`.
   * If a matching quote already arrived (buffered), resolves immediately.
   */
  waitForQuote(options?: {
    quoteSubId?: number;
    timeoutMs?: number;
  }): Promise<MarketQuoteNotification> {
    const timeoutMs = options?.timeoutMs ?? WEBSOCKET_CONFIG.requestTimeoutMs;
    const quoteSubId = options?.quoteSubId;

    if (
      quoteSubId != null &&
      this.latestQuote != null &&
      this.latestQuote.quote_sub_id === quoteSubId
    ) {
      const buffered = this.latestQuote;
      this.latestQuote = null;
      return Promise.resolve(buffered);
    }

    return new Promise((resolve, reject) => {
      const onQuote = (quote: MarketQuoteNotification): void => {
        if (quoteSubId != null && quote.quote_sub_id !== quoteSubId) {
          return;
        }
        cleanup();
        if (this.latestQuote?.quote_sub_id === quote.quote_sub_id) {
          this.latestQuote = null;
        }
        resolve(quote);
      };

      const onTimeout = (): void => {
        cleanup();
        reject(new Error('Timed out waiting for market quote'));
      };

      const cleanup = (): void => {
        clearTimeout(timer);
        this.off('quote', onQuote);
      };

      const timer = setTimeout(onTimeout, timeoutMs);
      this.on('quote', onQuote);
      logger.log(LOG_TAG, `Waiting for quote${quoteSubId != null ? ` sub=${quoteSubId}` : ''}`);
    });
  }
}
