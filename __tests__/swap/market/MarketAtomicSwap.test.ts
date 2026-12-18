import { EventEmitter } from 'events';
import { MarketApi } from '../../../src/services/swap/sideswap/market/MarketApi';
import {
  executeMarketAtomicSwap,
  startMarketExecutableQuoteStream,
  type MarketExecutableQuoteParams,
  type MarketQuoteProviderData,
  type MarketAddresses,
  type MarketQuoteStream,
} from '../../../src/services/swap/sideswap/market/MarketAtomicSwap';
import { WEBSOCKET_CONFIG } from '../../../src/services/swap/sideswap/SideSwapConfig';
import type {
  QuoteStatus,
  StartQuotesParams,
} from '../../../src/services/swap/sideswap/market/MarketTypes';
import type { SideSwapWebSocket } from '../../../src/services/swap/sideswap/SideSwapWebSocket';
import type { NetworkService } from '../../../src/services/network/NetworkService';
import type { GdkUtxo } from '../../../src/services/gdk/models/GdkConfig';
import type { SwapQuote } from '../../../src/services/swap/types';
import { SwapProviderErrorCode } from '../../../src/services/swap/errors';
import { AssetLiquidId } from '../../../src/services/wallet/types';
import { lbtcAsset, usdtAsset } from '../../utils/mocks.helper';

const QUOTE_SUB_ID = 7;
const REQUEST_AMOUNT = 100_000;

/** SideSwap socket edge: records `market` calls and pushes `quote` notifications. */
class FakeMarketSocket extends EventEmitter {
  calls: string[] = [];
  startParams: StartQuotesParams[] = [];
  /** When set, every `get_quote` rejects and every `start_quotes` is answered with it. */
  executeFallbackQuote: QuoteStatus | null = null;

  async callMarket<T>(action: string, params?: unknown): Promise<T> {
    this.calls.push(action);
    if (action === 'start_quotes') {
      this.startParams.push(params as StartQuotesParams);
      const answer = this.executeFallbackQuote;
      if (answer) {
        setTimeout(() => this.pushQuote(answer), 0);
      }
      return { fee_asset: 'Base', quote_sub_id: QUOTE_SUB_ID } as T;
    }
    if (action === 'get_quote' && this.executeFallbackQuote) {
      throw new Error('get_quote rejected');
    }
    return {} as T;
  }

  pushQuote(status: QuoteStatus, quoteSubId = QUOTE_SUB_ID): void {
    this.emit('marketQuote', {
      amount: REQUEST_AMOUNT,
      asset_pair: { base: AssetLiquidId.LBTC, quote: AssetLiquidId.USDt },
      asset_type: 'Base',
      trade_dir: 'Sell',
      quote_sub_id: quoteSubId,
      status,
    });
  }
}

/** Liquid network edge: one confidential L-BTC UTXO, counts reads. */
function fakeLiquidNetwork() {
  const counts = { utxoReads: 0, addressReads: 0 };
  const utxo: Partial<GdkUtxo> = {
    txhash: 'ab'.repeat(32),
    pt_idx: 0,
    asset_id: AssetLiquidId.LBTC,
    satoshi: 200_000,
    assetblinder: '11'.repeat(32),
    amountblinder: '22'.repeat(32),
    address_type: 'p2wpkh',
  };
  const network = {
    getUnspentOutputs: async () => {
      counts.utxoReads += 1;
      return { [AssetLiquidId.LBTC]: [utxo] };
    },
    getReceiveAddress: async () => {
      counts.addressReads += 1;
      return { address: `addr-${counts.addressReads}` };
    },
  };
  return { counts, network: network as unknown as NetworkService };
}

const providerData: MarketQuoteProviderData = {
  useMarketApi: true,
  assetPair: { base: AssetLiquidId.LBTC, quote: AssetLiquidId.USDt },
  assetType: 'Base',
  tradeDir: 'Sell',
  feeAsset: 'Base',
  quoteSubId: 1,
};

const params: MarketExecutableQuoteParams = {
  sendAsset: lbtcAsset,
  receiveAsset: usdtAsset,
  requestAmount: REQUEST_AMOUNT,
  providerData,
  minAmount: 1_000,
  maxAmount: 1_000_000,
};

const success = (quoteId: number): QuoteStatus => ({
  Success: {
    quote_id: quoteId,
    base_amount: 99_721,
    quote_amount: 10_121_681_500,
    server_fee: 199,
    fixed_fee: 80,
    ttl: 40_000,
  },
});

async function openStream(addresses?: MarketAddresses) {
  const socket = new FakeMarketSocket();
  const marketApi = new MarketApi(socket as unknown as SideSwapWebSocket);
  const { counts, network } = fakeLiquidNetwork();
  const quotes: SwapQuote<MarketQuoteProviderData>[] = [];
  const errors: unknown[] = [];
  const stream = await startMarketExecutableQuoteStream(
    { marketApi, liquidNetwork: network, addresses },
    params,
    { onQuote: q => quotes.push(q), onError: e => errors.push(e) },
  );
  return { socket, marketApi, counts, quotes, errors, stream };
}

describe('startMarketExecutableQuoteStream', () => {
  it('reads UTXOs and addresses once and delivers every Success as an executable quote', async () => {
    const { socket, counts, quotes, marketApi, stream } = await openStream();

    socket.pushQuote(success(101));
    socket.pushQuote(success(102));
    socket.pushQuote(success(103));

    expect(socket.calls).toEqual(['start_quotes']);
    expect(counts).toEqual({ utxoReads: 1, addressReads: 2 });
    expect(quotes.map(q => q.providerData?.quoteId)).toEqual([101, 102, 103]);
    expect(quotes[0]).toMatchObject({ sendAmount: 100_000, receiveAmount: 10_121_681_500 });
    expect(quotes[0].providerData).toMatchObject({
      requestAmount: REQUEST_AMOUNT,
      receiveAddress: 'addr-1',
    });
    stream.detach();
    marketApi.destroy();
  });

  it('uses the addresses it is given instead of deriving new ones', async () => {
    const { socket, counts, quotes, marketApi, stream } = await openStream({
      receiveAddress: 'kept-receive',
      changeAddress: 'kept-change',
    });

    socket.pushQuote(success(111));

    expect(counts.addressReads).toBe(0);
    expect(quotes[0].providerData?.receiveAddress).toBe('kept-receive');
    stream.detach();
    marketApi.destroy();
  });

  it.each<[string, QuoteStatus, SwapProviderErrorCode]>([
    [
      'LowBalance',
      {
        LowBalance: {
          available: 0,
          base_amount: 1,
          quote_amount: 1,
          server_fee: 0,
          fixed_fee: 0,
        },
      },
      SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS,
    ],
    [
      'Error',
      { Error: { error_msg: 'No matching orders' } },
      SwapProviderErrorCode.VALIDATION_ERROR,
    ],
  ])('reports %s through onError and keeps streaming', async (_label, status, code) => {
    const { socket, quotes, errors, marketApi, stream } = await openStream();

    socket.pushQuote(status);
    socket.pushQuote(success(201));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code });
    expect(quotes.map(q => q.providerData?.quoteId)).toEqual([201]);
    stream.detach();
    marketApi.destroy();
  });

  it('drops notifications for another subscription and after stop, which sends stop_quotes', async () => {
    const { socket, quotes, marketApi, stream } = await openStream();

    socket.pushQuote(success(301), QUOTE_SUB_ID + 1);
    socket.pushQuote(success(401));
    await stream.stop();
    socket.pushQuote(success(402));

    expect(socket.calls).toEqual(['start_quotes', 'stop_quotes']);
    expect(quotes.map(q => q.providerData?.quoteId)).toEqual([401]);
    marketApi.destroy();
  });

  describe('execute fallback after a failed get_quote', () => {
    it.each<[string, MarketAddresses | undefined, number, string]>([
      [
        'reuses the given addresses',
        { receiveAddress: 'kept-receive', changeAddress: 'kept-change' },
        0,
        'kept-receive',
      ],
      ['derives two addresses without them', undefined, 2, 'addr-1'],
    ])('%s for the fresh start_quotes', async (_label, addresses, addressReads, receive) => {
      const socket = new FakeMarketSocket();
      socket.executeFallbackQuote = success(601);
      const marketApi = new MarketApi(socket as unknown as SideSwapWebSocket);
      const { counts, network } = fakeLiquidNetwork();

      await expect(
        executeMarketAtomicSwap(
          { marketApi, liquidNetwork: network, addresses },
          {
            sendAsset: lbtcAsset,
            receiveAsset: usdtAsset,
            sendAmount: 100_000,
            receiveAmount: 10_121_681_500,
            networkFee: 80,
            serviceFee: 199,
            providerData: {
              ...providerData,
              quoteId: 600,
              marketQuoteExpiresAt: Date.now() + 40_000,
              receiveAddress: 'locked-receive',
              requestAmount: REQUEST_AMOUNT,
            },
          },
        ),
      ).rejects.toThrow('get_quote rejected');

      expect(counts.addressReads).toBe(addressReads);
      expect(socket.startParams).toHaveLength(1);
      expect(socket.startParams[0].receive_address).toBe(receive);
      marketApi.destroy();
    });
  });

  describe('first-quote timeout', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('reports a timeout when no notification arrives', async () => {
      const { errors, marketApi, stream } = await openStream();

      jest.advanceTimersByTime(WEBSOCKET_CONFIG.requestTimeoutMs);

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ code: SwapProviderErrorCode.SERVICE_UNAVAILABLE });
      stream.detach();
      marketApi.destroy();
    });

    it.each<[string, (s: FakeMarketSocket, stream: MarketQuoteStream) => void]>([
      ['a notification arrived', s => s.pushQuote(success(501))],
      ['the stream was detached', (_s, stream) => stream.detach()],
    ])('stays quiet once %s', async (_label, act) => {
      const { socket, errors, marketApi, stream } = await openStream();

      act(socket, stream);
      jest.advanceTimersByTime(WEBSOCKET_CONFIG.requestTimeoutMs * 2);

      expect(errors).toHaveLength(0);
      stream.detach();
      marketApi.destroy();
    });
  });
});
