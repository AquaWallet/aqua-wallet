/**
 * Live SideSwap market preview hook.
 *
 * Empty-UTXO `start_quotes` responses are display-only estimates (normally
 * LowBalance), not executable quotes. Requests are serialized and coalesced so
 * an older preview cannot stop or overwrite a newer amount's subscription.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { logger } from '../../../utils/logger';
import type { Asset } from '../../wallet/types';
import { SwapProviderError, SwapProviderErrorCode } from '../errors';
import { swapService } from '../SwapService';
import type { SwapQuote } from '../types';
import {
  getSideSwapWebSocket,
  type MarketQuoteProviderData,
  type MarketPreviewParams,
} from '../sideswap';

const LOG_TAG = 'useSideSwapMarketQuote';

interface PendingPreview {
  params: MarketPreviewParams;
  version: number;
}

export interface SideSwapMarketQuoteState {
  /** Latest completed display-only market preview; kept while a newer request loads. */
  quote: SwapQuote<MarketQuoteProviderData> | null;
  /** Whether a market preview request is in flight or queued. */
  isLoading: boolean;
  /** Market/transport error of the latest completed request; kept while a newer request loads. */
  error: unknown | null;
  requestedSendAmount: number | null;
}

export interface UseSideSwapMarketQuoteResult extends SideSwapMarketQuoteState {
  isBelowMinimum: boolean;
  requestQuote: (params: { sendAsset: Asset; receiveAsset: Asset; sendAmount: number }) => void;
  clearQuote: () => void;
}

export function useSideSwapMarketQuote(): UseSideSwapMarketQuoteResult {
  const wsRef = useRef(getSideSwapWebSocket());
  const mountedRef = useRef(true);
  const processingRef = useRef(false);
  const pendingRef = useRef<PendingPreview | null>(null);
  const versionRef = useRef(0);
  const [state, setState] = useState<SideSwapMarketQuoteState>({
    quote: null,
    isLoading: false,
    error: null,
    requestedSendAmount: null,
  });

  const safeSetState = useCallback((updates: Partial<SideSwapMarketQuoteState>) => {
    if (mountedRef.current) {
      setState(previous => ({ ...previous, ...updates }));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const ws = wsRef.current;
    const handleDisconnected = () => safeSetState({ quote: null, isLoading: false });

    ws.on('disconnected', handleDisconnected);

    return () => {
      mountedRef.current = false;
      versionRef.current += 1;
      pendingRef.current = null;
      ws.off('disconnected', handleDisconnected);
    };
  }, [safeSetState]);

  const processQueue = useCallback(async () => {
    if (processingRef.current) {
      return;
    }

    processingRef.current = true;
    try {
      while (mountedRef.current && pendingRef.current) {
        const pending = pendingRef.current;
        pendingRef.current = null;

        try {
          const quote = await swapService.getSideSwapMarketPreview(pending.params);
          if (pending.version === versionRef.current) {
            safeSetState({ quote, error: null, requestedSendAmount: pending.params.sendAmount });
          }
        } catch (error) {
          if (pending.version === versionRef.current) {
            logger.warn(LOG_TAG, 'Market preview failed', error);
            safeSetState({ quote: null, error, requestedSendAmount: pending.params.sendAmount });
          }
        }
      }
    } finally {
      processingRef.current = false;
      if (!pendingRef.current) {
        safeSetState({ isLoading: false });
      }
    }
  }, [safeSetState]);

  const requestQuote = useCallback(
    (params: MarketPreviewParams) => {
      const version = versionRef.current + 1;
      versionRef.current = version;
      pendingRef.current = { params, version };
      safeSetState({ isLoading: true });
      void processQueue();
    },
    [processQueue, safeSetState],
  );

  const clearQuote = useCallback(() => {
    versionRef.current += 1;
    pendingRef.current = null;
    safeSetState({ quote: null, isLoading: false, error: null, requestedSendAmount: null });
  }, [safeSetState]);

  return {
    ...state,
    isBelowMinimum:
      state.error instanceof SwapProviderError &&
      state.error.code === SwapProviderErrorCode.BELOW_MINIMUM,
    requestQuote,
    clearQuote,
  };
}
