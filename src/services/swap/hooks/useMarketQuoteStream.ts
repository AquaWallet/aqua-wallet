import { useCallback, useEffect, useRef, useState } from 'react';
import { logger } from '../../../utils/logger';
import type { SwapOrder, SwapQuote } from '../types';
import type {
  MarketQuoteStreamHandle,
  ReviewQuoteStreamHandlers,
} from '../providers/SideSwapProvider';
import { MARKET_QUOTE_EXPIRY_BUFFER_MS } from '../sideswap/SideSwapConfig';
import {
  isMarketExecutableQuoteFresh,
  isMarketQuoteProviderData,
  type MarketQuoteProviderData,
} from '../sideswap/market/MarketAtomicSwap';

const LOG_TAG = 'useMarketQuoteStream';

/** Cap consecutive stream failures so a persistent error does not hammer SideSwap. */
export const STREAM_RETRY_MAX_ATTEMPTS = 5;

export const STREAM_RETRY_DELAY_MS = 2_000;

type MarketStreamQuote = SwapQuote<MarketQuoteProviderData> & {
  providerData: MarketQuoteProviderData;
};

function isMarketStreamQuote(
  quote: SwapQuote<MarketQuoteProviderData>,
): quote is MarketStreamQuote {
  return isMarketQuoteProviderData(quote.providerData);
}

export interface MarketQuoteStreamSource {
  start: (handlers: ReviewQuoteStreamHandlers) => MarketQuoteStreamHandle;
  onConnected: (listener: () => void) => () => void;
}

export interface UseMarketQuoteStreamOptions {
  active: boolean;
  order: SwapOrder;
  updatePendingOrder: (updates: Partial<SwapOrder>) => void;
  /** Must be referentially stable. */
  source: MarketQuoteStreamSource;
}

export interface UseMarketQuoteStreamResult {
  isConnecting: boolean;
  streamError: unknown | null;
  canConfirm: boolean;
  /** Stop the stream and pin the order the screen rendered. */
  freeze: (rendered: SwapOrder) => void;
  /** Keep receiving quotes but stop writing them to the order until `release`. */
  hold: () => void;
  release: () => void;
  retry: () => void;
}

export function useMarketQuoteStream(
  options: UseMarketQuoteStreamOptions,
): UseMarketQuoteStreamResult {
  const { active, order, updatePendingOrder, source } = options;
  const streamRef = useRef<MarketQuoteStreamHandle | null>(null);
  const versionRef = useRef(0);
  const retryAttemptRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasQuoteFromStreamRef = useRef(false);
  const retriesExhaustedRef = useRef(false);
  const heldRef = useRef(false);
  const heldQuoteRef = useRef<MarketStreamQuote | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [streamError, setStreamError] = useState<unknown | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  /** Bumping the version drops any callback still in flight from the stopped stream. */
  const stopStream = useCallback(() => {
    versionRef.current += 1;
    retriesExhaustedRef.current = false;
    clearRetryTimer();
    streamRef.current?.stop();
    streamRef.current = null;
  }, [clearRetryTimer]);

  const writeQuote = useCallback(
    (quote: MarketStreamQuote) => {
      updatePendingOrder({
        quote,
        providerData: quote.providerData,
        serviceOrderId: String(quote.providerData.quoteId),
      });
    },
    [updatePendingOrder],
  );

  const applyQuote = useCallback(
    (quote: SwapQuote<MarketQuoteProviderData>) => {
      if (!isMarketStreamQuote(quote)) {
        return;
      }
      retryAttemptRef.current = 0;
      hasQuoteFromStreamRef.current = true;
      if (heldRef.current) {
        heldQuoteRef.current = quote;
      } else {
        writeQuote(quote);
      }
      setExpiresAt(quote.expiresAt);
      setStreamError(null);
      setIsConnecting(false);
    },
    [writeQuote],
  );

  const startStream = useCallback(() => {
    stopStream();
    const version = versionRef.current;
    hasQuoteFromStreamRef.current = false;
    setIsConnecting(true);
    setStreamError(null);

    const onError = (error: unknown) => {
      if (version !== versionRef.current) {
        return;
      }
      logger.warn(LOG_TAG, 'Executable market quote stream failed', error);
      stopStream();
      retryAttemptRef.current += 1;
      setStreamError(error);
      setIsConnecting(false);
      if (retryAttemptRef.current >= STREAM_RETRY_MAX_ATTEMPTS) {
        logger.warn(
          LOG_TAG,
          `Executable market quote stream stopped after ${STREAM_RETRY_MAX_ATTEMPTS} failures`,
        );
        retriesExhaustedRef.current = true;
        return;
      }
      retryTimerRef.current = setTimeout(() => startStreamRef.current(), STREAM_RETRY_DELAY_MS);
    };

    try {
      streamRef.current = source.start({
        onQuote: quote => {
          if (version === versionRef.current) {
            applyQuote(quote);
          }
        },
        onError,
        onClosed: () => {
          if (version === versionRef.current) {
            logger.log(LOG_TAG, 'Executable quote stream closed by another market op — reopening');
            startStreamRef.current();
          }
        },
      });
    } catch (error) {
      onError(error);
    }
  }, [applyQuote, stopStream, source]);
  const startStreamRef = useRef(startStream);
  startStreamRef.current = startStream;

  const freeze = useCallback(
    (rendered: SwapOrder) => {
      logger.log(LOG_TAG, 'Freezing executable market quote for confirm');
      heldRef.current = false;
      heldQuoteRef.current = null;
      stopStream();
      updatePendingOrder({
        quote: rendered.quote,
        providerData: rendered.providerData,
        serviceOrderId: rendered.serviceOrderId,
      });
    },
    [stopStream, updatePendingOrder],
  );

  const hold = useCallback(() => {
    heldRef.current = true;
  }, []);

  const release = useCallback(() => {
    if (!heldRef.current) {
      return;
    }
    heldRef.current = false;
    const held = heldQuoteRef.current;
    heldQuoteRef.current = null;
    if (held) {
      writeQuote(held);
    }
  }, [writeQuote]);

  const retry = useCallback(() => {
    retryAttemptRef.current = 0;
    startStream();
  }, [startStream]);

  useEffect(() => {
    if (!active) {
      return;
    }
    retryAttemptRef.current = 0;
    startStream();
    return stopStream;
  }, [active, startStream, stopStream]);

  // A dropped socket ends the server-side subscription. A stream with no quote yet is
  // covered by its first-quote timeout instead.
  useEffect(
    () =>
      source.onConnected(() => {
        const reopen = streamRef.current
          ? hasQuoteFromStreamRef.current
          : retriesExhaustedRef.current;
        if (reopen) {
          logger.log(LOG_TAG, 'SideSwap reconnected — reopening executable quote stream');
          retryAttemptRef.current = 0;
          startStream();
        }
      }),
    [source, startStream],
  );

  // SideSwap re-quotes about every 5 s, so a stale last quote means the stream went silent.
  useEffect(() => {
    if (expiresAt == null || !streamRef.current) {
      return;
    }
    const staleInMs = Math.max(0, expiresAt - MARKET_QUOTE_EXPIRY_BUFFER_MS - Date.now());
    const timer = setTimeout(() => {
      if (streamRef.current) {
        logger.warn(LOG_TAG, 'Executable quote stream went silent — reopening');
        startStream();
      }
    }, staleInMs);
    return () => clearTimeout(timer);
  }, [expiresAt, startStream]);

  const canConfirm =
    active &&
    streamError == null &&
    isMarketQuoteProviderData(order.providerData) &&
    isMarketExecutableQuoteFresh(order.providerData);

  return {
    isConnecting,
    streamError,
    canConfirm,
    freeze,
    hold,
    release,
    retry,
  };
}
