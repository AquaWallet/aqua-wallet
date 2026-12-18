import { EventEmitter } from 'events';
import { useCallback, useState } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import {
  STREAM_RETRY_DELAY_MS,
  STREAM_RETRY_MAX_ATTEMPTS,
  useMarketQuoteStream,
  type MarketQuoteStreamSource,
} from '../../src/services/swap/hooks/useMarketQuoteStream';
import { MARKET_QUOTE_EXPIRY_BUFFER_MS } from '../../src/services/swap/sideswap/SideSwapConfig';
import type { ReviewQuoteStreamHandlers } from '../../src/services/swap/providers/SideSwapProvider';
import type { MarketQuoteProviderData } from '../../src/services/swap/sideswap/market/MarketAtomicSwap';
import {
  SwapFlowState,
  SwapType,
  type SwapOrder,
  type SwapQuote,
} from '../../src/services/swap/types';
import { AssetLiquidId } from '../../src/services/wallet/types';
import { lbtcAsset, usdtAsset } from '../utils/mocks.helper';

const TTL_MS = 40_000;

/** Stream edge: records every `start`, hands the test the handlers and counts stops. */
class FakeQuoteSource {
  readonly starts: ReviewQuoteStreamHandlers[] = [];
  stops = 0;
  private readonly socket = new EventEmitter();

  readonly source: MarketQuoteStreamSource = {
    start: handlers => {
      this.starts.push(handlers);
      return {
        stop: () => {
          this.stops += 1;
        },
      };
    },
    onConnected: listener => {
      this.socket.on('connected', listener);
      return () => {
        this.socket.off('connected', listener);
      };
    },
  };

  get current(): ReviewQuoteStreamHandlers {
    return this.starts[this.starts.length - 1];
  }

  reconnect(): void {
    this.socket.emit('connected');
  }
}

function marketQuote(
  quoteId: number,
  expiresAt = Date.now() + TTL_MS,
): SwapQuote<MarketQuoteProviderData> {
  return {
    id: `q-${quoteId}`,
    type: SwapType.ATOMIC_SWAP,
    sendAsset: lbtcAsset,
    receiveAsset: usdtAsset,
    sendAmount: 100_000,
    receiveAmount: 10_000_000_000 + quoteId,
    exchangeRate: 100_000,
    networkFee: 0,
    serviceFee: 279,
    minAmount: 1_000,
    maxAmount: 1_000_000,
    expiresAt,
    providerData: {
      useMarketApi: true,
      assetPair: { base: AssetLiquidId.LBTC, quote: AssetLiquidId.USDt },
      assetType: 'Base',
      tradeDir: 'Sell',
      feeAsset: 'Base',
      quoteSubId: 7,
      quoteId,
      marketQuoteExpiresAt: expiresAt,
    },
  };
}

function initialOrder(): SwapOrder {
  const preview = marketQuote(0);
  const { quoteId: _quoteId, marketQuoteExpiresAt: _exp, ...previewData } = preview.providerData!;
  return {
    id: 'order-1',
    quote: { ...preview, providerData: previewData },
    status: SwapFlowState.QUOTE_READY,
    createdAt: 0,
    updatedAt: 0,
    providerData: previewData,
  };
}

/** Renders the hook against a pending order that, like SwapService's, updates synchronously. */
async function renderStream(fake: FakeQuoteSource) {
  const service: { pending: SwapOrder } = { pending: initialOrder() };
  const hook = await renderHook(
    ({ active }: { active: boolean }) => {
      const [order, setOrder] = useState(service.pending);
      const updatePendingOrder = useCallback((updates: Partial<SwapOrder>) => {
        service.pending = { ...service.pending, ...updates };
        setOrder(service.pending);
      }, []);
      const stream = useMarketQuoteStream({
        active,
        order,
        updatePendingOrder,
        source: fake.source,
      });
      return { order, ...stream };
    },
    { initialProps: { active: true } },
  );
  return { ...hook, service };
}

const quoteIdOf = (order: SwapOrder): unknown =>
  (order.providerData as MarketQuoteProviderData | undefined)?.quoteId;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useMarketQuoteStream', () => {
  it('writes every Success to the pending order and only then allows confirm', async () => {
    const fake = new FakeQuoteSource();
    const { result } = await renderStream(fake);

    expect(fake.starts).toHaveLength(1);
    expect(result.current).toMatchObject({ isConnecting: true, canConfirm: false });

    await act(async () => fake.current.onQuote(marketQuote(1)));
    await act(async () => fake.current.onQuote(marketQuote(2)));

    expect(quoteIdOf(result.current.order)).toBe(2);
    expect(result.current.order.serviceOrderId).toBe('2');
    expect(result.current).toMatchObject({ isConnecting: false, canConfirm: true });
  });

  it('freeze pins the rendered order and ignores quotes that arrive afterwards', async () => {
    const fake = new FakeQuoteSource();
    const { result, service } = await renderStream(fake);
    await act(async () => fake.current.onQuote(marketQuote(1)));
    const rendered = result.current.order;
    const handlers = fake.current;

    await act(async () => {
      handlers.onQuote(marketQuote(2));
      result.current.freeze(rendered);
      handlers.onQuote(marketQuote(3));
    });

    expect(quoteIdOf(service.pending)).toBe(1);
    expect(service.pending.serviceOrderId).toBe('1');
    expect(fake.stops).toBe(1);
  });

  it('hold keeps new quotes off the order until release applies the latest one', async () => {
    const fake = new FakeQuoteSource();
    const { result } = await renderStream(fake);
    await act(async () => fake.current.onQuote(marketQuote(1)));

    await act(async () => {
      result.current.hold();
      fake.current.onQuote(marketQuote(2));
      fake.current.onQuote(marketQuote(3));
    });
    expect(quoteIdOf(result.current.order)).toBe(1);
    expect(result.current.canConfirm).toBe(true);

    await act(async () => result.current.release());
    expect(quoteIdOf(result.current.order)).toBe(3);
  });

  it('freeze during a hold pins the order on screen and discards the held quote', async () => {
    const fake = new FakeQuoteSource();
    const { result, service } = await renderStream(fake);
    await act(async () => fake.current.onQuote(marketQuote(1)));

    await act(async () => {
      result.current.hold();
      fake.current.onQuote(marketQuote(2));
    });
    await act(async () => result.current.freeze(result.current.order));
    await act(async () => result.current.release());

    expect(quoteIdOf(service.pending)).toBe(1);
  });

  it('reopens a stream another market op closed, even before its first quote', async () => {
    const fake = new FakeQuoteSource();
    const { result } = await renderStream(fake);
    const closed = fake.current;

    await act(async () => closed.onClosed());
    expect(fake.starts).toHaveLength(2);
    expect(result.current).toMatchObject({ isConnecting: true, streamError: null });

    await act(async () => closed.onClosed());
    expect(fake.starts).toHaveLength(2);
  });

  it('retries a failed stream up to the cap, and retry() starts a fresh budget', async () => {
    const fake = new FakeQuoteSource();
    const { result } = await renderStream(fake);

    for (let attempt = 1; attempt <= STREAM_RETRY_MAX_ATTEMPTS; attempt += 1) {
      await act(async () => fake.current.onError(new Error(`fail ${attempt}`)));
      await act(async () => {
        jest.advanceTimersByTime(STREAM_RETRY_DELAY_MS);
      });
    }

    expect(fake.starts).toHaveLength(STREAM_RETRY_MAX_ATTEMPTS);
    expect(result.current.streamError).toMatchObject({
      message: `fail ${STREAM_RETRY_MAX_ATTEMPTS}`,
    });
    expect(result.current.canConfirm).toBe(false);

    await act(async () => result.current.retry());

    expect(fake.starts).toHaveLength(STREAM_RETRY_MAX_ATTEMPTS + 1);
    expect(result.current.streamError).toBeNull();
  });

  it('reopens a stream that ran out of retries once the socket reconnects', async () => {
    const fake = new FakeQuoteSource();
    const { result } = await renderStream(fake);

    for (let attempt = 1; attempt <= STREAM_RETRY_MAX_ATTEMPTS; attempt += 1) {
      await act(async () => fake.current.onError(new Error(`fail ${attempt}`)));
      await act(async () => {
        jest.advanceTimersByTime(STREAM_RETRY_DELAY_MS);
      });
    }
    await act(async () => fake.reconnect());

    expect(fake.starts).toHaveLength(STREAM_RETRY_MAX_ATTEMPTS + 1);
    expect(result.current).toMatchObject({ isConnecting: true, streamError: null });
  });

  it.each<[string, boolean, number]>([
    ['reopens after a reconnect once the stream delivered a quote', true, 2],
    ['leaves a stream still waiting for its first quote alone', false, 1],
  ])('%s', async (_label, deliverQuote, expectedStarts) => {
    const fake = new FakeQuoteSource();
    await renderStream(fake);
    if (deliverQuote) {
      await act(async () => fake.current.onQuote(marketQuote(1)));
    }

    await act(async () => fake.reconnect());

    expect(fake.starts).toHaveLength(expectedStarts);
  });

  it('reopens a stream whose last quote goes stale without a replacement', async () => {
    const fake = new FakeQuoteSource();
    await renderStream(fake);
    await act(async () => fake.current.onQuote(marketQuote(1)));

    await act(async () => {
      jest.advanceTimersByTime(TTL_MS - MARKET_QUOTE_EXPIRY_BUFFER_MS - 1);
    });
    expect(fake.starts).toHaveLength(1);

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(fake.starts).toHaveLength(2);
  });

  it('stops the stream when it becomes inactive and drops its late quotes', async () => {
    const fake = new FakeQuoteSource();
    const { result, rerender, service } = await renderStream(fake);
    const handlers = fake.current;

    await rerender({ active: false });
    await act(async () => handlers.onQuote(marketQuote(1)));

    expect(fake.stops).toBe(1);
    expect(quoteIdOf(service.pending)).toBeUndefined();
    expect(result.current.canConfirm).toBe(false);
  });
});
