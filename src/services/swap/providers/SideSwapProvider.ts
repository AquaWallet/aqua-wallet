/**
 * SideSwap Provider
 *
 * Provider for SideSwap atomic swaps and peg operations.
 * Uses WebSocket for real-time price streaming and swap execution.
 *
 * SideSwap handles:
 * - Atomic swaps: L-BTC <-> USDt, DEPIX, EURX, etc.
 * - Peg-in: BTC -> L-BTC
 * - Peg-out: L-BTC -> BTC
 *
 * Also manages peg status polling to track order progress after execution.
 */

import type { NetworkService } from '../../network/NetworkService';
import { GdkError, NETWORK_NOT_INITIALIZED } from '../../gdk/errors';
import {
  SwapQuote,
  SwapOrder,
  SwapType,
  SwapFlowState,
  SwapOrderStatus,
  ServiceType,
  OrderType,
  ServiceFeeType,
  PegState,
  GetQuoteParams,
  getSwapType,
  getSwapAssetLiquidId,
  isPegOrder,
} from '../types';
import { BaseSwapProvider } from './SwapProviderInterface';
import { logger } from '../../../utils/logger';
import { Asset, AssetId, AssetLiquidId, WalletEvent } from '../../wallet/types';
import {
  SideSwapWebSocket,
  getSideSwapWebSocket,
  SideSwapHttp,
  getSideSwapHttp,
  ServerStatusResult,
  PriceStreamResult,
  SwapDoneResult,
  SwapStartInput,
  SwapStartWebResult,
  PegStartResult,
  PegStatusResult as WsPegStatusResult,
  MarketApi,
  USE_INSTANT_ATOMIC_SWAPS,
  getPreviewQuote,
  startMarketExecutableQuoteStream,
  executeMarketAtomicSwap,
  fetchMarketAddresses,
  isMarketQuoteProviderData,
  selectUtxosCoveringAmount,
  type MarketAddresses,
  type MarketQuoteStream,
  type MarketQuoteStreamHandlers,
  type MarketQuoteProviderData,
  type MarketPreviewParams,
  type MarketInfo,
} from '../sideswap';
import {
  consolidatePegStatus,
  pegOrderStatus,
  toDbPegStatus,
  type ConsolidatedPegStatus,
} from '../sideswap/pegStatus';
import {
  calculateSwapLimits,
  calculatePegFees,
  getPegBitcoinFeeRate,
  resolvePegSettleAmount,
  resolvePegDepositAmount,
  pegServiceFeePercent,
  NO_MAX_AMOUNT_FALLBACK,
} from '../swapLimits';
import {
  SwapProviderError,
  SwapProviderErrorCode,
  classifyPegError,
  classifyAtomicSwapError,
} from '../errors';
import {
  isTrustedSideswapUploadUrl,
  verifySwapOrderAgainstUserInput,
  isSwapPsetDeltaApproved,
} from './sideswapVerification';
import type { LocalizableError } from '../../errors/LocalizableError';
import { feeEstimateService } from '../../fee/FeeEstimateService';
import { LIQUID_DEFAULT_FEE_RATE } from '../../fee/constants';
import { FeeEstimateTimeoutError } from '../../wallet/feeEstimateTimeout';
import { swapOrderStorage, SwapOrderStatus as DbSwapOrderStatus } from '../SwapOrderStorage';
import { appService } from '../../appService';
import { walletService } from '../../wallet/WalletService';
import type { PegStatusResult } from '../../database/models/SwapOrder';

const LOG_TAG = 'SideSwapProvider';

// ============================================
// PEG STATUS POLLING CONSTANTS & TYPES
// ============================================

/** Polling interval in milliseconds */
const PEG_STATUS_POLL_INTERVAL_MS = 15000;

/** Maximum polling duration before giving up (24 hours) */
const MAX_POLL_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * Active polling entry
 */
interface PollingEntry {
  orderId: string;
  isPegIn: boolean;
  startedAt: number;
  intervalId: ReturnType<typeof setInterval>;
}

/** `providerData` shape createAtomicSwapOrder writes and executeAtomicSwap reads back. */
interface AtomicSwapProviderData {
  swapWebResult: SwapStartWebResult;
}

/** `providerData` shape createPegOrder writes and executePegIn/executePegOut read back. */
interface PegProviderData {
  pegResult: PegStartResult;
  recvAddress: string;
}

export interface MarketQuoteStreamHandle {
  /** Idempotent. No handler fires after it returns. */
  stop: () => void;
}

export interface ReviewQuoteStreamHandlers extends MarketQuoteStreamHandlers {
  /** Another market op (preview, execute) closed the stream; reopen it if still needed. */
  onClosed: () => void;
}

interface ActiveMarketQuoteStream extends MarketQuoteStreamHandle {
  /** For use inside a market op: `stop()` would queue `stop_quotes` behind that op. */
  closeInQueue: () => Promise<void>;
}

export class SideSwapProvider extends BaseSwapProvider {
  readonly name = 'SideSwap';

  private _liquidNetwork: NetworkService | null = null;
  private _bitcoinNetwork: NetworkService | null = null;
  private ws: SideSwapWebSocket;
  private http: SideSwapHttp;
  private serverStatus: ServerStatusResult | null = null;
  private currentPrice: PriceStreamResult | null = null;
  private marketApi: MarketApi | null = null;
  /**
   * Serialize market WS ops (live preview, Continue getQuote, execute). SideSwap only
   * supports one start_quotes stream; a late preview stopQuotes must not kill Continue.
   */
  private marketOpChain: Promise<void> = Promise.resolve();
  private activeMarketQuoteStream: ActiveMarketQuoteStream | null = null;
  /**
   * Preview-only addresses reused while typing. Scoped to `walletId` so a wallet switch
   * cannot reuse another wallet's receive/change addresses in `start_quotes`. Cleared on
   * initialize / stopAllPolling (shutdown) as well.
   */
  private marketPreviewAddresses: (MarketAddresses & { walletId: string }) | null = null;
  /** Reused across reopens of one order's stream: an unexecuted quote leaves them unused. */
  private marketStreamAddresses: (MarketAddresses & { walletId: string; orderId: string }) | null =
    null;
  // SideSwap markets registry cache — same rationale as sideSwapAssetIds below (effectively
  // static within a session), scoped alongside marketPreviewAddresses since both are only
  // relevant while the market API flag is in use.
  private marketsCache: MarketInfo[] | null = null;
  // Lowercase asset ids from SideSwap's `assets` registry. Session cache; see
  // getSideSwapAssetIds(). Intentionally NOT cleared on disconnect (registry is static).
  private sideSwapAssetIds: Set<string> | null = null;

  // Peg status polling state
  private activePolling = new Map<string, PollingEntry>();

  constructor() {
    super();
    this.ws = getSideSwapWebSocket();
    this.http = getSideSwapHttp();
    logger.log(LOG_TAG, 'Created');
  }

  initialize(liquidNetwork: NetworkService, bitcoinNetwork: NetworkService): void {
    this._liquidNetwork = liquidNetwork;
    this._bitcoinNetwork = bitcoinNetwork;
    this.marketPreviewAddresses = null;
    this.marketStreamAddresses = null;
    this.marketsCache = null;
    this.ready = true;
    walletService.off(WalletEvent.TRANSACTIONS_UPDATED, this.completeConfirmedSwaps);
    walletService.on(WalletEvent.TRANSACTIONS_UPDATED, this.completeConfirmedSwaps);
    logger.log(LOG_TAG, 'Initialized with network services');
  }

  // SideSwap reports an atomic swap or a peg done at broadcast, so the order stays active until
  // the transaction that pays the user is in a block.
  private completeConfirmedSwaps = async (): Promise<void> => {
    const walletId = appService.getCurrentWallet()?.id;
    if (!walletId) return;
    try {
      const orders = await swapOrderStorage.getActiveOrders(walletId, {
        swapType: [SwapType.ATOMIC_SWAP, SwapType.PEG_IN, SwapType.PEG_OUT],
      });
      for (const order of orders) {
        const [txHash, assetId] = order.isPegOrder
          ? [order.payoutTxHash, order.toAsset]
          : [order.onchainTxHash, order.fromAsset];
        if (!txHash) continue;
        const tx = walletService.getTransactions(assetId as AssetId).find(t => t.txhash === txHash);
        if (!tx?.block_height) continue;
        await swapOrderStorage.updateStatus(order.orderId, DbSwapOrderStatus.COMPLETED);
        logger.log(LOG_TAG, `Swap ${order.orderId} confirmed at block ${tx.block_height}`);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to complete confirmed swaps', error);
    }
  };

  async connect(): Promise<void> {
    if (this.ws.isConnected) {
      return;
    }

    await this.ws.connect();

    // Fetch initial server status
    this.serverStatus = await this.ws.getServerStatus();

    // Listen for updates
    this.ws.on('serverStatus', (status: ServerStatusResult) => {
      this.serverStatus = status;
    });

    this.ws.on('priceUpdate', (price: PriceStreamResult) => {
      this.currentPrice = price;
    });

    logger.log(LOG_TAG, 'Connected to SideSwap WebSocket');
  }

  getWebSocket(): SideSwapWebSocket {
    return this.ws;
  }

  private getMarketApi(): MarketApi {
    if (!this.marketApi) {
      this.marketApi = new MarketApi(this.ws);
    }
    return this.marketApi;
  }

  private enqueueMarketOp<T>(op: () => Promise<T>): Promise<T> {
    const run = this.marketOpChain.then(op, op);
    this.marketOpChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  getServerStatus(): ServerStatusResult | null {
    return this.serverStatus;
  }

  /**
   * Fetch a non-executable market preview for the live amount entry UI.
   * The preview uses empty UTXOs, so LowBalance is the expected successful response.
   */
  async getMarketPreviewQuote(
    params: MarketPreviewParams,
  ): Promise<SwapQuote<MarketQuoteProviderData>> {
    return this.enqueueMarketOp(async () => {
      if (!this._liquidNetwork) {
        throw new GdkError(NETWORK_NOT_INITIALIZED);
      }
      await this.closeMarketQuoteStreamInQueue();
      if (!this.ws.isConnected) {
        await this.connect();
      }

      const walletId = this.getWalletId();
      if (!this.marketPreviewAddresses || this.marketPreviewAddresses.walletId !== walletId) {
        const addresses = await fetchMarketAddresses(this._liquidNetwork);
        this.marketPreviewAddresses = { ...addresses, walletId };
      }

      if (!this.marketsCache) {
        const { markets } = await this.getMarketApi().listMarkets();
        this.marketsCache = markets;
      }

      return getPreviewQuote(
        {
          marketApi: this.getMarketApi(),
          serverStatus: this.serverStatus,
          addresses: {
            receiveAddress: this.marketPreviewAddresses.receiveAddress,
            changeAddress: this.marketPreviewAddresses.changeAddress,
          },
          markets: this.marketsCache,
        },
        params,
      );
    });
  }

  /** `stop()` queues `stop_quotes`, so it lands before any market op queued after it. */
  startMarketExecutableQuoteStream(
    order: SwapOrder,
    handlers: ReviewQuoteStreamHandlers,
  ): MarketQuoteStreamHandle {
    if (!isMarketQuoteProviderData(order.providerData)) {
      throw new Error('startMarketExecutableQuoteStream requires market providerData');
    }
    const marketData = order.providerData;
    const { quote } = order;

    let stopped = false;
    let stream: MarketQuoteStream | null = null;

    const markStopped = (): MarketQuoteStream | null => {
      stopped = true;
      if (this.activeMarketQuoteStream === entry) {
        this.activeMarketQuoteStream = null;
      }
      const opened = stream;
      stream = null;
      opened?.detach();
      return opened;
    };

    const entry: ActiveMarketQuoteStream = {
      stop: () => {
        if (stopped) {
          return;
        }
        const opened = markStopped();
        if (opened) {
          void this.enqueueMarketOp(() => opened.stop());
        }
      },
      closeInQueue: async () => {
        if (stopped) {
          return;
        }
        await markStopped()?.stop();
        handlers.onClosed();
      },
    };

    this.activeMarketQuoteStream?.stop();
    this.activeMarketQuoteStream = entry;

    this.enqueueMarketOp(async () => {
      if (stopped) {
        return;
      }
      if (!this._liquidNetwork) {
        throw new GdkError(NETWORK_NOT_INITIALIZED);
      }
      if (!this.ws.isConnected) {
        await this.connect();
      }

      logger.log(LOG_TAG, 'Opening executable market quote stream for review...');

      const addresses = await this.getMarketStreamAddresses(order.id);
      if (stopped) {
        return;
      }
      const opened = await startMarketExecutableQuoteStream(
        { marketApi: this.getMarketApi(), liquidNetwork: this._liquidNetwork, addresses },
        {
          sendAsset: quote.sendAsset,
          receiveAsset: quote.receiveAsset,
          requestAmount: marketData.requestAmount ?? quote.sendAmount,
          providerData: marketData,
          minAmount: quote.minAmount,
          maxAmount: quote.maxAmount,
        },
        {
          onQuote: q => {
            if (!stopped) handlers.onQuote(q);
          },
          onError: e => {
            if (!stopped) handlers.onError(e);
          },
        },
      );
      if (stopped) {
        await opened.stop();
        return;
      }
      stream = opened;
    }).catch(error => {
      logger.warn(LOG_TAG, 'Failed to open executable market quote stream', error);
      if (stopped) {
        return;
      }
      // The socket's own errors are plain `Error`s with no user-facing text.
      handlers.onError(
        error instanceof SwapProviderError || this.ws.isConnected
          ? error
          : new SwapProviderError({
              code: SwapProviderErrorCode.SERVICE_UNAVAILABLE,
              message: error instanceof Error ? error.message : String(error),
            }),
      );
    });

    return { stop: entry.stop };
  }

  private cachedMarketStreamAddresses(
    orderId: string,
    walletId: string,
  ): MarketAddresses | undefined {
    const cached = this.marketStreamAddresses;
    if (cached && cached.walletId === walletId && cached.orderId === orderId) {
      return cached;
    }
    return undefined;
  }

  private async getMarketStreamAddresses(orderId: string): Promise<MarketAddresses> {
    if (!this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }
    const walletId = this.getWalletId();
    const cached = this.cachedMarketStreamAddresses(orderId, walletId);
    if (cached) {
      return cached;
    }
    const addresses = await fetchMarketAddresses(this._liquidNetwork);
    this.marketStreamAddresses = { ...addresses, walletId, orderId };
    return addresses;
  }

  private async closeMarketQuoteStreamInQueue(): Promise<void> {
    await this.activeMarketQuoteStream?.closeInQueue();
  }

  /**
   * Set of lowercase asset ids from SideSwap's `assets` registry, used to gate which Liquid
   * assets the Swap tab offers. Note: registry presence means "listed on SideSwap", not a
   * guarantee of active liquidity.
   *
   * Fetched once and cached for the session (a process restart is required to pick up
   * server-side asset-list changes); subsequent calls return the same Set reference. Never
   * cleared on disconnect because the registry is effectively static.
   */
  async getSideSwapAssetIds(): Promise<Set<string>> {
    if (this.sideSwapAssetIds) {
      return this.sideSwapAssetIds;
    }
    if (!this.ws.isConnected) {
      await this.connect();
    }
    const { assets } = await this.ws.getAssets();
    this.sideSwapAssetIds = new Set(assets.map(a => a.asset_id.toLowerCase()));
    logger.log(LOG_TAG, `Loaded ${this.sideSwapAssetIds.size} SideSwap registry assets`);
    return this.sideSwapAssetIds;
  }

  /**
   * Get current wallet ID for database persistence
   */
  private getWalletId(): string {
    const wallet = appService.getCurrentWallet();
    if (!wallet) {
      throw new Error('No wallet selected');
    }
    return wallet.id;
  }

  async getQuote(params: GetQuoteParams): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount } = params;

    // Ensure connected
    if (!this.ws.isConnected) {
      await this.connect();
    }

    // Determine swap type
    const swapType = getSwapType(sendAsset, receiveAsset);
    if (!swapType) {
      throw new Error(`Unsupported swap pair: ${sendAsset.ticker} -> ${receiveAsset.ticker}`);
    }

    // For peg operations, calculate based on server status
    if (isPegOrder(swapType)) {
      return this.getPegQuote(params, swapType);
    }

    if (USE_INSTANT_ATOMIC_SWAPS) {
      return this.getInstantAtomicQuote(params);
    }
    return this.getMarketPreviewQuote({ sendAsset, receiveAsset, sendAmount });
  }

  /** Instant Swaps (v1) atomic quote via price stream — gated by USE_INSTANT_ATOMIC_SWAPS. */
  private async getInstantAtomicQuote(params: GetQuoteParams): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount } = params;

    const asset = getSwapAssetLiquidId(sendAsset, receiveAsset);
    if (!asset) {
      throw new Error('Could not determine Liquid asset ID');
    }
    const sendBitcoins = sendAsset.isLBTC();

    const priceResult = await this.ws.subscribePriceStream({
      asset,
      sendBitcoins,
      sendAmount,
    });

    if (priceResult.error_msg) {
      throw new Error(priceResult.error_msg);
    }

    const limits = calculateSwapLimits(SwapType.ATOMIC_SWAP, this.serverStatus);

    const quote: SwapQuote = {
      id: `quote_${Date.now()}`,
      type: SwapType.ATOMIC_SWAP,
      sendAsset,
      receiveAsset,
      sendAmount,
      receiveAmount: priceResult.recv_amount,
      exchangeRate: priceResult.price,
      networkFee: priceResult.fixed_fee,
      serviceFee: 0, // Included in rate
      minAmount: limits.minAmountWithFee,
      maxAmount: limits.maxAmount ?? NO_MAX_AMOUNT_FALLBACK, // 1000 BTC if no max
      expiresAt: Date.now() + 60000, // 1 minute
      providerData: {
        subscribeId: priceResult.subscribe_id,
        asset: priceResult.asset,
        sendBitcoins: priceResult.send_bitcoins,
      },
    };

    // SideSwap's margin is inside `price`; `fixed_fee` is deducted from the payout.
    logger.log(
      LOG_TAG,
      `Atomic quote: send=${sendAmount} ${sendAsset.ticker} -> receive=${priceResult.recv_amount} ` +
        `${receiveAsset.ticker}, price=${priceResult.price}, fixedFee=${priceResult.fixed_fee} (deducted)`,
    );

    return quote;
  }

  private async getPegQuote(params: GetQuoteParams, swapType: SwapType): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount, isSendAll } = params;

    if (!this.serverStatus) {
      this.serverStatus = await this.ws.getServerStatus();
    }

    const isPegIn = swapType === SwapType.PEG_IN;

    // Get limits from server status
    const limits = calculateSwapLimits(swapType, this.serverStatus);

    // Same formula and inputs as SwapTab's live estimate, so the two screens cannot quote
    // different numbers for the same input — see calculatePegFees.
    const btcFeeRate = getPegBitcoinFeeRate(feeEstimateService.getCachedRates());
    const { serviceFee, networkFee, settlementFeeRate, receiveAmount } = calculatePegFees(
      sendAmount,
      isPegIn,
      this.serverStatus,
      btcFeeRate,
    );

    logger.log(
      LOG_TAG,
      `${isPegIn ? 'Peg-in' : 'Peg-out'} quote: send=${sendAmount}, service=${serviceFee}` +
        // Peg-in has no settlement fee at all — one withholding, already in `service`.
        (networkFee > 0
          ? `, settlement=${networkFee}${settlementFeeRate ? ` @ ${settlementFeeRate} Sat/vB` : ''}`
          : '') +
        `, receive=${receiveAmount} (sendAll=${!!isSendAll}); deposit fee measured at order creation`,
    );

    const quote: SwapQuote = {
      id: `peg_quote_${Date.now()}`,
      type: swapType,
      sendAsset,
      receiveAsset,
      sendAmount,
      receiveAmount,
      exchangeRate: 1.0, // 1:1 for peg operations
      networkFee,
      serviceFee,
      settlementFeeRate,
      minAmount: limits.minAmountWithFee,
      maxAmount: limits.maxAmount ?? NO_MAX_AMOUNT_FALLBACK, // No max for pegs
      expiresAt: Date.now() + 3600000, // 1 hour for pegs
      isSendAll,
    };

    return quote;
  }

  // Error Helpers

  private insufficientFundsError(message: string): SwapProviderError {
    return new SwapProviderError({ code: SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS, message });
  }

  private pegFeeExceedsAmountError(
    direction: 'Peg-in' | 'Peg-out',
    fee: number,
    amount: number,
  ): SwapProviderError {
    return new SwapProviderError({
      code: SwapProviderErrorCode.PEG_FEE_EXCEEDS_AMOUNT,
      message: `${direction} fee ${fee} exceeds amount ${amount}`,
    });
  }

  private assertPegSendAllAboveMinimum(
    resolvedAmount: number,
    isPegIn: boolean,
    sendAsset: Asset,
  ): void {
    const limits = calculateSwapLimits(
      isPegIn ? SwapType.PEG_IN : SwapType.PEG_OUT,
      this.serverStatus,
    );
    if (resolvedAmount <= 0 || resolvedAmount < limits.minAmountWithFee) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.BELOW_MINIMUM,
        message: `Resolved send-max amount ${resolvedAmount} below peg minimum ${limits.minAmountWithFee}`,
        asset: sendAsset,
        minAmount: limits.minAmountWithFee,
      });
    }
  }

  /**
   * Resolve the deposit amount from a dry-run/broadcast result and validate it: a Send-Max sweep
   * must clear the peg minimum; a fixed amount must not be entirely consumed by the deposit fee.
   */
  private resolvePegSendAmount(
    fee: number,
    quotedAmount: number,
    isSendAll: boolean | undefined,
    resolvedSweepAmount: number,
    isPegIn: boolean,
    sendAsset: Asset,
  ): number {
    const amount = isSendAll ? resolvedSweepAmount : quotedAmount;

    if (isSendAll) {
      this.assertPegSendAllAboveMinimum(amount, isPegIn, sendAsset);
    } else if (fee > amount) {
      throw this.pegFeeExceedsAmountError(isPegIn ? 'Peg-in' : 'Peg-out', fee, amount);
    }

    return amount;
  }

  /**
   * Build the FAILED SwapOrder for a swap/peg that threw: classify into a localized
   * `error`, keep the raw `errorMessage`, and (for pegs) mark the DB order FAILED.
   */
  private async buildFailedSwapOrder(
    order: SwapOrder,
    error: unknown,
    classify: (error: unknown) => LocalizableError,
    pegOrderId?: string,
  ): Promise<SwapOrder> {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error(LOG_TAG, `${order.quote.type} execution failed:`, errorMessage);

    if (pegOrderId) {
      await swapOrderStorage
        .updateStatus(pegOrderId, DbSwapOrderStatus.FAILED)
        .catch(e => logger.error(LOG_TAG, `Failed to mark order ${pegOrderId} as FAILED:`, e));
    }

    return {
      ...order,
      status: SwapFlowState.FAILED,
      errorMessage,
      error: classify(error),
      updatedAt: Date.now(),
    };
  }

  /**
   * Create the SideSwap order (`start_swap_web`/`start_peg`). Coin selection, signing,
   * broadcast, and (for pegs) the DB persist happen later, in `executeSwap`.
   */
  async createOrder(quote: SwapQuote): Promise<SwapOrder> {
    switch (quote.type) {
      case SwapType.ATOMIC_SWAP:
        // Follow how the quote was produced — Instant create stays for quotes made while
        // USE_INSTANT_ATOMIC_SWAPS was true (non-market providerData).
        return isMarketQuoteProviderData(quote.providerData)
          ? this.createMarketSwapOrder(quote)
          : this.createAtomicSwapOrder(quote);
      case SwapType.PEG_IN:
        return this.createPegOrder(quote, true);
      case SwapType.PEG_OUT:
        return this.createPegOrder(quote, false);
      default:
        throw new Error(`Unsupported swap type: ${quote.type}`);
    }
  }

  private async createAtomicSwapOrder(quote: SwapQuote): Promise<SwapOrder> {
    const sendAssetLiquidId = getSwapAssetLiquidId(quote.sendAsset, quote.receiveAsset);
    if (!sendAssetLiquidId) {
      throw new Error('Could not determine Liquid asset ID for swap');
    }

    const sendBitcoins = quote.sendAsset.isLBTC();
    const swapWebResult = await this.ws.startSwapWeb({
      asset: sendAssetLiquidId,
      price: quote.exchangeRate,
      sendBitcoins,
      sendAmount: quote.sendAmount,
      recvAmount: quote.receiveAmount,
    });

    logger.log(LOG_TAG, `Swap started: order_id=${swapWebResult.order_id}`);

    if (swapWebResult.send_asset === swapWebResult.recv_asset) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.VALIDATION_ERROR,
        message: 'Swap order has identical send/receive assets',
      });
    }
    if (swapWebResult.send_amount <= 0 || swapWebResult.recv_amount <= 0) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.VALIDATION_ERROR,
        message: 'Swap order has a non-positive amount',
      });
    }
    if (!verifySwapOrderAgainstUserInput(swapWebResult, quote)) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.SWAP_ORDER_MISMATCH,
        message:
          `Order mismatch: server returned ${swapWebResult.send_asset}/${swapWebResult.send_amount} -> ` +
          `${swapWebResult.recv_asset}/${swapWebResult.recv_amount}, expected ` +
          `${quote.sendAsset.toLiquidId()}/${
            quote.sendAmount
          } -> ${quote.receiveAsset.toLiquidId()}/${quote.receiveAmount}`,
      });
    }

    // start_swap_web echoes back the amounts actually locked in for this order,
    // which can differ slightly from the pre-order quote if the price moved between
    // the price-stream subscription and order creation. Fold the confirmed amounts
    // back into the quote so every downstream consumer (review screen, execution,
    // persistence) reads one consistent value instead of a stale estimate.
    const confirmedQuote: SwapQuote = {
      ...quote,
      sendAmount: swapWebResult.send_amount,
      receiveAmount: swapWebResult.recv_amount,
    };

    return {
      id: this.generateOrderId(),
      quote: confirmedQuote,
      status: SwapFlowState.PENDING_EXECUTION,
      serviceOrderId: swapWebResult.order_id,
      providerData: { swapWebResult } satisfies AtomicSwapProviderData,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  /** Build a local PENDING_EXECUTION order from market preview data (no server order yet). */
  private createMarketSwapOrder(quote: SwapQuote): SwapOrder {
    if (!isMarketQuoteProviderData(quote.providerData)) {
      throw new Error('Market createOrder requires market preview providerData');
    }
    const marketData = quote.providerData;
    logger.log(LOG_TAG, `Market order staged from preview (quoteSubId=${marketData.quoteSubId})`);
    return {
      id: this.generateOrderId(),
      quote,
      status: SwapFlowState.PENDING_EXECUTION,
      serviceOrderId: String(marketData.quoteSubId),
      providerData: marketData,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  private async createPegOrder(quote: SwapQuote, isPegIn: boolean): Promise<SwapOrder> {
    if (!this._bitcoinNetwork || !this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    // The receive address is an input to `start_peg` and is bound to the resulting
    // peg order server-side, so it must be reused unchanged at execute time.
    const recvNetwork = isPegIn ? this._liquidNetwork : this._bitcoinNetwork;
    const recvAddr = await recvNetwork.getReceiveAddress();
    if (!recvAddr?.address) {
      throw new Error(`Failed to get ${isPegIn ? 'Liquid' : 'Bitcoin'} receive address`);
    }

    const pegResult = await this.ws.startPeg({ pegIn: isPegIn, recvAddr: recvAddr.address });

    logger.log(LOG_TAG, `${isPegIn ? 'Peg-in' : 'Peg-out'} order created: ${pegResult.order_id}`);
    logger.log(
      LOG_TAG,
      `Peg address (send ${isPegIn ? 'BTC' : 'L-BTC'} here): ${pegResult.peg_addr.substring(
        0,
        20,
      )}...`,
    );

    // The rate SideSwap will build its payout at, read from the order instead of guessed from
    // their schedule. Peg-out only: a peg-in pays out on Liquid and reports `fee_rate: null`.
    // Best-effort — a failure costs accuracy, not the order, so fall back to the schedule.
    // Started here and awaited below so it overlaps the GDK dry run instead of queueing behind it.
    const payoutRateRequest = isPegIn
      ? null
      : this.ws
          .getPegStatus(pegResult.order_id, false)
          .then(status => {
            logger.log(LOG_TAG, `Peg-out payout rate from server: ${status.fee_rate ?? 'ABSENT'}`);
            return status.fee_rate;
          })
          .catch(error => {
            logger.warn(LOG_TAG, 'Could not read peg_status.fee_rate, quoting the schedule', error);
            return null;
          });

    // Dry-run against the real peg address, real UTXOs and the rate we will broadcast at, so the
    // review screen shows the fee actually paid and an unaffordable amount fails before the slider.
    // Our deposit rate on a peg-in; on a peg-out our deposit is Liquid and this is only the
    // last-resort fallback for SideSwap's payout rate.
    const btcFeeRate = getPegBitcoinFeeRate(feeEstimateService.getCachedRates());
    const depositFeeRate = isPegIn ? btcFeeRate : LIQUID_DEFAULT_FEE_RATE;

    let estimateResult: { fee: number; vsize: number; sendAmount: number };
    try {
      estimateResult = await walletService.estimateFee({
        address: pegResult.peg_addr,
        amount: quote.sendAmount,
        assetId: isPegIn ? AssetId.BTC : AssetId.LBTC,
        feeRate: depositFeeRate,
        sendAll: quote.isSendAll,
      });
    } catch (error) {
      // FeeEstimateTimeoutError localizes itself; GDK errors need peg classification so
      // "insufficient funds for fees" reaches the user as that and not a generic failure.
      throw error instanceof FeeEstimateTimeoutError ? error : classifyPegError(error);
    }

    logger.log(
      LOG_TAG,
      `Deposit tx estimate: fee=${estimateResult.fee} at ${depositFeeRate} Sat/vB, ` +
        `vsize=${estimateResult.vsize}, sendAll=${!!quote.isSendAll}`,
    );

    // A greedy sweep resolves to balance − fee, which GDK reports back on the addressee.
    const sendAmount = this.resolvePegSendAmount(
      estimateResult.fee,
      quote.sendAmount,
      quote.isSendAll,
      estimateResult.sendAmount,
      isPegIn,
      quote.sendAsset,
    );

    const { serviceFee, networkFee, settlementFeeRate, receiveAmount } = calculatePegFees(
      sendAmount,
      isPegIn,
      this.serverStatus,
      btcFeeRate,
      await payoutRateRequest,
    );

    const confirmedQuote: SwapQuote = {
      ...quote,
      sendAmount,
      serviceFee,
      networkFee,
      settlementFeeRate,
      receiveAmount,
      // The rate travels with the fee so execute time reuses it verbatim: the cache refreshes on
      // a timer, and a re-read would resolve a different sweep amount than the user approved.
      depositTxFee: { amount: estimateResult.fee, feeRate: depositFeeRate },
    };

    return {
      id: this.generateOrderId(),
      quote: confirmedQuote,
      status: SwapFlowState.PENDING_EXECUTION,
      serviceOrderId: pegResult.order_id,
      depositAddress: pegResult.peg_addr,
      settleAddress: recvAddr.address,
      expiresAt: pegResult.expires_at,
      providerData: { pegResult, recvAddress: recvAddr.address } satisfies PegProviderData,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  async executeSwap(order: SwapOrder): Promise<SwapOrder> {
    const swapType = order.quote.type;

    switch (swapType) {
      case SwapType.ATOMIC_SWAP:
        // Follow how the quote was produced — see createOrder's ATOMIC_SWAP case.
        return isMarketQuoteProviderData(order.providerData)
          ? this.executeMarketSwapOrder(order, order.providerData)
          : this.executeAtomicSwap(order);
      case SwapType.PEG_IN:
        return this.executePegIn(order);
      case SwapType.PEG_OUT:
        return this.executePegOut(order);
      default:
        throw new Error(`Unsupported swap type: ${swapType}`);
    }
  }

  /**
   * Execute an atomic swap on Liquid network
   *
   * Instant Swaps flow:
   * 1. Get UTXOs from Liquid network
   * 2. Select UTXOs for send amount (coin selection)
   * 3. Get receive and change addresses
   * 4. Call swap_start HTTP -> PSET to sign
   * 5. Sign PSET via GDK
   * 6. Call swap_sign HTTP -> submit signed PSET
   * 7. Wait for swap_done WebSocket notification
   *
   * Market API flow (default while USE_INSTANT_ATOMIC_SWAPS is false): see
   * `executeMarketSwapOrder`.
   */
  private async executeAtomicSwap(order: SwapOrder): Promise<SwapOrder> {
    if (!this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    const { quote } = order;
    const swapWebResult = (order.providerData as AtomicSwapProviderData | undefined)?.swapWebResult;
    if (!swapWebResult) {
      throw new Error('Missing swapWebResult — order was not created via createOrder');
    }
    if (!isTrustedSideswapUploadUrl(swapWebResult.upload_url)) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.SWAP_UNTRUSTED_ENDPOINT,
        message: `Untrusted swap upload URL: ${swapWebResult.upload_url}`,
      });
    }

    const walletId = this.getWalletId();

    try {
      logger.log(LOG_TAG, 'Starting atomic swap execution...');

      const allUtxos = await this._liquidNetwork.getUnspentOutputs(0);

      const sendAssetUtxos = allUtxos[swapWebResult.send_asset] || [];
      if (sendAssetUtxos.length === 0) {
        throw this.insufficientFundsError(
          `No UTXOs available for asset ${swapWebResult.send_asset}`,
        );
      }

      const selectedUtxos = selectUtxosCoveringAmount(sendAssetUtxos, swapWebResult.send_amount);
      if (!selectedUtxos) {
        throw this.insufficientFundsError('Insufficient balance for swap');
      }

      const selectedSum = selectedUtxos.reduce((sum, utxo) => sum + (utxo.satoshi || 0), 0);
      logger.log(LOG_TAG, `Selected ${selectedUtxos.length} UTXOs, total: ${selectedSum}`);

      const recvAddr = await this._liquidNetwork.getReceiveAddress();
      const changeAddr = await this._liquidNetwork.getReceiveAddress();

      if (!recvAddr?.address || !changeAddr?.address) {
        throw new Error('Failed to get addresses');
      }

      const inputs: SwapStartInput[] = selectedUtxos.map(utxo => ({
        txid: utxo.txhash || '',
        vout: utxo.pt_idx ?? 0,
        value: utxo.satoshi || 0,
        asset: utxo.asset_id || '',
        asset_bf: utxo.assetblinder || '',
        value_bf: utxo.amountblinder || '',
      }));

      const swapStartResult = await this.http.swapStart(swapWebResult.upload_url, {
        order_id: swapWebResult.order_id,
        inputs,
        recv_addr: recvAddr.address,
        change_addr: changeAddr.address,
        send_asset: swapWebResult.send_asset,
        send_amount: swapWebResult.send_amount,
        recv_asset: swapWebResult.recv_asset,
        recv_amount: swapWebResult.recv_amount,
      });

      logger.log(LOG_TAG, 'Got PSET from swap_start');

      const psbtDetails = await this._liquidNetwork.getPsbtDetails(swapStartResult.pset, allUtxos);
      if (!isSwapPsetDeltaApproved(psbtDetails, swapWebResult)) {
        throw new SwapProviderError({
          code: SwapProviderErrorCode.SWAP_VERIFICATION_FAILED,
          message:
            'PSET verification failed: signed wallet effect does not match the approved swap',
        });
      }
      logger.log(LOG_TAG, 'PSET verified against approved order');

      // allUtxos is the signing context, not just the selected inputs.
      const signedResult = await this._liquidNetwork.signPsbt(swapStartResult.pset, allUtxos);

      logger.log(LOG_TAG, 'PSET signed');

      // Subscribe before submitting: the server may send swap_done immediately
      // after swap_sign, even before its HTTP response lands.
      const swapDonePromise = this.waitForSwapDone(swapWebResult.order_id);

      await this.http.swapSign(swapWebResult.upload_url, {
        order_id: swapWebResult.order_id,
        pset: signedResult.psbt,
        submit_id: swapStartResult.submit_id,
      });

      logger.log(LOG_TAG, 'Signed PSET submitted, waiting for swap_done...');

      const swapDone = await swapDonePromise;

      if (swapDone.status === 'Success') {
        logger.log(LOG_TAG, `Swap completed: txid=${swapDone.txid}`);

        // Persist order to database on success only.
        // Saves ghostTxnAmount/DeliverAmount/Fee from the
        // swap_done params, not the pre-order quote — swapDone is the final settled truth,
        // so we mirror that here instead of the (possibly stale) quote estimate.
        await swapOrderStorage.save({
          orderId: swapWebResult.order_id,
          walletId,
          fromAsset: quote.sendAsset.id,
          toAsset: quote.receiveAsset.id,
          depositAddress: '', // Atomic swaps don't have a deposit address
          settleAddress: recvAddr.address,
          depositAmount: swapDone.send_amount.toString(),
          settleAmount: swapDone.recv_amount.toString(),
          serviceFeeType: ServiceFeeType.PERCENTAGE,
          serviceFeeValue: '0', // Their margin is inside the price; the client pays no cut
          // What the user was charged, not what the transaction cost: SideSwap subtracts
          // `fixed_fee` inside `recv_amount` (sideswap_common/src/pset.rs, get_recv_amount).
          // `swapDone.network_fee` is the tx's own fee — 51 against a 56 charge on a measured
          // swap — and GDK already reports it on the row.
          settleNetworkFee: quote.networkFee.toString(),
          status: SwapOrderStatus.PROCESSING,
          serviceType: ServiceType.SIDESWAP,
          swapType: SwapType.ATOMIC_SWAP,
          orderType: OrderType.FIXED,
          exchangeRate: swapDone.price.toString(),
          onchainTxHash: swapDone.txid,
        });

        return {
          ...order,
          status: SwapFlowState.SUCCESS,
          txHash: swapDone.txid,
          updatedAt: Date.now(),
        };
      } else {
        throw new Error(swapDone.error_msg || 'Swap failed');
      }
    } catch (error) {
      // Failed atomic swaps aren't persisted (no pegOrderId → no DB write).
      return this.buildFailedSwapOrder(order, error, classifyAtomicSwapError);
    }
  }

  /**
   * Run the market swap against Review's locked Success quote:
   * get_quote → verify → sign → finalize → taker_sign (see `executeMarketAtomicSwap`).
   * If locked `get_quote` fails, may acquire a fresh quote only when it is no worse than
   * the confirmed amounts (`SWAP_ORDER_MISMATCH` otherwise).
   */
  private async executeMarketSwapOrder(
    order: SwapOrder,
    marketData: MarketQuoteProviderData,
  ): Promise<SwapOrder> {
    if (!this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    const { quote } = order;
    const walletId = this.getWalletId();

    try {
      if (!this.ws.isConnected) {
        await this.connect();
      }

      logger.log(LOG_TAG, 'Starting market swap execution...');

      const result = await this.enqueueMarketOp(async () => {
        await this.closeMarketQuoteStreamInQueue();
        try {
          return await executeMarketAtomicSwap(
            {
              marketApi: this.getMarketApi(),
              liquidNetwork: this._liquidNetwork!,
              addresses: this.cachedMarketStreamAddresses(order.id, walletId),
            },
            {
              sendAsset: quote.sendAsset,
              receiveAsset: quote.receiveAsset,
              sendAmount: quote.sendAmount,
              receiveAmount: quote.receiveAmount,
              networkFee: quote.networkFee,
              serviceFee: quote.serviceFee,
              providerData: marketData,
            },
          );
        } finally {
          // Once execution was attempted the addresses may be on-chain; never reuse them.
          this.marketStreamAddresses = null;
        }
      });

      logger.log(LOG_TAG, `Market swap completed: txid=${result.txid}`);

      try {
        await swapOrderStorage.save({
          orderId: String(result.quoteId),
          walletId,
          fromAsset: quote.sendAsset.id,
          toAsset: quote.receiveAsset.id,
          depositAddress: '',
          settleAddress: result.settleAddress,
          depositAmount: result.sendAmount.toString(),
          settleAmount: result.receiveAmount.toString(),
          serviceFeeType: ServiceFeeType.FLAT,
          serviceFeeValue: result.serviceFee.toString(),
          settleNetworkFee: result.networkFee.toString(),
          status: SwapOrderStatus.PROCESSING,
          serviceType: ServiceType.SIDESWAP,
          swapType: SwapType.ATOMIC_SWAP,
          orderType: OrderType.FIXED,
          exchangeRate: result.exchangeRate.toString(),
          onchainTxHash: result.txid,
        });
      } catch (error) {
        logger.error(
          LOG_TAG,
          `Market swap settled (txid=${result.txid}) but failed to persist order`,
          error,
        );
      }

      return {
        ...order,
        quote: {
          ...quote,
          sendAmount: result.sendAmount,
          receiveAmount: result.receiveAmount,
          exchangeRate: result.exchangeRate,
          networkFee: result.networkFee,
          serviceFee: result.serviceFee,
          serviceFeeAsset: result.feeAsset,
          networkFeeAsset: result.feeAsset,
          providerData: {
            ...marketData,
            quoteId: result.quoteId,
          },
        },
        status: SwapFlowState.SUCCESS,
        txHash: result.txid,
        serviceOrderId: String(result.quoteId),
        updatedAt: Date.now(),
      };
    } catch (error) {
      return this.buildFailedSwapOrder(order, error, classifyAtomicSwapError);
    }
  }

  /**
   * Wait for swap_done WebSocket notification
   */
  private waitForSwapDone(orderId: string, timeoutMs: number = 60000): Promise<SwapDoneResult> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.ws.off('swapDone', handler);
        reject(new Error('Swap timeout - no response from server'));
      }, timeoutMs);

      const handler = (result: SwapDoneResult) => {
        if (result.order_id === orderId) {
          clearTimeout(timeout);
          this.ws.off('swapDone', handler);
          resolve(result);
        }
      };

      this.ws.on('swapDone', handler);
    });
  }

  /**
   * Execute a peg-in operation (BTC → L-BTC)
   *
   * Flow:
   * 1. Create BTC transaction to peg address
   * 2. Persist order to database BEFORE broadcast
   * 3. Sign and broadcast BTC transaction
   * 4. Return order with EXECUTING status (tracked via status polling)
   */
  private async executePegIn(order: SwapOrder): Promise<SwapOrder> {
    if (!this._bitcoinNetwork || !this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    const { quote } = order;
    const walletId = this.getWalletId();
    const { pegResult, recvAddress: liquidRecvAddress } =
      (order.providerData as PegProviderData | undefined) ?? {};
    if (!pegResult || !liquidRecvAddress) {
      throw new Error('Missing pegResult — order was not created via createOrder');
    }
    const pegOrderId = pegResult.order_id;
    // Mark the DB order FAILED on error only once it has been persisted — a fee-exceeds
    // or create-tx failure throws before the save below (nothing to clean up).
    let orderPersisted = false;

    try {
      logger.log(LOG_TAG, 'Starting peg-in execution...');

      // Reuse the rate the order was quoted at: a fresh read of the timer-refreshed cache would
      // resolve a different sweep amount than the user approved.
      const btcFeeRate =
        quote.depositTxFee?.feeRate ?? getPegBitcoinFeeRate(feeEstimateService.getCachedRates());

      const txDetails = await this._bitcoinNetwork.createTransaction({
        addressees: [
          {
            address: pegResult.peg_addr,
            satoshi: quote.sendAmount,
          },
        ],
        feeRate: btcFeeRate,
        sendAll: quote.isSendAll,
      });

      logger.log(
        LOG_TAG,
        `BTC tx created: vsize=${txDetails.transaction_vsize}, fee=${txDetails.fee}, rate=${btcFeeRate}`,
      );
      const depositAmount = this.resolvePegSendAmount(
        txDetails.fee,
        quote.sendAmount,
        quote.isSendAll,
        txDetails.addressees?.[0]?.satoshi ?? 0,
        true,
        quote.sendAsset,
      );

      // Persist before broadcasting so a failed broadcast still leaves a record.
      await swapOrderStorage.save({
        orderId: pegResult.order_id,
        walletId,
        fromAsset: quote.sendAsset.id,
        toAsset: quote.receiveAsset.id,
        depositAddress: pegResult.peg_addr,
        settleAddress: liquidRecvAddress,
        depositAmount: depositAmount.toString(),
        settleAmount: quote.receiveAmount.toString(),
        serviceFeeType: ServiceFeeType.PERCENTAGE,
        serviceFeeValue: pegServiceFeePercent(this.serverStatus, true).toString(),
        depositNetworkFee: txDetails.fee?.toString(),
        status: SwapOrderStatus.WAITING,
        serviceType: ServiceType.SIDESWAP,
        swapType: SwapType.PEG_IN,
        orderType: OrderType.VARIABLE,
        exchangeRate: '1',
        expiresAt: pegResult.expires_at ? new Date(pegResult.expires_at) : undefined,
      });
      orderPersisted = true;

      const signedTx = await this._bitcoinNetwork.signTransaction(txDetails, false); // false = not Liquid
      const broadcastResult = await this._bitcoinNetwork.sendTransaction(signedTx, {
        kind: 'send',
        assetId: quote.sendAsset.id,
        amount: depositAmount,
        feeAmount: txDetails.fee,
        createdTx: txDetails,
      });

      const txHash = broadcastResult?.txhash || broadcastResult?.txid;
      logger.log(LOG_TAG, `Peg-in BTC tx broadcast: ${txHash}`);
      logger.log(
        LOG_TAG,
        `Peg-in order saved: depositAmount=${depositAmount}, settleAmount=${quote.receiveAmount}, fee=${txDetails.fee}, feePercent=${this.serverStatus?.server_fee_percent_peg_in}`,
      );

      await swapOrderStorage.updateStatus(pegResult.order_id, SwapOrderStatus.WAITING, {
        onchainTxHash: txHash,
      });

      // Polling carries the order the rest of the way: it writes confirmations
      // and completion to the database until the L-BTC arrives.
      this.startStatusPolling(pegResult.order_id, true /* isPegIn */);

      return {
        ...order,
        status: SwapFlowState.EXECUTING,
        txHash,
        updatedAt: Date.now(),
      };
    } catch (error) {
      return this.buildFailedSwapOrder(
        order,
        error,
        classifyPegError,
        orderPersisted ? pegOrderId : undefined,
      );
    }
  }

  /**
   * Reserve a SideSwap peg-in address for a BTC→L-BTC peg funded externally
   * (i.e. the user sends BTC from an outside wallet, not from the in-app
   * Bitcoin balance — that path is `executePegIn`).
   *
   * Persists the order and starts status polling so L-BTC is credited once
   * SideSwap detects the incoming BTC transaction.
   */
  async createDirectPegInOrder(): Promise<{
    orderId: string;
    pegAddress: string;
    expiresAt: number;
  }> {
    if (!this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }
    if (!this.ws.isConnected) {
      await this.connect();
    }

    const liquidRecv = await this._liquidNetwork.getReceiveAddress();
    if (!liquidRecv?.address) {
      throw new Error('Failed to get Liquid receive address');
    }

    const pegResult = await this.ws.startPeg({
      pegIn: true,
      recvAddr: liquidRecv.address,
    });

    logger.log(LOG_TAG, `Direct peg-in order created: ${pegResult.order_id}`);

    await swapOrderStorage.save({
      orderId: pegResult.order_id,
      walletId: this.getWalletId(),
      fromAsset: AssetId.BTC,
      toAsset: AssetId.LBTC,
      depositAddress: pegResult.peg_addr,
      settleAddress: liquidRecv.address,
      depositAmount: '0',
      serviceFeeType: ServiceFeeType.PERCENTAGE,
      serviceFeeValue: pegServiceFeePercent(this.serverStatus, true).toString(),
      status: SwapOrderStatus.WAITING,
      serviceType: ServiceType.SIDESWAP,
      swapType: SwapType.PEG_IN,
      orderType: OrderType.VARIABLE,
      exchangeRate: '1',
      expiresAt: pegResult.expires_at ? new Date(pegResult.expires_at) : undefined,
    });

    this.startStatusPolling(pegResult.order_id, true);

    return {
      orderId: pegResult.order_id,
      pegAddress: pegResult.peg_addr,
      expiresAt: pegResult.expires_at,
    };
  }

  /**
   * Execute a peg-out operation (L-BTC → BTC)
   *
   * Flow:
   * 1. Create L-BTC transaction to peg address
   * 2. Persist order to database BEFORE broadcast
   * 3. Blind, sign and broadcast L-BTC transaction
   * 4. Return order with EXECUTING status (tracked via status polling)
   */
  private async executePegOut(order: SwapOrder): Promise<SwapOrder> {
    if (!this._bitcoinNetwork || !this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    const { quote } = order;
    const walletId = this.getWalletId();
    const { pegResult, recvAddress: btcRecvAddress } =
      (order.providerData as PegProviderData | undefined) ?? {};
    if (!pegResult || !btcRecvAddress) {
      throw new Error('Missing pegResult — order was not created via createOrder');
    }
    const pegOrderId = pegResult.order_id;
    // Mark the DB order FAILED on error only once it has been persisted — a fee-exceeds
    // or create-tx failure throws before the save below (nothing to clean up).
    let orderPersisted = false;

    try {
      logger.log(LOG_TAG, 'Starting peg-out execution...');

      // The rate is the one the order was quoted and dry-run at, so the broadcast
      // fee matches the review screen.
      const txDetails = await this._liquidNetwork.createTransaction({
        addressees: [
          {
            address: pegResult.peg_addr,
            satoshi: quote.sendAmount,
            asset_id: AssetLiquidId.LBTC,
          },
        ],
        feeRate: quote.depositTxFee?.feeRate ?? LIQUID_DEFAULT_FEE_RATE,
        sendAll: quote.isSendAll,
      });

      logger.log(
        LOG_TAG,
        `L-BTC tx created: vsize=${txDetails.transaction_vsize}, fee=${txDetails.fee}, ` +
          `rate=${quote.depositTxFee?.feeRate ?? LIQUID_DEFAULT_FEE_RATE}`,
      );
      const depositAmount = this.resolvePegSendAmount(
        txDetails.fee,
        quote.sendAmount,
        quote.isSendAll,
        txDetails.addressees?.[0]?.satoshi ?? 0,
        false,
        quote.sendAsset,
      );

      // Persist before broadcasting so a failed broadcast still leaves a record.
      await swapOrderStorage.save({
        orderId: pegResult.order_id,
        walletId,
        fromAsset: quote.sendAsset.id,
        toAsset: quote.receiveAsset.id,
        depositAddress: pegResult.peg_addr,
        settleAddress: btcRecvAddress,
        depositAmount: depositAmount.toString(),
        settleAmount: quote.receiveAmount.toString(),
        serviceFeeType: ServiceFeeType.PERCENTAGE,
        serviceFeeValue: pegServiceFeePercent(this.serverStatus, false).toString(),
        depositNetworkFee: txDetails.fee?.toString(),
        status: SwapOrderStatus.WAITING,
        serviceType: ServiceType.SIDESWAP,
        swapType: SwapType.PEG_OUT,
        orderType: OrderType.VARIABLE,
        exchangeRate: '1',
        expiresAt: pegResult.expires_at ? new Date(pegResult.expires_at) : undefined,
      });
      orderPersisted = true;

      const signedTx = await this._liquidNetwork.signTransaction(txDetails, true); // true = blind first
      const broadcastResult = await this._liquidNetwork.sendTransaction(signedTx, {
        kind: 'send',
        assetId: quote.sendAsset.id,
        amount: depositAmount,
        feeAmount: txDetails.fee,
        createdTx: txDetails,
      });

      const txHash = broadcastResult?.txhash || broadcastResult?.txid;
      logger.log(LOG_TAG, `Peg-out L-BTC tx broadcast: ${txHash}`);
      logger.log(
        LOG_TAG,
        `Peg-out order saved: depositAmount=${depositAmount}, settleAmount=${quote.receiveAmount}, fee=${txDetails.fee}, feePercent=${this.serverStatus?.server_fee_percent_peg_out}`,
      );

      await swapOrderStorage.updateStatus(pegResult.order_id, SwapOrderStatus.WAITING, {
        onchainTxHash: txHash,
      });

      // Polling carries the order the rest of the way: it writes confirmations
      // and completion to the database until the BTC arrives.
      this.startStatusPolling(pegResult.order_id, false /* isPegIn */);

      return {
        ...order,
        status: SwapFlowState.EXECUTING,
        txHash,
        updatedAt: Date.now(),
      };
    } catch (error) {
      return this.buildFailedSwapOrder(
        order,
        error,
        classifyPegError,
        orderPersisted ? pegOrderId : undefined,
      );
    }
  }

  /**
   * Get peg status for an order
   *
   * @param orderId - SideSwap order ID
   * @param isPegIn - true for peg-in, false for peg-out
   * @returns Peg status with transaction details
   */
  async getPegStatus(orderId: string, isPegIn: boolean): Promise<PegStatusResult> {
    if (!this.ws.isConnected) {
      await this.connect();
    }
    return toDbPegStatus(await this.ws.getPegStatus(orderId, isPegIn));
  }

  supportsSwapType(type: SwapType): boolean {
    return [SwapType.ATOMIC_SWAP, SwapType.PEG_IN, SwapType.PEG_OUT].includes(type);
  }

  // ============================================
  // PEG STATUS POLLING
  // ============================================

  /**
   * Start polling for a peg order's status
   *
   * @param orderId - SideSwap order ID
   * @param isPegIn - true for peg-in (BTC→L-BTC), false for peg-out (L-BTC→BTC)
   */
  startStatusPolling(orderId: string, isPegIn: boolean): void {
    // Don't start duplicate polling
    if (this.activePolling.has(orderId)) {
      logger.log(LOG_TAG, `Already polling order: ${orderId}`);
      return;
    }

    logger.log(LOG_TAG, `Starting status polling for order: ${orderId}`);

    // Set up interval for subsequent polls
    const intervalId = setInterval(() => {
      this.fetchAndUpdatePegStatus(orderId, isPegIn);
    }, PEG_STATUS_POLL_INTERVAL_MS);

    this.activePolling.set(orderId, {
      orderId,
      isPegIn,
      startedAt: Date.now(),
      intervalId,
    });

    // Initial fetch — must come after activePolling.set() so stopPolling()
    // can find the entry if the fetch resolves to a final state immediately
    this.fetchAndUpdatePegStatus(orderId, isPegIn);
  }

  /**
   * Stop polling for a specific order
   */
  stopStatusPolling(orderId: string): void {
    const entry = this.activePolling.get(orderId);
    if (entry) {
      clearInterval(entry.intervalId);
      this.activePolling.delete(orderId);
      logger.log(LOG_TAG, `Stopped polling for order: ${orderId}`);
    }
  }

  /** Stop all active polling and drop wallet-scoped caches. */
  stopAllPolling(): void {
    this.activePolling.forEach(entry => {
      clearInterval(entry.intervalId);
    });
    this.activePolling.clear();
    this.activeMarketQuoteStream?.stop();
    this.marketPreviewAddresses = null;
    this.marketStreamAddresses = null;
    this.marketsCache = null;
    walletService.off(WalletEvent.TRANSACTIONS_UPDATED, this.completeConfirmedSwaps);
    logger.log(LOG_TAG, 'Stopped all polling');
  }

  /**
   * Resume polling for all active peg orders from database
   * Call this on app startup/foreground
   */
  async resumePollingForActiveOrders(): Promise<void> {
    try {
      // Get all active peg orders from database
      const pegOrders = await swapOrderStorage.getActiveOrders(undefined, {
        swapType: [SwapType.PEG_IN, SwapType.PEG_OUT],
      });

      logger.log(LOG_TAG, `Resuming polling for ${pegOrders.length} active peg orders`);

      for (const order of pegOrders) {
        const isPegIn = order.swapType === SwapType.PEG_IN;
        this.startStatusPolling(order.orderId, isPegIn);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Error resuming polling:', error);
    }
  }

  /**
   * Trigger an immediate status fetch for an order
   *
   * Use this when viewing order details to ensure fresh data is displayed,
   * especially after app restart when the order may have progressed while
   * the app was closed.
   *
   * This will also start polling if not already polling.
   */
  async refreshPegStatusNow(orderId: string, isPegIn: boolean): Promise<void> {
    logger.log(LOG_TAG, `Immediate refresh requested for order: ${orderId}`);

    // Fetch immediately
    await this.fetchAndUpdatePegStatus(orderId, isPegIn);

    // Ensure polling is running (won't duplicate if already polling)
    if (!this.activePolling.has(orderId)) {
      this.startStatusPolling(orderId, isPegIn);
    }
  }

  /**
   * Fetch status from SideSwap and update database
   */
  private async fetchAndUpdatePegStatus(orderId: string, isPegIn: boolean): Promise<void> {
    const entry = this.activePolling.get(orderId);

    // Check if polling has exceeded max duration
    if (entry && Date.now() - entry.startedAt > MAX_POLL_DURATION_MS) {
      logger.warn(LOG_TAG, `Max polling duration exceeded for order: ${orderId}`);
      this.stopStatusPolling(orderId);
      return;
    }

    try {
      // Connect if not already connected
      if (!this.ws.isConnected) {
        logger.log(LOG_TAG, 'WebSocket not connected, connecting...');
        try {
          await this.ws.connect();
        } catch (_connectError) {
          logger.warn(LOG_TAG, 'Failed to connect WebSocket, will retry next interval');
          return;
        }
      }

      // Fetch status from SideSwap
      const pegStatus = await this.ws.getPegStatus(orderId, isPegIn);

      // Consolidate transaction states
      const consolidated = consolidatePegStatus(pegStatus);

      // Update database
      await this.updatePegOrderInDatabase(orderId, pegStatus, consolidated);

      // Stop polling if order is complete
      if (consolidated.state === PegState.DONE) {
        logger.log(LOG_TAG, `Order ${orderId} complete, stopping polling`);
        this.stopStatusPolling(orderId);
      }
    } catch (error) {
      logger.error(LOG_TAG, `Error fetching status for ${orderId}:`, error);
      // Don't stop polling on error - will retry next interval
    }
  }

  /**
   * Update database with new peg status
   */
  private async updatePegOrderInDatabase(
    orderId: string,
    pegStatus: WsPegStatusResult,
    consolidated: ConsolidatedPegStatus,
  ): Promise<void> {
    try {
      const order = await swapOrderStorage.getByOrderId(orderId);
      if (!order) {
        logger.warn(LOG_TAG, `Order not found in database: ${orderId}`);
        return;
      }

      // A poll after the payout confirmed must not reopen the order.
      const newStatus =
        order.status === DbSwapOrderStatus.COMPLETED
          ? DbSwapOrderStatus.COMPLETED
          : pegOrderStatus(consolidated.state);
      const transaction = consolidated.transaction;

      const nextSettleAmount = resolvePegSettleAmount(
        pegStatus.peg_in,
        transaction,
        order.settleAmount,
      );
      const nextDepositAmount = resolvePegDepositAmount(transaction, order.depositAmount);

      // Only update if status has changed or we have new transaction data
      const statusChanged = order.status !== newStatus;
      const hasNewPayoutTx = transaction?.payout_txid && !order.payoutTxHash;

      if (!statusChanged && !hasNewPayoutTx && !nextSettleAmount && !nextDepositAmount) {
        return;
      }

      logger.log(
        LOG_TAG,
        `Order ${orderId}: ${order.status} → ${newStatus}, confs=${
          transaction?.detected_confs ?? '?'
        }/${transaction?.total_confs ?? '?'}, payout=${
          transaction?.payout_txid?.substring(0, 10) ?? 'none'
        }`,
      );

      // Build update object
      const updates: {
        onchainTxHash?: string;
        payoutTxHash?: string;
        depositAmount?: string;
        settleAmount?: string;
      } = {};

      if (transaction?.tx_hash && !order.onchainTxHash) {
        updates.onchainTxHash = transaction.tx_hash;
      }

      if (transaction?.payout_txid) {
        updates.payoutTxHash = String(transaction.payout_txid);
      }

      if (nextDepositAmount) {
        updates.depositAmount = nextDepositAmount;
      }

      if (nextSettleAmount) {
        updates.settleAmount = nextSettleAmount;
      }

      // Update status and fields
      await swapOrderStorage.updateStatus(orderId, newStatus, updates);

      // Also update the full peg status JSON for detailed display
      const dbPegStatus = toDbPegStatus(pegStatus);
      await swapOrderStorage.updatePegStatus(orderId, dbPegStatus);

      // The payout may have confirmed before SideSwap's Done reached us.
      if (newStatus === DbSwapOrderStatus.SENDING) {
        await this.completeConfirmedSwaps();
      }
    } catch (error) {
      logger.error(LOG_TAG, `Error updating database for ${orderId}:`, error);
    }
  }
}
