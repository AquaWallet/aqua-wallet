import { useState, useEffect, useCallback, useRef } from 'react';
import { Asset } from '../../wallet/types';
import { getSideSwapWebSocket, PriceStreamResult, ServerStatusResult } from '../sideswap';
import { SwapType, getSwapAssetLiquidId } from '../types';
import { calculateSwapLimits, type SwapLimits } from '../swapLimits';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useSideSwapPrice';

/** Parsed limit from price stream error_msg ("Min: X" / "Max: X") */
export interface PriceStreamLimit {
  type: 'min' | 'max';
  /** Raw value from server in deliver asset display units (e.g. 0.00001635 for L-BTC, 1.15 for USDT) */
  value: number;
}

function parsePriceStreamError(errorMsg: string): PriceStreamLimit | null {
  const match = errorMsg.trim().match(/^(Min|Max):\s*([\d.]+)$/);
  if (!match) {
    return null;
  }
  return {
    type: match[1] === 'Min' ? 'min' : 'max',
    value: parseFloat(match[2]),
  };
}

export interface SideSwapPriceState {
  price: PriceStreamResult | null;
  /** Server status with peg fees and limits */
  serverStatus: ServerStatusResult | null;
  isConnected: boolean;
  isSubscribed: boolean;
  /** Loading state while connecting/subscribing */
  isLoading: boolean;
  /** Connection/transport error (WebSocket failures, timeouts) */
  error: string | null;
  /** Parsed limit from price stream when amount is out of range */
  priceLimit: PriceStreamLimit | null;
  /** Raw price stream error for unrecognized formats (fallback) */
  priceError: string | null;
}

export interface UseSideSwapPriceResult extends SideSwapPriceState {
  acquire: () => Promise<void>;
  release: () => void;
  subscribeToPriceStream: (params: {
    sendAsset: Asset;
    receiveAsset: Asset;
    sendAmount?: number;
    recvAmount?: number;
  }) => Promise<void>;
  unsubscribe: () => Promise<void>;
  getSwapLimits: (swapType: SwapType) => SwapLimits;
}

/**
 * Wraps the shared, singleton SideSwap WebSocket (`getSideSwapWebSocket()`) in per-component
 * React state.
 *
 * - Because the connection outlives any one mount, state is synced from two sources — the WS's
 *   own event emitter and this hook's own connect/subscribe call results.
 * - Effect setup seeds already-connected status and cached serverStatus on mount so a screen
 *   that mounts after another already connected doesn't wait for the next event.
 */
export function useSideSwapPrice(): UseSideSwapPriceResult {
  const [state, setState] = useState<SideSwapPriceState>({
    price: null,
    serverStatus: null,
    isConnected: false,
    isSubscribed: false,
    isLoading: false,
    error: null,
    priceLimit: null,
    priceError: null,
  });

  const wsRef = useRef(getSideSwapWebSocket());
  const mountedRef = useRef(true);

  const safeSetState = useCallback((updates: Partial<SideSwapPriceState>) => {
    if (mountedRef.current) {
      setState(prev => ({ ...prev, ...updates }));
    }
  }, []);

  const handlePriceError = useCallback(
    (errorMsg: string) => {
      logger.warn(LOG_TAG, 'Price stream error_msg:', errorMsg);
      const limit = parsePriceStreamError(errorMsg);
      if (limit) {
        safeSetState({ priceLimit: limit, priceError: null, price: null });
      } else {
        safeSetState({ priceLimit: null, priceError: errorMsg, price: null });
      }
    },
    [safeSetState],
  );

  useEffect(() => {
    const ws = wsRef.current;

    const handleConnected = () => {
      logger.log(LOG_TAG, 'WebSocket connected');
      safeSetState({ isConnected: true, isLoading: false, error: null });
    };

    const handleDisconnected = () => {
      logger.log(LOG_TAG, 'WebSocket disconnected');
      safeSetState({
        isConnected: false,
        isSubscribed: false,
        price: null,
      });
    };

    const handlePriceUpdate = (price: PriceStreamResult) => {
      if (price.error_msg) {
        handlePriceError(price.error_msg);
      } else {
        safeSetState({ price, priceLimit: null, priceError: null });
      }
    };

    const handleServerStatus = (status: ServerStatusResult) => {
      safeSetState({ serverStatus: status });
    };

    const handleError = (error: Error) => {
      logger.error(LOG_TAG, 'WebSocket error', error);
      safeSetState({ error: error.message, isLoading: false });
    };

    ws.on('connected', handleConnected);
    ws.on('disconnected', handleDisconnected);
    ws.on('priceUpdate', handlePriceUpdate);
    ws.on('serverStatus', handleServerStatus);
    ws.on('socketError', handleError);

    // Check if already connected. Seed serverStatus from the WS cache so a freshly-mounted screen
    // (e.g. SwapReviewScreen, which never acquires the socket) has peg balances on entry instead of
    // waiting for the next serverStatus event.
    if (ws.isConnected) {
      safeSetState({ isConnected: true });
      const cachedStatus = ws.getLastServerStatus();
      if (cachedStatus) {
        safeSetState({ serverStatus: cachedStatus });
      }
    }

    return () => {
      mountedRef.current = false;
      ws.off('connected', handleConnected);
      ws.off('disconnected', handleDisconnected);
      ws.off('priceUpdate', handlePriceUpdate);
      ws.off('serverStatus', handleServerStatus);
      ws.off('socketError', handleError);
    };
  }, [safeSetState, handlePriceError]);

  const connect = useCallback(async () => {
    const ws = wsRef.current;
    if (ws.isConnected) {
      return;
    }

    safeSetState({ isLoading: true, error: null });

    try {
      await ws.connect();
      const serverStatus = await ws.getServerStatus();
      safeSetState({
        isConnected: true,
        serverStatus,
        isLoading: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection failed';
      safeSetState({ error: message, isLoading: false });
      throw error;
    }
  }, [safeSetState]);

  const acquire = useCallback(() => {
    wsRef.current.acquire();
    return connect();
  }, [connect]);

  const release = useCallback(() => {
    wsRef.current.release();
  }, []);

  const subscribeToPriceStream = useCallback(
    async (params: {
      sendAsset: Asset;
      receiveAsset: Asset;
      sendAmount?: number;
      recvAmount?: number;
    }) => {
      const ws = wsRef.current;

      if (!ws.isConnected) {
        await connect();
      }

      // Get the non-LBTC Liquid asset ID
      const asset = getSwapAssetLiquidId(params.sendAsset, params.receiveAsset);
      if (!asset) {
        throw new Error('Invalid swap pair for SideSwap');
      }

      // Determine if we're sending L-BTC (send_bitcoins = true means sending L-BTC)
      const sendBitcoins = params.sendAsset.isLBTC();

      safeSetState({ isLoading: true, error: null, priceLimit: null, priceError: null });

      try {
        const result = await ws.subscribePriceStream({
          asset,
          sendBitcoins,
          sendAmount: params.sendAmount,
          recvAmount: params.recvAmount,
        });

        if (result.error_msg) {
          handlePriceError(result.error_msg);
          safeSetState({ isSubscribed: false, isLoading: false });
        } else {
          safeSetState({
            price: result,
            isSubscribed: true,
            isLoading: false,
            priceLimit: null,
            priceError: null,
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Subscription failed';
        safeSetState({ error: message, isLoading: false });
        throw error;
      }
    },
    [connect, safeSetState, handlePriceError],
  );

  const unsubscribe = useCallback(async () => {
    const ws = wsRef.current;
    await ws.unsubscribePriceStream();
    safeSetState({ isSubscribed: false, price: null, priceLimit: null, priceError: null });
  }, [safeSetState]);

  const getSwapLimits = useCallback(
    (swapType: SwapType): SwapLimits => {
      return calculateSwapLimits(swapType, state.serverStatus);
    },
    [state.serverStatus],
  );

  return {
    ...state,
    acquire,
    release,
    subscribeToPriceStream,
    unsubscribe,
    getSwapLimits,
  };
}
