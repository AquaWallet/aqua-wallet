import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { EventEmitter } from 'events';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ConnectivityService';

/**
 * Singleton wrapping NetInfo. Emits two distinct events:
 *
 * - `networkStateChanged` fires on every raw NetInfo update (used by callers like the
 *   Boltz/SideSwap websockets that want to retry before internet reachability is confirmed).
 * - `connectivityChanged` only fires when the computed connected/disconnected verdict actually
 *   flips.
 * - When `isInternetReachable` is unresolved (null), a live network interface counts as
 *   connected.
 */
export class ConnectivityService extends EventEmitter {
  private isConnected: boolean = false;
  private hasNetworkState: boolean = false;
  private disconnectedSince: number | null = null;
  private unsubscribe: (() => void) | null = null;

  /**
   */
  start(): void {
    if (this.unsubscribe) {
      logger.warn(LOG_TAG, 'Already monitoring connectivity');
      return;
    }

    logger.log(LOG_TAG, 'Starting connectivity monitoring...');

    this.unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      this.handleNetworkStateChange(state);
    });

    NetInfo.fetch().then((state: NetInfoState) => {
      this.handleNetworkStateChange(state);
    });
  }

  /**
   * Stop monitoring connectivity
   */
  stop(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
      logger.log(LOG_TAG, 'Stopped connectivity monitoring');
    }
  }

  /**
   */
  private handleNetworkStateChange(state: NetInfoState): void {
    this.hasNetworkState = true;
    const wasConnected = this.isConnected;
    const isNowConnected = this.isNetworkConnected(state);

    logger.log(LOG_TAG, 'Network state changed:', {
      type: state.type,
      isConnected: state.isConnected,
      isInternetReachable: state.isInternetReachable,
      wasConnected,
      isNowConnected,
    });

    // Emit raw network state change for services that need to react to any change
    // This is useful when a service is waiting for connectivity and wants to try
    // reconnecting even before isInternetReachable is confirmed
    const hasNetworkInterface = state.isConnected === true;
    this.emit('networkStateChanged', {
      hasNetworkInterface,
      isInternetReachable: state.isInternetReachable,
      type: state.type,
    });

    if (wasConnected !== isNowConnected) {
      this.isConnected = isNowConnected;
      logger.log(
        'ConnectivityService',
        `Connectivity changed: ${wasConnected ? 'connected' : 'disconnected'} -> ${
          isNowConnected ? 'connected' : 'disconnected'
        }`,
      );

      // Emit connectivity change event
      this.emit('connectivityChanged', isNowConnected);
    }

    this.setDisconnected(!isNowConnected);
  }

  private setDisconnected(isDisconnected: boolean): void {
    if (isDisconnected === (this.disconnectedSince !== null)) {
      return;
    }
    this.disconnectedSince = isDisconnected ? Date.now() : null;
    this.emit('disconnectedSinceChanged', this.disconnectedSince);
  }

  /**
   */
  private isNetworkConnected(state: NetInfoState): boolean {
    // NetInfo.isConnected is true if there's an active network interface
    // isInternetReachable checks if we can actually reach the internet

    // If we don't know internet reachability yet (null), assume connected if interface is up
    if (state.isInternetReachable === null) {
      return state.isConnected === true;
    }

    return state.isInternetReachable === true;
  }

  /**
   */
  getIsConnected(): boolean {
    return this.isConnected;
  }

  /** `isConnected` reads false until NetInfo first reports, which is not evidence of being offline. */
  isKnownOffline(): boolean {
    return this.hasNetworkState && !this.isConnected;
  }

  getDisconnectedSince(): number | null {
    return this.disconnectedSince;
  }
}

export const connectivityService = new ConnectivityService();
