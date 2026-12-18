import { useCallback, useEffect, useState } from 'react';
import { swapService } from '../SwapService';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useDirectPegIn';

export interface DirectPegInOrder {
  orderId: string;
  pegAddress: string;
  expiresAt: number;
}

export interface DirectPegInState {
  order: DirectPegInOrder | null;
  isLoading: boolean;
  error: unknown;
  /** Minimum peg-in amount in satoshis; null when server status is unavailable */
  minAmount: number | null;
  retry: () => void;
}

/**
 * Manages the Direct Peg-In screen's data flow: creates a SideSwap peg-in
 * order on mount, surfaces loading/error state, and exposes the SideSwap
 * minimum peg-in amount for display.
 *
 * Status polling is started by SwapService and continues beyond screen
 * unmount — L-BTC credit lands regardless of navigation.
 */
export function useDirectPegIn(): DirectPegInState {
  const [order, setOrder] = useState<DirectPegInOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    setIsLoading(true);
    setError(null);

    swapService
      .createDirectPegInOrder()
      .then(result => {
        if (cancelled) return;
        logger.log(LOG_TAG, `Peg order ready: ${result.orderId}`);
        setOrder(result);
        setIsLoading(false);
      })
      .catch(e => {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Failed to create direct peg-in order', e);
        setError(e);
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [retryToken]);

  const retry = useCallback(() => {
    setOrder(null);
    setRetryToken(t => t + 1);
  }, []);

  const serverStatus = swapService.getSideSwapServerStatus();
  const minAmount = serverStatus?.min_peg_in_amount ?? null;

  return { order, isLoading, error, minAmount, retry };
}
