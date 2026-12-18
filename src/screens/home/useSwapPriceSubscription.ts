import { useCallback, useEffect, useMemo } from 'react';
import {
  Asset,
  SwapType,
  getSwapType,
  useSideSwapPrice,
  computeSwapReceiveAmount,
  priceStreamMatchesPair,
  USE_INSTANT_ATOMIC_SWAPS,
} from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SwapPriceSubscription';

interface UseSwapPriceSubscriptionOptions {
  deliverAsset: Asset;
  receiveAsset: Asset;
  /** Deliver-side amount in smallest units. */
  deliverAmount: number;
  /**
   * Must be referentially stable, like `onConnected` — it is a dependency of the price-update
   * effect, and an inline wrapper would re-run that effect (and its setState) every render.
   */
  setReceiveAmount: (amount: number) => void;
  pegBtcFeeRate: number;
  /**
   * Fires when the socket is actually connected, and again on every reconnect. Must be
   * referentially stable — it is an effect dependency, so an inline arrow would re-fire it
   * every render while connected.
   */
  onConnected: () => void;
}

/**
 * Owns the SideSwap socket for the swap form: holds the shared singleton for the screen's
 * lifetime (acquire on mount, release on unmount, so another mounted form keeps it), keeps a
 * debounced price-stream subscription in sync with the current atomic pair/amount when
 * USE_INSTANT_ATOMIC_SWAPS is true, and pushes matching price updates into the receive amount.
 * When that flag is false, Instant subscribe/push stays off; pegs still use
 * `calculateReceiveAmount` + server status.
 */
export function useSwapPriceSubscription({
  deliverAsset,
  receiveAsset,
  deliverAmount,
  setReceiveAmount,
  pegBtcFeeRate,
  onConnected,
}: UseSwapPriceSubscriptionOptions) {
  const swapType = getSwapType(deliverAsset, receiveAsset);

  const {
    price: sideswapPrice,
    serverStatus,
    isConnected: wsConnected,
    error: wsError,
    priceLimit,
    priceError,
    acquire: acquireWs,
    release: releaseWs,
    subscribeToPriceStream,
    unsubscribe: unsubscribePrice,
    getSwapLimits,
  } = useSideSwapPrice();

  const swapLimits = useMemo(
    () => (swapType ? getSwapLimits(swapType) : null),
    [swapType, getSwapLimits],
  );

  const calculateReceiveAmount = useCallback(
    (amount: number) => {
      // Market-API atomic previews are owned by useSideSwapMarketQuote; the Instant stream
      // must not drive interim receive amounts while USE_INSTANT_ATOMIC_SWAPS is false.
      if (!USE_INSTANT_ATOMIC_SWAPS && swapType === SwapType.ATOMIC_SWAP) {
        setReceiveAmount(0);
        return;
      }
      setReceiveAmount(
        computeSwapReceiveAmount({
          deliverAsset,
          receiveAsset,
          deliverAmount: amount,
          sideswapPrice,
          serverStatus,
          pegBtcFeeRate,
        }),
      );
    },
    [
      swapType,
      deliverAsset,
      receiveAsset,
      sideswapPrice,
      serverStatus,
      pegBtcFeeRate,
      setReceiveAmount,
    ],
  );

  // Must run exactly once per mount: a re-run would release and re-acquire, closing and reopening
  // the socket when this form is its only holder. `[]` is exact while acquireWs, releaseWs and
  // unsubscribePrice stay stable.
  useEffect(() => {
    acquireWs().catch(err => {
      logger.error(LOG_TAG, 'Failed to connect to SideSwap', err);
    });

    return () => {
      releaseWs();
      unsubscribePrice();
    };
  }, []);

  // Deferred until the socket is actually connected: work that needs a live, logged-in
  // connection (e.g. loading the SideSwap asset registry) races the login when triggered
  // during connect() and fails with "WebSocket not connected".
  useEffect(() => {
    if (wsConnected) {
      onConnected();
    }
  }, [wsConnected, onConnected]);

  // Instant Swaps subscription — inactive while USE_INSTANT_ATOMIC_SWAPS is false.
  useEffect(() => {
    if (USE_INSTANT_ATOMIC_SWAPS) {
      return;
    }
    void unsubscribePrice();
  }, [unsubscribePrice]);

  useEffect(() => {
    if (!USE_INSTANT_ATOMIC_SWAPS) {
      return;
    }

    if (swapType !== SwapType.ATOMIC_SWAP) {
      return;
    }

    if (deliverAmount <= 0) {
      return;
    }

    if (!wsConnected) {
      return;
    }

    // A cleanup, not a clear before the guards: any re-run (pair or amount change) cancels it.
    const timer = setTimeout(() => {
      subscribeToPriceStream({
        sendAsset: deliverAsset,
        receiveAsset: receiveAsset,
        sendAmount: deliverAmount,
      }).catch(err => {
        logger.error(LOG_TAG, 'Failed to subscribe to price stream', err);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [deliverAsset, receiveAsset, deliverAmount, wsConnected, swapType, subscribeToPriceStream]);

  useEffect(() => {
    if (!USE_INSTANT_ATOMIC_SWAPS) {
      return;
    }

    if (!sideswapPrice || sideswapPrice.error_msg) {
      return;
    }

    if (swapType !== SwapType.ATOMIC_SWAP) {
      return;
    }

    if (!priceStreamMatchesPair(sideswapPrice, deliverAsset, receiveAsset)) {
      return;
    }

    if (sideswapPrice.send_amount !== deliverAmount) {
      return;
    }

    setReceiveAmount(sideswapPrice.recv_amount);
  }, [sideswapPrice, receiveAsset, deliverAsset, deliverAmount, swapType, setReceiveAmount]);

  return {
    serverStatus,
    wsConnected,
    wsError,
    priceLimit,
    priceError,
    swapLimits,
    unsubscribePrice,
    calculateReceiveAmount,
  };
}
