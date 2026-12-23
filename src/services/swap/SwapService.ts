import { EventEmitter } from 'events';
import { AppState, type NativeEventSubscription } from 'react-native';
import type { NetworkService } from '../network/NetworkService';
import type {
  SwapProviderInterface,
  CrossChainSwapProvider,
  ProviderAvailability,
} from './providers/SwapProviderInterface';
import {
  LnSwapKind,
  type LnSettlementRetryOutcome,
  type LnSubmarineLockup,
} from './lightning/LnSwapTypes';
import {
  SideSwapProvider,
  type MarketQuoteStreamHandle,
  type ReviewQuoteStreamHandlers,
} from './providers/SideSwapProvider';
import {
  LightningSwapProvider,
  type ApprovedLnSubmarineExecution,
} from './providers/LightningSwapProvider';
import { ChangellyProvider } from './providers/ChangellyProvider';
import { SideShiftProvider } from './providers/SideShiftProvider';
import {
  SwapQuote,
  SwapOrder,
  SwapType,
  SwapFlowState,
  ServiceType,
  SwapValidationResult,
  SwapValidationError,
  GetQuoteParams,
  CrossChainQuoteMode,
  ValidateSwapParams,
  canSwap,
  getSwapPairsFor,
  getSwapType,
  isPegOrder,
  isBtcLusdtShiftPair,
  getSwappableAssets,
} from './types';
import { swapOrderStorage } from './SwapOrderStorage';
import type { CrossChainLimitRange } from './crossChainProviderSelection';
import type { PegStatusResult, PegStatusTransaction } from '../database/models/SwapOrder';
import type { MarketPreviewParams, MarketQuoteProviderData, ServerStatusResult } from './sideswap';
import { Asset, AssetId } from '../wallet/types';
import { connectivityService } from '../connectivity/ConnectivityService';
import { NetworkUnavailableError } from '../errors/NetworkUnavailableError';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SwapService';

// Debounce rapid AppState transitions (e.g. iOS notification dismissal,
// biometric prompts) to avoid redundant DB scans on foreground resume.
const RESUME_DEBOUNCE_MS = 5000;

export { canSwap, getSwapPairsFor, getSwapType, isPegOrder, getSwappableAssets };

export type SwapServiceEvent = 'statusChanged' | 'quoteUpdated' | 'orderUpdated' | 'error';

export interface CrossChainProviderLimits extends CrossChainLimitRange {
  feePercent: number;
  rate: number;
}

/**
 * Facade that routes each SwapType to its owning provider (SideSwap for atomic swaps/pegs,
 * Boltz for Lightning, a resolved provider for cross-chain) and holds the in-memory
 * quote/order/status for the active flow — none of it persists across restarts.
 *
 * - Cross-chain swap types require resolveCrossChainProvider()/resolveCrossChainProviderAuto() to
 *   run first, or getProviderForType throws; BTC <-> L-USDt always goes to SideShift.
 * - initialize() also resumes each provider's own active-order polling and installs a debounced
 *   AppState listener that re-triggers Boltz monitoring on foreground, since JS timers and the WS
 *   connection can go stale while backgrounded.
 */
class SwapService extends EventEmitter {
  private sideSwapProvider: SideSwapProvider;
  private lightningProvider: LightningSwapProvider;
  private changellyProvider: ChangellyProvider;
  private sideShiftProvider: SideShiftProvider;

  private resolvedCrossChainProvider: CrossChainSwapProvider | null = null;

  private readonly limitsCache = new Map<
    string,
    { value: CrossChainProviderLimits; expiresAt: number }
  >();
  private readonly limitsInFlight = new Map<string, Promise<CrossChainProviderLimits>>();
  /** Bumped on every invalidation so in-flight results can tell they are stale. */
  private limitsGeneration = 0;
  private static readonly LIMITS_CACHE_TTL_MS = 60_000;

  private _liquidNetwork: NetworkService | null = null;
  private _bitcoinNetwork: NetworkService | null = null;

  private currentQuote: SwapQuote | null = null;
  private pendingOrder: SwapOrder | null = null;
  private status: SwapFlowState = SwapFlowState.IDLE;

  private appStateSubscription: NativeEventSubscription | null = null;
  private lastResumeTimestamp = Date.now();

  private readonly implementedSwapTypes: Set<SwapType> = new Set([
    SwapType.ATOMIC_SWAP,
    SwapType.PEG_IN,
    SwapType.PEG_OUT,
    SwapType.LIGHTNING_SWAP,
    SwapType.CROSS_CHAIN_SWAP,
  ]);

  constructor() {
    super();
    this.sideSwapProvider = new SideSwapProvider();
    this.lightningProvider = new LightningSwapProvider();
    this.changellyProvider = new ChangellyProvider();
    this.sideShiftProvider = new SideShiftProvider();
    logger.log(LOG_TAG, 'Created');
  }

  // ============================================
  // LIFECYCLE
  // ============================================

  initialize(liquidNetwork: NetworkService, bitcoinNetwork: NetworkService): void {
    this._liquidNetwork = liquidNetwork;
    this._bitcoinNetwork = bitcoinNetwork;

    // Limits are keyed by asset pair only, so a wallet or network switch has to
    // invalidate them here rather than rely on the key.
    this.clearLimitsCache();

    // Flip any WAITING order whose expiry has already passed to EXPIRED before the
    // providers below resume polling active orders, so an abandoned order doesn't
    // get a 15s status poller re-attached to it on every app launch.
    swapOrderStorage.markExpiredOrders().catch(error => {
      logger.error(LOG_TAG, 'Failed to mark expired orders:', error);
    });

    this.sideSwapProvider.initialize(liquidNetwork, bitcoinNetwork);
    this.lightningProvider.initialize(liquidNetwork);
    this.changellyProvider.initialize();
    this.sideShiftProvider.initialize(liquidNetwork, bitcoinNetwork);

    // Connect Boltz WebSocket for real-time swap status updates.
    // Fire-and-forget: polling serves as fallback if WS connection fails.
    this.lightningProvider.connect().catch(error => {
      logger.warn(LOG_TAG, 'Boltz WS connection failed, using polling fallback:', error);
    });

    // Resume polling for any active orders from previous session
    // This ensures orders continue to be tracked after app restart
    this.sideSwapProvider.resumePollingForActiveOrders().catch(error => {
      logger.error(LOG_TAG, 'Failed to resume peg status polling:', error);
    });
    this.lightningProvider.resumePollingForActiveOrders().catch(error => {
      logger.error(LOG_TAG, 'Failed to resume Boltz status polling:', error);
    });
    this.sideShiftProvider.resumePollingForActiveOrders().catch(error => {
      logger.error(LOG_TAG, 'Failed to resume SideShift status polling:', error);
    });
    this.changellyProvider.resumePollingForActiveOrders().catch(error => {
      logger.error(LOG_TAG, 'Failed to resume Changelly status polling:', error);
    });

    // Resume Boltz monitoring when app returns to foreground.
    // JS timers are suspended while backgrounded; the WebSocket may also
    // be stale. Re-scanning active orders ensures nothing is missed.
    //
    // TODO: Move Boltz-specific lifecycle (AppState listener, debounce
    // timestamp, connect retry) into LightningSwapProvider so SwapService stays
    // provider-agnostic — other providers manage their own polling
    // internally. shutdown() already calls lightningProvider.disconnect(),
    // so cleanup wiring is in place.
    this.appStateSubscription?.remove();
    this.appStateSubscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        const now = Date.now();
        if (now - this.lastResumeTimestamp < RESUME_DEBOUNCE_MS) {
          return;
        }
        this.lastResumeTimestamp = now;

        logger.log(LOG_TAG, 'App foregrounded, resuming Boltz monitoring');
        this.lightningProvider.resumeMonitoring().catch(error => {
          logger.error(LOG_TAG, 'Failed to resume Boltz monitoring on foreground:', error);
        });
      }
    });

    logger.log(LOG_TAG, 'Initialized with network services');
  }

  shutdown(): void {
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;

    this.sideSwapProvider.stopAllPolling();
    this.lightningProvider.disconnect();
    this.sideShiftProvider.stopAllPolling();
    this.changellyProvider.stopAllPolling();

    this.clearLimitsCache();
    this.currentQuote = null;
    this.pendingOrder = null;
    this.status = SwapFlowState.IDLE;
    this.removeAllListeners();

    logger.log(LOG_TAG, 'Shutdown complete');
  }

  /**
   * Drop the in-memory tracking of a wallet's swaps, ahead of its rows and keys being
   * deleted. Boltz polling resumes across every wallet, not just the active one, so a
   * deleted wallet's swaps stay tracked here unless they are dropped explicitly.
   */
  async stopTrackingWallet(walletId: string): Promise<void> {
    try {
      const orders = await swapOrderStorage.getByServiceType(ServiceType.BOLTZ, walletId);
      if (orders.length === 0) return;
      this.lightningProvider.stopTracking(orders.map(order => order.orderId));
      logger.log(
        LOG_TAG,
        `Stopped tracking ${orders.length} Lightning swaps for wallet ${walletId}`,
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to stop tracking wallet swaps:', error);
    }
  }

  private clearLimitsCache(): void {
    this.limitsGeneration++;
    this.limitsCache.clear();
    this.limitsInFlight.clear();
  }

  // ============================================
  // SWAP PAIR MANAGEMENT
  // ============================================

  canSwap(from: Asset, to: Asset): boolean {
    return canSwap(from, to);
  }

  getSwapPairsFor(asset: Asset): Asset[] {
    return getSwapPairsFor(asset);
  }

  getSwapType(from: Asset, to: Asset): SwapType | null {
    return getSwapType(from, to);
  }

  getSwappableAssets(): Asset[] {
    return getSwappableAssets();
  }

  /**
   * Set of lowercase asset ids from SideSwap's `assets` registry, used to gate which Liquid
   * assets the Swap tab offers. Fetched once and cached for the session by the SideSwap provider.
   */
  getSideSwapAssetIds(): Promise<Set<string>> {
    return this.sideSwapProvider.getSideSwapAssetIds();
  }

  /**
   * SideSwap market preview used by the live amount-entry hook.
   * Unlike getQuote(), this does not mutate the global swap flow/current quote.
   */
  getSideSwapMarketPreview(
    params: MarketPreviewParams,
  ): Promise<SwapQuote<MarketQuoteProviderData>> {
    return this.sideSwapProvider.getMarketPreviewQuote(params);
  }

  startSideSwapMarketQuoteStream(handlers: ReviewQuoteStreamHandlers): MarketQuoteStreamHandle {
    if (!this.pendingOrder) {
      throw new Error('No pending order to stream market quotes for');
    }
    return this.sideSwapProvider.startMarketExecutableQuoteStream(this.pendingOrder, handlers);
  }

  // ============================================
  // QUOTE MANAGEMENT
  // ============================================

  async getQuote(params: GetQuoteParams): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount } = params;

    const swapType = this.getSwapType(sendAsset, receiveAsset);
    if (!swapType) {
      throw new Error(`Unsupported swap pair: ${sendAsset.ticker} → ${receiveAsset.ticker}`);
    }

    this.setStatus(SwapFlowState.FETCHING_QUOTE);

    try {
      const provider = this.getProviderForType(swapType, sendAsset, receiveAsset);

      const quote = await provider.getQuote(params);

      this.currentQuote = quote;
      this.setStatus(SwapFlowState.QUOTE_READY);
      this.emit('quoteUpdated', quote);

      logger.log(
        LOG_TAG,
        `Quote ready: ${sendAmount} ${sendAsset.ticker} -> ${quote.receiveAmount} ${receiveAsset.ticker}`,
      );

      return quote;
    } catch (error) {
      this.setStatus(SwapFlowState.FAILED);
      this.emit('error', error);
      throw error;
    }
  }

  getCurrentQuote(): SwapQuote | null {
    return this.currentQuote;
  }

  clearQuote(): void {
    this.currentQuote = null;
    this.setStatus(SwapFlowState.IDLE);
    logger.log(LOG_TAG, 'Quote cleared');
  }

  // ============================================
  // VALIDATION
  // ============================================

  validateSwapOrder(params: ValidateSwapParams): SwapValidationResult {
    const { sendAsset, receiveAsset, sendAmount, availableBalance, quote } = params;
    const errors: SwapValidationError[] = [];

    if (!this.canSwap(sendAsset, receiveAsset)) {
      errors.push({
        code: 'UNSUPPORTED_PAIR',
        message: 'This swap pair is not supported',
      });
    }

    if (sendAmount <= 0) {
      errors.push({
        code: 'INVALID_AMOUNT',
        message: 'Amount must be greater than zero',
        field: 'sendAmount',
      });
    }

    if (sendAmount > availableBalance) {
      errors.push({
        code: 'INSUFFICIENT_BALANCE',
        message: 'Not enough funds',
        field: 'sendAmount',
      });
    }

    if (quote) {
      if (sendAmount < quote.minAmount) {
        errors.push({
          code: 'BELOW_MINIMUM',
          message: `Minimum amount is ${quote.minAmount} satoshis`,
          field: 'sendAmount',
        });
      }
      if (sendAmount > quote.maxAmount) {
        errors.push({
          code: 'ABOVE_MAXIMUM',
          message: `Maximum amount is ${quote.maxAmount} satoshis`,
          field: 'sendAmount',
        });
      }

      if (quote.expiresAt < Date.now()) {
        errors.push({
          code: 'QUOTE_EXPIRED',
          message: 'Quote has expired, please refresh',
        });
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  // ============================================
  // ORDER MANAGEMENT
  // ============================================

  /**
   * Create an order from a quote. Delegates to the provider's `createOrder` when it
   * implements one, otherwise falls back to a local, side-effect-free wrapper.
   */
  async createOrder(quote: SwapQuote): Promise<SwapOrder> {
    const provider = this.getProviderForType(quote.type, quote.sendAsset, quote.receiveAsset);
    const order = (await provider.createOrder?.(quote)) ?? {
      id: this.generateOrderId(),
      quote,
      status: SwapFlowState.PENDING_EXECUTION,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.pendingOrder = order;
    this.setStatus(SwapFlowState.PENDING_EXECUTION);
    this.emit('orderUpdated', order);

    logger.log(LOG_TAG, `Order created: ${order.id}`);

    return order;
  }

  /**
   * Quote and create an L-BTC → Lightning order that pays `execution.invoice`. The execution
   * data rides on `providerData`, where LightningSwapProvider.executeSubmarineSwap reads it and
   * bounds the lockup by the fees the user approved, not the ones this quote fetched.
   */
  async createSubmarineSwap(
    execution: ApprovedLnSubmarineExecution,
    amount: number,
  ): Promise<SwapOrder> {
    const quote = await this.getQuote({
      sendAsset: Asset.fromId(AssetId.LBTC),
      receiveAsset: Asset.fromId(AssetId.LIGHTNING),
      sendAmount: amount,
    });
    quote.providerData = { ...quote.providerData, ...execution };
    return this.createOrder(quote);
  }

  async executeSwap(orderId: string): Promise<SwapOrder> {
    if (!this.pendingOrder || this.pendingOrder.id !== orderId) {
      throw new Error(`Order not found: ${orderId}`);
    }
    // Pegs/atomic swaps broadcast a real transaction here, so re-execution isn't safe.
    if (this.pendingOrder.status !== SwapFlowState.PENDING_EXECUTION) {
      throw new Error(
        `Order ${orderId} already ${this.pendingOrder.status} — refusing to execute again`,
      );
    }

    const order = this.pendingOrder;
    const swapType = order.quote.type;

    logger.log(LOG_TAG, `Executing swap: ${orderId} (${swapType})`);

    try {
      this.updateOrder({ status: SwapFlowState.EXECUTING });

      const provider = this.getProviderForType(
        swapType,
        order.quote.sendAsset,
        order.quote.receiveAsset,
      );
      const result = await provider.executeSwap(order);

      this.pendingOrder = result;
      this.setStatus(result.status);
      this.emit('orderUpdated', result);

      if (result.status === SwapFlowState.SUCCESS) {
        logger.log(LOG_TAG, `Swap successful: ${result.txHash}`);
      } else if (result.status === SwapFlowState.FAILED) {
        logger.error(LOG_TAG, `Swap failed: ${result.errorMessage}`);
      }

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);

      this.updateOrder({
        status: SwapFlowState.FAILED,
        errorMessage,
      });

      logger.error(LOG_TAG, `Swap execution error: ${errorMessage}`);
      throw error;
    }
  }

  getPendingOrder(): SwapOrder | null {
    return this.pendingOrder;
  }

  clearOrder(): void {
    this.pendingOrder = null;
    this.setStatus(SwapFlowState.IDLE);
    this.emit('orderUpdated', null);
    logger.log(LOG_TAG, 'Order cleared');
  }

  /**
   * Drop local tracking of an order the flow abandoned; the remote order itself cannot be
   * cancelled. Never rejects — the caller is tearing down. `serviceType` is passed in so the
   * cleanup can't follow the mutable resolved-provider pointer onto the run that replaced it.
   */
  async discardCrossChainOrder(order: SwapOrder, serviceType: ServiceType): Promise<void> {
    try {
      await this.crossChainProviderFor(serviceType).discardOrder(order);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to discard order ${order.serviceOrderId ?? order.id}`, error);
    }
  }

  // ============================================
  // PEG STATUS
  // ============================================

  /**
   * Get peg status for an order
   *
   * Used to poll for status updates during peg-in/peg-out operations.
   *
   * @param orderId - SideSwap order ID
   * @param isPegIn - true for peg-in (BTC→L-BTC), false for peg-out (L-BTC→BTC)
   */
  async getPegStatus(orderId: string, isPegIn: boolean): Promise<PegStatusResult> {
    return this.sideSwapProvider.getPegStatus(orderId, isPegIn);
  }

  /**
   * Trigger an immediate peg status refresh for an order
   *
   * Use this when viewing order details to ensure fresh data is displayed,
   * especially after app restart when the order may have progressed while
   * the app was closed.
   *
   * @param orderId - SideSwap order ID
   * @param isPegIn - true for peg-in (BTC→L-BTC), false for peg-out (L-BTC→BTC)
   */
  async refreshPegStatusNow(orderId: string, isPegIn: boolean): Promise<void> {
    return this.sideSwapProvider.refreshPegStatusNow(orderId, isPegIn);
  }

  /** Swap Orders screen: settle a stuck Lightning swap now. */
  async retryLightningSettlement(orderId: string): Promise<LnSettlementRetryOutcome> {
    return this.lightningProvider.retrySettlement(orderId);
  }

  async canSignLightningSettlement(orderId: string): Promise<boolean> {
    return this.lightningProvider.canSignSettlement(orderId);
  }

  /**
   * Create a Direct Peg-In order (BTC → L-BTC, user funds externally).
   *
   * Returns a BTC deposit address and order id. Status polling starts
   * automatically so L-BTC is credited once SideSwap detects the incoming
   * BTC transaction.
   */
  async createDirectPegInOrder(): Promise<{
    orderId: string;
    pegAddress: string;
    expiresAt: number;
  }> {
    return this.sideSwapProvider.createDirectPegInOrder();
  }

  /**
   * Get the latest SideSwap server status (min peg-in amount, fees, etc.).
   * Returns null if the WebSocket hasn't reported a status yet.
   */
  getSideSwapServerStatus(): ServerStatusResult | null {
    return this.sideSwapProvider.getServerStatus();
  }

  isPegComplete(status: PegStatusResult): boolean {
    if (!status.transactions || status.transactions.length === 0) {
      return false;
    }
    return status.transactions.every(tx => tx.txState === 'Done');
  }

  /**
   * Get consolidated peg status
   *
   * When there are multiple deposit transactions, returns the most
   * advanced state following priority: Done > Processing > Detected > InsufficientAmount
   */
  getConsolidatedPegStatus(status: PegStatusResult): {
    state: 'InsufficientAmount' | 'Detected' | 'Processing' | 'Done';
    detectedConfs: number;
    totalConfs: number;
    payoutTxid?: string;
  } | null {
    if (!status.transactions || status.transactions.length === 0) {
      return null;
    }

    const stateOrder = ['InsufficientAmount', 'Detected', 'Processing', 'Done'] as const;

    let bestTx: PegStatusTransaction = status.transactions[0];
    for (const tx of status.transactions) {
      const currentIndex = stateOrder.indexOf(tx.txState);
      const bestIndex = stateOrder.indexOf(bestTx.txState);
      if (currentIndex > bestIndex) {
        bestTx = tx;
      }
    }

    return {
      state: bestTx.txState,
      detectedConfs: bestTx.detectedConfs,
      totalConfs: bestTx.totalConfs,
      payoutTxid: bestTx.payoutTxid,
    };
  }

  // ============================================
  // STATE ACCESS
  // ============================================

  getStatus(): SwapFlowState {
    return this.status;
  }

  isSwapInProgress(): boolean {
    return [
      SwapFlowState.FETCHING_QUOTE,
      SwapFlowState.PENDING_EXECUTION,
      SwapFlowState.EXECUTING,
      SwapFlowState.BROADCASTING,
    ].includes(this.status);
  }

  // ============================================
  // CROSS-CHAIN PROVIDER RESOLUTION
  // ============================================

  /**
   * Whether a Lightning direction can be used right now.
   *
   * Asked per direction because send and receive are configured separately:
   * in production one of them is live while the other points at a placeholder.
   */
  async getLightningAvailability(kind: LnSwapKind): Promise<ProviderAvailability> {
    return this.lightningProvider.checkDirectionAvailability(kind);
  }

  async getSideShiftAvailability(): Promise<ProviderAvailability> {
    return this.sideShiftProvider.checkAvailability();
  }

  /** Network fee of a Lightning send's lockup transaction, before the swap exists. */
  async estimateLightningLockupFee(lockupAmount: number): Promise<number> {
    return this.lightningProvider.estimateSubmarineLockupFee(lockupAmount);
  }

  async estimateLightningPayment(
    lockupAmount: number,
    retry?: { invoice: string; swapId: string },
  ): Promise<LnSubmarineLockup> {
    return this.lightningProvider.estimateSubmarinePayment(lockupAmount, retry);
  }

  async getAvailableCrossChainProviders(): Promise<
    {
      serviceType: ServiceType;
      name: string;
      description: string;
    }[]
  > {
    const providers: { serviceType: ServiceType; name: string; description: string }[] = [];

    const sideShift = await this.sideShiftProvider.checkAvailability();

    if (sideShift === 'allowed') {
      providers.push({
        serviceType: ServiceType.SIDESHIFT,
        name: 'SideShift',
        description: 'Variable-rate swap, no account required',
      });
    } else {
      logger.log(LOG_TAG, `SideShift omitted from cross-chain providers: ${sideShift}`);
    }

    providers.push({
      serviceType: ServiceType.CHANGELLY,
      name: 'Changelly',
      description: 'Fixed-rate swap, locked price',
    });

    logger.log(
      LOG_TAG,
      `Available cross-chain providers: ${providers.map(p => p.name).join(', ')}`,
    );
    return providers;
  }

  /**
   * Fetches pair limits and fee for a specific cross-chain provider. Shared in-flight
   * and cached briefly: the receive flow refetches per screen and providers rate-limit per IP.
   */
  async getCrossChainProviderLimits(
    serviceType: ServiceType,
    sendAsset: Asset,
    receiveAsset: Asset,
    mode: CrossChainQuoteMode,
  ): Promise<CrossChainProviderLimits> {
    const provider = this.crossChainProviderFor(serviceType);

    const cacheKey = `${serviceType}:${sendAsset.id}->${receiveAsset.id}:${mode}`;
    const cached = this.limitsCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }

    const inFlight = this.limitsInFlight.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }

    const request = (async (): Promise<CrossChainProviderLimits> => {
      const quote = await provider.getQuote({ sendAsset, receiveAsset, sendAmount: 0, mode });
      // Guarded rather than cast: providerData is Record<string, unknown>.
      const feePercentRaw = quote.providerData?.feePercent;
      return {
        minAmount: quote.minAmount,
        maxAmount: quote.maxAmount,
        feePercent: typeof feePercentRaw === 'number' ? feePercentRaw : 0,
        rate: quote.exchangeRate,
      };
    })();

    // A request that started before an invalidation must not reseed the cleared cache.
    const generation = this.limitsGeneration;

    this.limitsInFlight.set(cacheKey, request);
    try {
      const limits = await request;
      if (generation === this.limitsGeneration) {
        this.limitsCache.set(cacheKey, {
          value: limits,
          expiresAt: Date.now() + SwapService.LIMITS_CACHE_TTL_MS,
        });
      }
      return limits;
    } finally {
      // Only our own entry: after an invalidation the key may already hold a newer request.
      if (this.limitsInFlight.get(cacheKey) === request) {
        this.limitsInFlight.delete(cacheKey);
      }
    }
  }

  /**
   * Resolve cross-chain provider by explicit selection.
   * Caches the result for subsequent getQuote/executeSwap calls.
   *
   * Used by the send flow after user selects a provider.
   */
  async resolveCrossChainProvider(serviceType: ServiceType): Promise<{
    serviceType: ServiceType;
    needsAmountForReceive: boolean;
  }> {
    this.resolvedCrossChainProvider = this.crossChainProviderFor(serviceType);

    logger.log(LOG_TAG, `Cross-chain provider set: ${serviceType}`);

    const isChangelly = this.resolvedCrossChainProvider === this.changellyProvider;
    return {
      serviceType,
      needsAmountForReceive: isChangelly
        ? this.changellyProvider.needsAmountForReceive
        : this.sideShiftProvider.needsAmountForReceive,
    };
  }

  async resolveCrossChainProviderAuto(): Promise<{
    serviceType: ServiceType;
    needsAmountForReceive: boolean;
  }> {
    const sideShift = await this.sideShiftProvider.checkAvailability();

    // Falling through to Changelly here is only honest when SideShift actually refused us.
    // With no connection there is nothing to fall through to, and quietly starting a
    // Changelly flow is what made a doomed request look like Changelly's fault.
    if (sideShift === 'unknown' && !connectivityService.getIsConnected()) {
      throw new NetworkUnavailableError('Cannot resolve a cross-chain provider while offline');
    }

    this.resolvedCrossChainProvider =
      sideShift === 'allowed' ? this.sideShiftProvider : this.changellyProvider;

    const isChangelly = this.resolvedCrossChainProvider === this.changellyProvider;
    logger.log(
      LOG_TAG,
      `Cross-chain provider auto-resolved: ${
        isChangelly ? 'Changelly' : 'SideShift'
      } (SideShift ${sideShift})`,
    );

    return {
      serviceType: isChangelly ? ServiceType.CHANGELLY : ServiceType.SIDESHIFT,
      needsAmountForReceive: isChangelly
        ? this.changellyProvider.needsAmountForReceive
        : this.sideShiftProvider.needsAmountForReceive,
    };
  }

  // ============================================
  // PRIVATE HELPERS
  // ============================================

  private crossChainProviderFor(serviceType: ServiceType): CrossChainSwapProvider {
    switch (serviceType) {
      case ServiceType.SIDESHIFT:
        return this.sideShiftProvider;
      case ServiceType.CHANGELLY:
        return this.changellyProvider;
      default:
        throw new Error(`Unsupported cross-chain provider: ${serviceType}`);
    }
  }

  private getProviderForType(
    swapType: SwapType,
    sendAsset: Asset,
    receiveAsset: Asset,
  ): SwapProviderInterface {
    if (!this.implementedSwapTypes.has(swapType)) {
      throw new Error(`Swap type ${swapType} is not yet implemented`);
    }

    switch (swapType) {
      case SwapType.ATOMIC_SWAP:
      case SwapType.PEG_IN:
      case SwapType.PEG_OUT:
        return this.sideSwapProvider;
      case SwapType.LIGHTNING_SWAP:
        return this.lightningProvider;
      case SwapType.CROSS_CHAIN_SWAP:
        if (isBtcLusdtShiftPair(sendAsset, receiveAsset)) {
          return this.sideShiftProvider;
        }
        if (!this.resolvedCrossChainProvider) {
          throw new Error('Call resolveCrossChainProvider() before cross-chain operations');
        }
        return this.resolvedCrossChainProvider;
      default:
        throw new Error(`Unknown swap type: ${swapType}`);
    }
  }

  private setStatus(status: SwapFlowState): void {
    if (this.status !== status) {
      this.status = status;
      this.emit('statusChanged', status);
    }
  }

  /**
   * Patch partial data into the pending order and emit `orderUpdated`. Public: also used
   * externally to set fields between createOrder and executeSwap (e.g. settleAddress in
   * useCrossChainSend/useCrossChainReceive).
   *
   * No field-level restriction here. If that's ever misused to fight the state transitions
   * this class manages internally (executeSwap's EXECUTING/FAILED updates),
   * consider introducing a narrower public method that whitelists fields.
   */
  updateOrder(updates: Partial<SwapOrder>): void {
    if (this.pendingOrder) {
      this.pendingOrder = {
        ...this.pendingOrder,
        ...updates,
        updatedAt: Date.now(),
      };
      this.emit('orderUpdated', this.pendingOrder);
    }
  }

  private generateOrderId(): string {
    return `swap_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }
}

// Export singleton instance
export const swapService = new SwapService();
export default swapService;
