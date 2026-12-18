/**
 * Reconnect policy for a long-lived socket.
 *
 * The part of a reconnecting socket that is genuinely protocol-agnostic: the
 * backoff schedule, the attempt budget, the offline latch and the two
 * connectivity listeners. The socket itself, the handshake, the keepalive and
 * every frame stay with the owner, because those differ per protocol.
 */

import { logger } from '../../../utils/logger';
import { connectivityService } from '../../connectivity/ConnectivityService';
import { exponentialDelayMs } from './backoff';

/** Backoff shape, satisfied by both socket config blocks as they stand. */
export interface ReconnectSchedule {
  readonly maxReconnectAttempts: number;
  readonly reconnectDelayMs: number;
  readonly reconnectDelayMaxMs: number;
}

export interface ReconnectSupervisorOptions {
  logTag: string;
  schedule: ReconnectSchedule;
  /** True while a connection is up or being established. */
  isLive: () => boolean;
  /** False once the owner has asked to stay disconnected. */
  wantsConnection: () => boolean;
  connect: () => Promise<void>;
  /** The budget ran out while online. Fires once per budget; attempts go on at the longest delay. */
  onBudgetSpent?: () => void;
}

/** Settle time after connectivity returns, before the first attempt. */
const CONNECTIVITY_SETTLE_MS = 500;

export class ReconnectSupervisor {
  private attempts = 0;
  private budgetSpentReported = false;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private waitingForConnectivity = false;

  private readonly onConnectivityChanged = (isConnected: boolean): void => {
    if (isConnected) {
      this.reconnectAfterConnectivity();
    }
  };

  private readonly onNetworkStateChanged = (state: { hasNetworkInterface: boolean }): void => {
    if (state.hasNetworkInterface) {
      this.reconnectAfterConnectivity();
    }
  };

  constructor(private readonly options: ReconnectSupervisorOptions) {
    connectivityService.on('connectivityChanged', this.onConnectivityChanged);
    connectivityService.on('networkStateChanged', this.onNetworkStateChanged);
  }

  /** Exposed for tests: whether a connectivity event would retry right now. */
  get isWaitingForConnectivity(): boolean {
    return this.waitingForConnectivity;
  }

  /**
   * Call from the owner's close handler. Arms the next attempt, or parks until
   * connectivity returns. A spent budget keeps knocking at the longest delay,
   * and parks as well: a change in connectivity is the likeliest thing to
   * change the answer, and it starts the budget over.
   */
  scheduleReconnect(): void {
    const { logTag, schedule } = this.options;

    if (!connectivityService.getIsConnected()) {
      logger.log(logTag, 'No connectivity, waiting for network to reconnect...');
      this.waitingForConnectivity = true;
      return;
    }

    const spent = this.attempts >= schedule.maxReconnectAttempts;
    if (spent && !this.budgetSpentReported) {
      this.budgetSpentReported = true;
      logger.error(logTag, 'Max reconnection attempts reached, retrying at the longest delay');
      this.options.onBudgetSpent?.();
    }
    this.waitingForConnectivity = spent;

    const delay = spent
      ? schedule.reconnectDelayMaxMs
      : exponentialDelayMs(schedule.reconnectDelayMs, schedule.reconnectDelayMaxMs, this.attempts);
    logger.log(
      logTag,
      `Reconnecting in ${delay}ms (${spent ? 'budget spent' : `attempt ${this.attempts + 1}`})`,
    );

    this.clearTimers();
    this.backoffTimer = setTimeout(() => {
      this.backoffTimer = null;
      if (!spent) this.attempts++;
      this.attemptConnect();
    }, delay);
  }

  /**
   * Back to idle: nothing armed, the latch and the budget cleared. Call when
   * the owner connects, and when it stops wanting a connection.
   */
  reset(): void {
    this.attempts = 0;
    this.budgetSpentReported = false;
    this.waitingForConnectivity = false;
    this.clearTimers();
  }

  /** Call from the owner's destroy: reset, and drop the connectivity listeners. */
  dispose(): void {
    this.reset();
    connectivityService.off('connectivityChanged', this.onConnectivityChanged);
    connectivityService.off('networkStateChanged', this.onNetworkStateChanged);
  }

  private reconnectAfterConnectivity(): void {
    if (!this.waitingForConnectivity || this.options.isLive()) {
      return;
    }

    logger.log(this.options.logTag, 'Connectivity restored, attempting to reconnect...');
    this.reset();
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      this.attemptConnect();
    }, CONNECTIVITY_SETTLE_MS);
  }

  private attemptConnect(): void {
    if (this.options.isLive() || !this.options.wantsConnection()) {
      return;
    }
    this.options.connect().catch(error => {
      logger.error(this.options.logTag, 'Reconnection failed', error);
    });
  }

  private clearTimers(): void {
    if (this.backoffTimer) {
      clearTimeout(this.backoffTimer);
      this.backoffTimer = null;
    }
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
  }
}
