/**
 * Lightning swap socket client
 *
 * Manages the WebSocket connection to the swap provider for real-time swap status updates.
 * The provider uses a simpler protocol than SideSwap - just subscribe/update messages.
 *
 * Reference: https://docs.boltz.exchange/v/api/websocket
 */

import { EventEmitter } from 'events';
import { logger } from '../../../utils/logger';
import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { ReconnectSupervisor } from '../transport/ReconnectSupervisor';
import { LN_SWAP_SOCKET_CONFIG } from './LnSwapConfig';
import { getLnSwapWsUrl } from './lnSwapHosts';
import { LnSwapKind } from './LnSwapTypes';
import type { LnSwapWsSubscribe, LnSwapWsMessage, LnSwapStatusResponse } from './LnSwapTypes';

const LOG_TAG = 'LnSwapSocket';

export class LnSwapSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private subscribedSwaps: Set<string> = new Set();
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private isConnecting = false;
  /** False until connect() is first asked for, so a config announcement alone opens nothing. */
  private shouldReconnect = false;
  private _isConnected = false;
  /**
   * Bumped per attempt and on teardown. Callbacks close over the value they
   * were created with, so a socket that has been replaced can no longer write
   * to the state of the one that replaced it.
   */
  private generation = 0;
  /** Settles the connect() in flight, if any; closing the socket owes its caller an answer. */
  private settlePending: ((error: Error) => void) | null = null;
  private readonly reconnect: ReconnectSupervisor;
  /** Host of the open or opening connection, so a moved host is told apart from a re-announced one. */
  private connectedUrl: string | null = null;
  private readonly unsubscribeHosts: () => void;

  constructor() {
    super();
    this.reconnect = new ReconnectSupervisor({
      logTag: LOG_TAG,
      schedule: LN_SWAP_SOCKET_CONFIG,
      isLive: () => this._isConnected || this.isConnecting,
      wantsConnection: () => this.shouldReconnect,
      connect: () => this.connect(),
    });
    // The host comes from the setup config, which can arrive after connect()
    // was asked for and can move when the environment switches. Neither is a
    // close, so the supervisor never sees them.
    this.unsubscribeHosts = featureFlagsService.subscribeRemoteSetup(() =>
      this.followConfiguredHost(),
    );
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

    // Recorded before the host check: a connect() that finds no host yet is
    // still a request for one, honoured once the config names it.
    this.shouldReconnect = true;

    // One socket, on the submarine host. A swap held on another host is
    // followed by polling instead.
    const wsUrl = getLnSwapWsUrl(LnSwapKind.SUBMARINE);
    if (wsUrl === undefined) {
      logger.warn(LOG_TAG, 'No Lightning swap host configured - not connecting');
      return;
    }

    this.isConnecting = true;

    const generation = ++this.generation;
    const isStale = (): boolean => generation !== this.generation;

    return new Promise((resolve, reject) => {
      // Every exit from a connection attempt settles this promise exactly once:
      // open, error, a close before open, or closeSocket() superseding it.
      let settled = false;
      const settle = (error?: Error): void => {
        if (settled) return;
        settled = true;
        if (this.settlePending === settle) this.settlePending = null;
        if (error) reject(error);
        else resolve();
      };
      this.settlePending = settle;

      try {
        logger.log(LOG_TAG, `Connecting to ${wsUrl}`);
        const ws = new WebSocket(wsUrl);
        this.ws = ws;
        this.connectedUrl = wsUrl;

        ws.onopen = () => {
          if (isStale()) {
            // Android drops a close() issued mid-handshake; now that the
            // socket exists it can be closed for real.
            ws.close();
            return;
          }
          logger.log(LOG_TAG, 'Connection opened');
          this._isConnected = true;
          this.isConnecting = false;
          this.reconnect.reset();
          this.startPingInterval();
          this.emit('connected');

          this.resubscribeAll();

          settle();
        };

        ws.onmessage = event => {
          if (isStale()) return;
          this.handleMessage(event.data);
        };

        ws.onerror = (event: Event) => {
          // Never emit('error'): no listener is registered anywhere, and the
          // events polyfill rethrows an unhandled 'error' out of this callback.
          // Connect failures reach the caller through the rejection instead.
          if (isStale()) return;
          logger.error(LOG_TAG, 'WebSocket error', event);
          settle(new Error('WebSocket connection error'));
        };

        ws.onclose = () => {
          // Settle first: a stale socket still owes its caller an answer.
          settle(new Error('WebSocket closed before it opened'));
          if (isStale()) return;

          logger.log(LOG_TAG, 'Connection closed');
          this._isConnected = false;
          this.isConnecting = false;
          this.connectedUrl = null;
          this.stopPingInterval();
          this.emit('disconnected');

          if (this.shouldReconnect) {
            this.reconnect.scheduleReconnect();
          }
        };
      } catch (error) {
        this.isConnecting = false;
        settle(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /**
   * The config named its hosts (again). Connect if a connection was asked for
   * and none exists, move if the host changed, and otherwise leave the socket
   * alone: a config that stopped naming a host says nothing about the one
   * already open, so that one stays until a different host replaces it.
   */
  private followConfiguredHost(): void {
    if (!this.shouldReconnect) return;

    const wsUrl = getLnSwapWsUrl(LnSwapKind.SUBMARINE);
    if (wsUrl === undefined) return;

    if (this._isConnected || this.isConnecting) {
      if (this.connectedUrl === wsUrl) return;
      logger.log(LOG_TAG, `Configured host moved to ${wsUrl}, reconnecting`);
      this.closeSocket();
    }

    this.connect().catch(error => {
      logger.error(LOG_TAG, 'Connecting to the configured host failed', error);
    });
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.closeSocket();
    this.subscribedSwaps.clear();
  }

  /** Drops the connection or attempt; the subscriptions and the wish to be connected survive. */
  private closeSocket(): void {
    this.stopPingInterval();
    this.reconnect.reset();
    this.settlePending?.(new Error('Connection attempt superseded'));

    // Any callback still held by the socket being closed is now stale.
    this.generation++;

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this._isConnected = false;
    this.isConnecting = false;
    this.connectedUrl = null;
  }

  destroy(): void {
    this.disconnect();
    this.reconnect.dispose();
    this.unsubscribeHosts();
  }

  private startPingInterval(): void {
    this.stopPingInterval();
    this.pingInterval = setInterval(() => {
      if (this._isConnected && this.ws) {
        // the provider's socket supports ping/pong
        try {
          this.ws.send(JSON.stringify({ op: 'ping' }));
        } catch (_error) {
          logger.warn(LOG_TAG, 'Ping failed, connection may be dead');
        }
      }
    }, LN_SWAP_SOCKET_CONFIG.pingIntervalMs);
  }

  private stopPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  // ============================================
  // SUBSCRIPTION MANAGEMENT
  // ============================================

  subscribe(swapId: string): void {
    this.subscribedSwaps.add(swapId);

    if (this._isConnected && this.ws) {
      this.sendSubscription([swapId]);
    }
  }

  subscribeMultiple(swapIds: string[]): void {
    swapIds.forEach(id => this.subscribedSwaps.add(id));

    if (this._isConnected && this.ws) {
      this.sendSubscription(swapIds);
    }
  }

  /**
   * Unsubscribe from a swap (just removes from local tracking)
   * the provider has no unsubscribe endpoint - subscriptions are connection-scoped
   */
  unsubscribe(swapId: string): void {
    this.subscribedSwaps.delete(swapId);
  }

  private resubscribeAll(): void {
    if (this.subscribedSwaps.size > 0) {
      const swapIds = Array.from(this.subscribedSwaps);
      logger.log(LOG_TAG, `Re-subscribing to ${swapIds.length} swaps`);
      this.sendSubscription(swapIds);
    }
  }

  private sendSubscription(swapIds: string[]): void {
    if (!this._isConnected || !this.ws || swapIds.length === 0) {
      return;
    }

    const message: LnSwapWsSubscribe = {
      op: 'subscribe',
      channel: 'swap.update',
      args: swapIds,
    };

    logger.log(LOG_TAG, 'Subscribing to swaps', swapIds);
    this.ws.send(JSON.stringify(message));
  }

  // ============================================
  // MESSAGE HANDLING
  // ============================================

  private handleMessage(data: unknown): void {
    try {
      const message = JSON.parse(String(data)) as LnSwapWsMessage;

      if (!('event' in message)) {
        // Anything the provider sends that is not an event frame - an error
        // envelope, say. Dropping these without a word is how a provider
        // telling us what is wrong becomes silence on the device.
        logger.warn(LOG_TAG, 'Frame with no event field', message);
        return;
      }

      if (message.event === 'update' && 'args' in message) {
        this.handleStatusUpdate(message.args);
      } else if (message.event === 'subscribe' || message.event === 'subscribed') {
        // The provider acks with `subscribe`; `subscribed` is Boltz's older shape.
        logger.log(LOG_TAG, 'Subscription confirmed');
      } else if (message.event === 'pong') {
        // Ping/pong response - connection is alive
      } else if (message.event === 'error') {
        logger.error(LOG_TAG, 'Provider reported an error on the socket', message);
      } else {
        logger.log(LOG_TAG, `Unhandled event: ${message.event}`);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to parse message', error);
    }
  }

  private handleStatusUpdate(args: LnSwapStatusResponse[]): void {
    // Boltz update message contains args array with status responses
    // The response includes an 'id' field for the swap ID
    for (const update of args as Array<LnSwapStatusResponse & { id?: string }>) {
      if (update.id) {
        this.emit('statusUpdate', update.id, update as LnSwapStatusResponse);
      }
    }
  }
}

let socket: LnSwapSocket | null = null;

export function getLnSwapSocket(): LnSwapSocket {
  if (!socket) {
    socket = new LnSwapSocket();
  }
  return socket;
}

export function resetLnSwapSocket(): void {
  if (socket) {
    socket.destroy();
    socket = null;
  }
}
