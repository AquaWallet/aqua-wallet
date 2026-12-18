jest.mock('../../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), emit: jest.fn() },
}));

import { SideSwapWebSocket } from '../../../src/services/swap/sideswap/SideSwapWebSocket';
import { MarketApi } from '../../../src/services/swap/sideswap/market/MarketApi';
import type { MarketQuoteNotification } from '../../../src/services/swap/sideswap/market/MarketTypes';

const notify = (ws: SideSwapWebSocket, method: string, params: unknown): void =>
  (ws as unknown as { handleMessage: (e: { data: unknown }) => void }).handleMessage({
    data: JSON.stringify({ method, params }),
  });

describe('SideSwapWebSocket market routing', () => {
  it('emits marketQuote for method "market" with quote params', () => {
    const ws = new SideSwapWebSocket();
    const quotes: MarketQuoteNotification[] = [];
    ws.on('marketQuote', (q: MarketQuoteNotification) => quotes.push(q));

    const quote: MarketQuoteNotification = {
      amount: 100000,
      asset_pair: { base: 'base', quote: 'quote' },
      asset_type: 'Base',
      trade_dir: 'Sell',
      quote_sub_id: 42,
      status: {
        LowBalance: {
          available: 0,
          base_amount: 99721,
          quote_amount: 10121681500,
          server_fee: 199,
          fixed_fee: 80,
        },
      },
    };

    notify(ws, 'market', { quote });

    expect(quotes).toHaveLength(1);
    expect(quotes[0].quote_sub_id).toBe(42);
  });

  it('MarketApi.waitForQuote resolves on matching quote_sub_id', async () => {
    const ws = new SideSwapWebSocket();
    const api = new MarketApi(ws);

    const pending = api.waitForQuote({ quoteSubId: 99, timeoutMs: 1000 });

    notify(ws, 'market', {
      quote: {
        amount: 1,
        asset_pair: { base: 'a', quote: 'b' },
        asset_type: 'Base',
        trade_dir: 'Sell',
        quote_sub_id: 99,
        status: { Error: { error_msg: 'No matching orders' } },
      },
    });

    const result = await pending;
    expect(result.quote_sub_id).toBe(99);
    api.destroy();
  });

  it('MarketApi.waitForQuote resolves from buffer when quote arrived before wait', async () => {
    const ws = new SideSwapWebSocket();
    const api = new MarketApi(ws);

    jest.spyOn(ws, 'callMarket').mockResolvedValue({
      fee_asset: 'Base',
      quote_sub_id: 7,
    } as never);

    await api.startQuotes({
      asset_pair: { base: 'a', quote: 'b' },
      asset_type: 'Base',
      amount: 1,
      trade_dir: 'Sell',
      utxos: [],
      receive_address: 'recv',
      change_address: 'change',
    });

    notify(ws, 'market', {
      quote: {
        amount: 1,
        asset_pair: { base: 'a', quote: 'b' },
        asset_type: 'Base',
        trade_dir: 'Sell',
        quote_sub_id: 7,
        status: {
          LowBalance: {
            available: 0,
            base_amount: 1,
            quote_amount: 2,
            server_fee: 0,
            fixed_fee: 0,
          },
        },
      },
    });

    const result = await api.waitForQuote({ quoteSubId: 7, timeoutMs: 1000 });
    expect(result.quote_sub_id).toBe(7);
    // Consumed — a second wait should not resolve from a stale buffer entry.
    await expect(api.waitForQuote({ quoteSubId: 7, timeoutMs: 50 })).rejects.toThrow(/Timed out/);
    api.destroy();
  });

  it('MarketApi.subscribeQuotes delivers the buffered quote, then every matching one until unsubscribed', async () => {
    const ws = new SideSwapWebSocket();
    const api = new MarketApi(ws);
    jest.spyOn(ws, 'callMarket').mockResolvedValue({
      fee_asset: 'Base',
      quote_sub_id: 21,
    } as never);

    await api.startQuotes({
      asset_pair: { base: 'a', quote: 'b' },
      asset_type: 'Base',
      amount: 1,
      trade_dir: 'Sell',
      utxos: [],
      receive_address: 'recv',
      change_address: 'change',
    });

    const quoteFor = (subId: number, msg: string) => ({
      quote: {
        amount: 1,
        asset_pair: { base: 'a', quote: 'b' },
        asset_type: 'Base',
        trade_dir: 'Sell',
        quote_sub_id: subId,
        status: { Error: { error_msg: msg } },
      },
    });
    const messages = (received: MarketQuoteNotification[]) =>
      received.map(q => ('Error' in q.status && q.status.Error ? q.status.Error.error_msg : ''));

    notify(ws, 'market', quoteFor(21, 'buffered'));

    const received: MarketQuoteNotification[] = [];
    const unsubscribe = api.subscribeQuotes(21, q => received.push(q));
    notify(ws, 'market', quoteFor(21, 'second'));
    notify(ws, 'market', quoteFor(22, 'other subscription'));
    unsubscribe();
    notify(ws, 'market', quoteFor(21, 'after unsubscribe'));

    expect(messages(received)).toEqual(['buffered', 'second']);
    api.destroy();
  });

  it('MarketApi.stopQuotes clears buffered quotes so late updates do not accumulate', async () => {
    const ws = new SideSwapWebSocket();
    const api = new MarketApi(ws);

    jest.spyOn(ws, 'callMarket').mockResolvedValue({
      fee_asset: 'Base',
      quote_sub_id: 11,
    } as never);

    await api.startQuotes({
      asset_pair: { base: 'a', quote: 'b' },
      asset_type: 'Base',
      amount: 1,
      trade_dir: 'Sell',
      utxos: [],
      receive_address: 'recv',
      change_address: 'change',
    });

    notify(ws, 'market', {
      quote: {
        amount: 1,
        asset_pair: { base: 'a', quote: 'b' },
        asset_type: 'Base',
        trade_dir: 'Sell',
        quote_sub_id: 11,
        status: { Error: { error_msg: 'x' } },
      },
    });

    await api.stopQuotes();

    // After stop, the same sub_id must not be served from buffer.
    await expect(api.waitForQuote({ quoteSubId: 11, timeoutMs: 50 })).rejects.toThrow(/Timed out/);
    api.destroy();
  });
});
