import { EventEmitter } from 'events';
import { logger } from '../../../utils/logger';
import { NetworkUnavailableError } from '../../errors/NetworkUnavailableError';
import { ReconnectSupervisor } from '../transport/ReconnectSupervisor';
import { SIDESWAP_CONFIG, WEBSOCKET_CONFIG, getSideSwapEndpoints } from './SideSwapConfig';
import type {
  SideSwapRequest,
  SideSwapResponse,
  SideSwapNotification,
  LoginClientParams,
  ServerStatusResult,
  AssetsResult,
  SubscribePriceStreamParams,
  PriceStreamResult,
  UnsubscribePriceStreamParams,
  StartSwapWebParams,
  SwapStartWebResult,
  SwapDoneResult,
  PegParams,
  PegStartResult,
  PegStatusParams,
  PegStatusResult,
  SubscribedValueParams,
} from './SideSwapTypes';
import { PEG_FEE_VALUE_KEYS } from './SideSwapTypes';
import type { MarketNotificationParams, MarketQuoteNotification } from './market/MarketTypes';

const LOG_TAG = 'SideSwapWS';

const PEG_IN_WALLET_BALANCE_KEY = 'PegInWalletBalance';
const PEG_OUT_WALLET_BALANCE_KEY = 'PegOutWalletBalance';

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};

/**
 * SideSwap JSON-RPC-over-WebSocket client.
 *
 * - Reconnects on the shared ReconnectSupervisor policy; a spent budget is reported as
 *   `socketError` (never `error`, which throws out of an emitter nobody listens to).
 * - Screens share the singleton through acquire()/release(): only the last release disconnects.
 *   A screen calling disconnect() directly would kill a connection another screen still uses,
 *   and an intentional disconnect never reconnects or reports an error.
 * - Peg-in/peg-out wallet balances arrive via a separate `subscribed_value` stream and are overlaid
 *   onto every server_status emission so they survive a fresh status push.
 */
export class SideSwapWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private requestId = 0;
  private pendingRequests = new Map<number, PendingRequest>();
  /** RPC ids sent without a waiter (e.g. subscribe_value); acks must not warn. */
  private fireAndForgetIds = new Set<number>();
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private priceSubscriptionId: number | null = null;
  // Live peg-wallet liquidity feed (subscribe_value). Balances are tracked separately from the
  // base server_status so they survive a wholesale server_status push (see emitMergedServerStatus).
  private lastServerStatus: ServerStatusResult | null = null;
  private pegInWalletBalance: number | null = null;
  private pegOutWalletBalance: number | null = null;
  // Pushed peg fees, held separately for the same reason as the balances above.
  private pegFees: Partial<
    Pick<
      ServerStatusResult,
      'peg_in_fixed_fee' | 'peg_in_fee_rate' | 'peg_out_fee_rate' | 'peg_out_fixed_fee_vsize'
    >
  > = {};
  private isConnecting = false;
  private shouldReconnect = true;
  private _isConnected = false;
  private isIntentionalDisconnect = false;
  private holders = 0;
  private readonly reconnect = new ReconnectSupervisor({
    logTag: LOG_TAG,
    schedule: WEBSOCKET_CONFIG,
    isLive: () => this._isConnected || this.isConnecting,
    wantsConnection: () => this.shouldReconnect,
    connect: () => this.connect(),
    onBudgetSpent: () => this.emit('socketError', new Error('Failed to reconnect to SideSwap')),
  });

  constructor(private isTestnet: boolean = false) {
    super();
  }

  get isConnected(): boolean {
    return this._isConnected;
  }

  // ============================================
  // CONNECTION MANAGEMENT
  // ============================================

  async connect(): Promise<void> {
    if (this._isConnected || this.isConnecting) {
      return;
    }

    this.isConnecting = true;
    this.shouldReconnect = true;
    this.isIntentionalDisconnect = false;

    const { wsUrl } = getSideSwapEndpoints(this.isTestnet);

    return new Promise((resolve, reject) => {
      try {
        logger.log(LOG_TAG, `Connecting to ${wsUrl}`);
        const socket = new WebSocket(wsUrl);
        this.ws = socket;

        socket.onopen = async () => {
          logger.log(LOG_TAG, 'Connection opened');
          this._isConnected = true;
          this.isConnecting = false;

          try {
            await this.login();
            // Only a login proves the server usable: a server that opens and then rejects the
            // login must spend the budget like any other failure.
            this.reconnect.reset();
            // Subscribe to the live peg-wallet liquidity feed on every (re)connect. This is the
            // singleton's real lifecycle hook — onopen re-fires when the supervisor rebuilds the
            // socket — so balances repopulate automatically after a reconnect.
            this.subscribeToWalletBalances();
            this.startPingInterval();
            this.emit('connected');
            resolve();
          } catch (error) {
            // Open but not logged in is unusable, and with no close nothing would ever retry it.
            socket.close();
            reject(error);
          }
        };

        socket.onmessage = event => {
          this.handleMessage({ data: event.data });
        };

        socket.onerror = (event: Event) => {
          // Don't log/emit errors for intentional disconnects
          if (this.isIntentionalDisconnect) {
            return;
          }
          logger.error(LOG_TAG, 'WebSocket error', event);
          const error = new NetworkUnavailableError('WebSocket connection error');
          this.emit('socketError', error);
          if (this.isConnecting) {
            reject(error);
          }
        };

        socket.onclose = () => {
          logger.log(LOG_TAG, 'Connection closed');
          const closedBeforeOpen = this.isConnecting;
          this._isConnected = false;
          this.isConnecting = false;
          this.stopPingInterval();
          this.rejectAllPendingRequests();
          this.emit('disconnected');

          if (closedBeforeOpen) {
            reject(new NetworkUnavailableError('WebSocket closed before it opened'));
          }
          if (this.shouldReconnect) {
            this.reconnect.scheduleReconnect();
          }
        };
      } catch (error) {
        this.isConnecting = false;
        reject(error);
      }
    });
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.isIntentionalDisconnect = true;
    this.stopPingInterval();
    this.reconnect.reset();

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this._isConnected = false;
    this.priceSubscriptionId = null;
    this.lastServerStatus = null;
    this.pegInWalletBalance = null;
    this.pegOutWalletBalance = null;
    this.pegFees = {};
  }

  /** Connecting stays the caller's job. */
  acquire(): void {
    this.holders++;
  }

  release(): void {
    if (this.holders === 0) {
      logger.warn(LOG_TAG, 'release() without a matching acquire()');
      return;
    }
    this.holders--;
    if (this.holders === 0) {
      this.disconnect();
    }
  }

  /** Disconnect and drop the connectivity listeners; for an instance that is no longer needed. */
  destroy(): void {
    this.disconnect();
    this.reconnect.dispose();
  }

  private startPingInterval(): void {
    // Note: WebSocket connections have native TCP keepalive.
    // We only need this for connection health check in React Native
    // if the underlying WebSocket doesn't handle it properly.
    this.stopPingInterval();
    this.pingInterval = setInterval(() => {
      if (this._isConnected) {
        this.getServerStatus().catch(() => {
          // Ping failed, connection might be dead - will trigger reconnect
          logger.warn(LOG_TAG, 'Health check failed, connection may be dead');
        });
      }
    }, WEBSOCKET_CONFIG.healthCheckIntervalMs);
  }

  private stopPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private rejectAllPendingRequests(): void {
    const error = new NetworkUnavailableError('WebSocket disconnected');
    this.pendingRequests.forEach(({ reject, timeout }) => {
      clearTimeout(timeout);
      reject(error);
    });
    this.pendingRequests.clear();
    this.fireAndForgetIds.clear();
  }

  // ============================================
  // AUTHENTICATION
  // ============================================

  private async login(): Promise<void> {
    const params: LoginClientParams = {
      api_key: SIDESWAP_CONFIG.apiKey,
      version: SIDESWAP_CONFIG.version,
      user_agent: SIDESWAP_CONFIG.userAgent,
    };

    await this.send<void>('login_client', params);
    logger.log(LOG_TAG, 'Logged in successfully');
  }

  // ============================================
  // SERVER STATUS & ASSETS
  // ============================================

  async getServerStatus(): Promise<ServerStatusResult> {
    const result = await this.send<ServerStatusResult>('server_status', null);
    this.emitMergedServerStatus(result);
    return this.lastServerStatus as ServerStatusResult;
  }

  async getAssets(): Promise<AssetsResult> {
    return this.send<AssetsResult>('assets', { embedded_icons: false });
  }

  /** Last emitted server_status (with live peg balances overlaid), or null before first fetch. */
  getLastServerStatus(): ServerStatusResult | null {
    return this.lastServerStatus;
  }

  /**
   * Overlay the separately-pushed values (peg balances and fees) onto a fresh full server_status
   * base and emit it, so a wholesale server_status push does not clobber them.
   */
  private emitMergedServerStatus(base: ServerStatusResult): void {
    this.lastServerStatus = {
      ...base,
      ...this.pegFees,
      PegInWalletBalance: this.pegInWalletBalance ?? base.PegInWalletBalance,
      PegOutWalletBalance: this.pegOutWalletBalance ?? base.PegOutWalletBalance,
    };
    this.emit('serverStatus', this.lastServerStatus);
  }

  /**
   * Subscribe to the live peg-in/peg-out wallet balance feed. Fire-and-forget:
   * SideSwap pushes balances back as `subscribed_value` notifications.
   */
  subscribeToWalletBalances(): void {
    this.sendFireAndForget('subscribe_value', { value: PEG_IN_WALLET_BALANCE_KEY });
    this.sendFireAndForget('subscribe_value', { value: PEG_OUT_WALLET_BALANCE_KEY });
    for (const key of PEG_FEE_VALUE_KEYS) {
      this.sendFireAndForget('subscribe_value', { value: key });
    }
  }

  unsubscribeFromWalletBalances(): void {
    this.sendFireAndForget('unsubscribe_value', { value: PEG_IN_WALLET_BALANCE_KEY });
    this.sendFireAndForget('unsubscribe_value', { value: PEG_OUT_WALLET_BALANCE_KEY });
    for (const key of PEG_FEE_VALUE_KEYS) {
      this.sendFireAndForget('unsubscribe_value', { value: key });
    }
  }

  private sendFireAndForget(method: string, params: unknown): void {
    if (!this._isConnected || !this.ws) {
      logger.warn(LOG_TAG, `Cannot send ${method}: not connected`);
      return;
    }
    const id = ++this.requestId;
    this.fireAndForgetIds.add(id);
    this.ws.send(JSON.stringify({ id, method, params }));
  }

  // ============================================
  // MARKET API (documented Swaps / market envelope)
  // ============================================

  /**
   * Call a market action: `{ method: "market", params: { [action]: params } }`.
   * Unwraps `result[action]` from the response.
   */
  async callMarket<T>(action: string, params: object = {}): Promise<T> {
    const result = await this.send<Record<string, T>>('market', { [action]: params });
    if (result == null || !(action in result)) {
      throw new Error(`Market response missing "${action}"`);
    }
    return result[action];
  }

  // ============================================
  // PRICE STREAM
  // ============================================

  async subscribePriceStream(params: {
    asset: string;
    sendBitcoins: boolean;
    sendAmount?: number;
    recvAmount?: number;
  }): Promise<PriceStreamResult> {
    if (this.priceSubscriptionId !== null) {
      await this.unsubscribePriceStream();
    }

    const requestParams: SubscribePriceStreamParams = {
      asset: params.asset,
      send_bitcoins: params.sendBitcoins,
      send_amount: params.sendAmount,
      recv_amount: params.recvAmount,
    };

    const result = await this.send<PriceStreamResult>('subscribe_price_stream', requestParams);
    this.priceSubscriptionId = result.subscribe_id;

    logger.log(LOG_TAG, `Subscribed to price stream: ${result.subscribe_id}`);
    return result;
  }

  async unsubscribePriceStream(): Promise<void> {
    if (this.priceSubscriptionId === null) {
      return;
    }

    const params: UnsubscribePriceStreamParams = {
      subscribe_id: this.priceSubscriptionId,
    };

    try {
      await this.send<void>('unsubscribe_price_stream', params);
      logger.log(LOG_TAG, `Unsubscribed from price stream: ${this.priceSubscriptionId}`);
    } catch (error) {
      logger.warn(LOG_TAG, 'Error unsubscribing from price stream', error);
    } finally {
      this.priceSubscriptionId = null;
    }
  }

  // ============================================
  // ATOMIC SWAP
  // ============================================

  async startSwapWeb(params: {
    asset: string;
    price: number;
    sendBitcoins: boolean;
    sendAmount: number;
    recvAmount: number;
  }): Promise<SwapStartWebResult> {
    const requestParams: StartSwapWebParams = {
      asset: params.asset,
      price: params.price,
      send_bitcoins: params.sendBitcoins,
      send_amount: params.sendAmount,
      recv_amount: params.recvAmount,
    };

    return this.send<SwapStartWebResult>('start_swap_web', requestParams);
  }

  // ============================================
  // PEG OPERATIONS
  // ============================================

  async startPeg(params: { pegIn: boolean; recvAddr: string }): Promise<PegStartResult> {
    const requestParams: PegParams = {
      peg_in: params.pegIn,
      recv_addr: params.recvAddr,
    };

    return this.send<PegStartResult>('peg', requestParams);
  }

  async getPegStatus(orderId: string, pegIn: boolean): Promise<PegStatusResult> {
    const params: PegStatusParams = {
      order_id: orderId,
      peg_in: pegIn,
    };

    return this.send<PegStatusResult>('peg_status', params);
  }

  // ============================================
  // MESSAGE HANDLING
  // ============================================

  private send<T>(method: string, params: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this._isConnected || !this.ws) {
        reject(new NetworkUnavailableError('WebSocket not connected'));
        return;
      }

      const id = ++this.requestId;
      const request: SideSwapRequest = {
        id,
        method,
        params,
      };

      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Request timeout: ${method}`));
      }, WEBSOCKET_CONFIG.requestTimeoutMs);

      this.pendingRequests.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timeout,
      });

      const message = JSON.stringify(request);
      this.ws.send(message);
    });
  }

  private handleMessage(event: { data: unknown }): void {
    try {
      const data = JSON.parse(String(event.data));

      if ('id' in data && data.id !== undefined) {
        this.handleResponse(data as SideSwapResponse);
      } else if ('method' in data) {
        this.handleNotification(data as SideSwapNotification);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to parse message', error);
    }
  }

  private handleResponse(response: SideSwapResponse): void {
    const pending = this.pendingRequests.get(response.id);
    if (!pending) {
      // Expected for subscribe_value / unsubscribe_value (fire-and-forget).
      if (this.fireAndForgetIds.delete(response.id)) {
        if (response.error) {
          logger.warn(
            LOG_TAG,
            `Fire-and-forget error response: ${response.method}`,
            response.error,
          );
        }
        return;
      }
      logger.warn(LOG_TAG, `No pending request for id: ${response.id}`);
      return;
    }

    clearTimeout(pending.timeout);
    this.pendingRequests.delete(response.id);

    if (response.error) {
      logger.error(LOG_TAG, `Error response: ${response.method}`, response.error);
      pending.reject(new Error(response.error.message));
    } else {
      pending.resolve(response.result);
    }
  }

  private handleNotification(notification: SideSwapNotification): void {
    switch (notification.method) {
      case 'update_price_stream':
        this.emit('priceUpdate', notification.params as PriceStreamResult);
        break;

      case 'swap_done':
        this.emit('swapDone', notification.params as SwapDoneResult);
        break;

      case 'server_status':
        this.emitMergedServerStatus(notification.params as ServerStatusResult);
        break;

      case 'subscribed_value': {
        const value = (notification.params as SubscribedValueParams)?.value;

        // Each push carries exactly one of these values.
        const fees: Array<[keyof typeof this.pegFees, number | null | undefined]> = [
          ['peg_in_fixed_fee', value?.PegInFixedFee?.fixed_fee],
          ['peg_in_fee_rate', value?.PegInFeeRate?.fee_rate],
          ['peg_out_fee_rate', value?.PegOutFeeRate?.fee_rate],
          ['peg_out_fixed_fee_vsize', value?.PegOutFixedFeeVsize?.vsize],
        ];
        let gotFee = false;
        for (const [field, received] of fees) {
          if (received != null) {
            this.pegFees[field] = received;
            gotFee = true;
          }
        }

        const pegIn = value?.PegInWalletBalance?.available;
        const pegOut = value?.PegOutWalletBalance?.available;
        if (!gotFee && pegIn == null && pegOut == null) {
          break;
        }
        // Store regardless of whether a base status exists yet; it is overlaid on the next base emit.
        if (pegIn != null) {
          this.pegInWalletBalance = pegIn;
        }
        if (pegOut != null) {
          this.pegOutWalletBalance = pegOut;
        }
        // Only re-emit once we have a full base status — never emit a base-less partial.
        if (this.lastServerStatus) {
          this.emitMergedServerStatus(this.lastServerStatus);
        }
        break;
      }

      case 'market': {
        const params = notification.params as MarketNotificationParams;
        if (params?.quote) {
          this.emit('marketQuote', params.quote as MarketQuoteNotification);
        }
        // market_added / market_removed ignored for now (token markets only per docs).
        break;
      }

      default:
        logger.log(LOG_TAG, `Unhandled notification: ${notification.method}`);
    }
  }
}

let sideSwapWs: SideSwapWebSocket | null = null;

export function getSideSwapWebSocket(isTestnet: boolean = false): SideSwapWebSocket {
  if (!sideSwapWs) {
    sideSwapWs = new SideSwapWebSocket(isTestnet);
  }
  return sideSwapWs;
}

export function resetSideSwapWebSocket(): void {
  if (sideSwapWs) {
    sideSwapWs.destroy();
    sideSwapWs = null;
  }
}
