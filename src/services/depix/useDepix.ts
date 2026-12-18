import { useState, useCallback, useRef, useEffect } from 'react';
import { depixService } from './DepixService';
import type { EulenDeposit, EulenDepositResponse, EulenFeeCalculation } from './types';
import { isDepositPendingUserAction, isDepositPendingProviderAction } from './types';
import { logger } from '../../utils/logger';

const LOG_TAG = 'useDepix';

export interface UseDepixResult {
  deposits: EulenDeposit[];
  isLoadingDeposits: boolean;
  depositError: Error | null;
  /** First deposit that is still pending (can be resumed) */
  pendingDeposit: EulenDeposit | null;
  /** Blocks creating a new deposit */
  hasDepositPendingProviderAction: boolean;
  refreshDeposits: () => Promise<void>;
  submitDeposit: (
    amountBrlCents: number,
    liquidDepixAddress: string,
  ) => Promise<EulenDepositResponse>;
  calculateFee: (
    params: { grossAmountBrlCents: number } | { netAmountBrlCents: number },
  ) => Promise<EulenFeeCalculation>;
}

export function useDepix(): UseDepixResult {
  const [deposits, setDeposits] = useState<EulenDeposit[]>([]);
  const [isLoadingDeposits, setIsLoadingDeposits] = useState(false);
  const [depositError, setDepositError] = useState<Error | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const refreshDeposits = useCallback(async () => {
    setIsLoadingDeposits(true);
    setDepositError(null);
    try {
      const data = await depixService.getDeposits();
      if (!cancelledRef.current) setDeposits(data);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to load deposits', error);
      if (!cancelledRef.current)
        setDepositError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      if (!cancelledRef.current) setIsLoadingDeposits(false);
    }
  }, []);

  const submitDeposit = useCallback(
    async (amountBrlCents: number, liquidDepixAddress: string): Promise<EulenDepositResponse> => {
      return depixService.createDeposit({ amountBrlCents, liquidDepixAddress });
    },
    [],
  );

  const calculateFee = useCallback(
    async (
      params: { grossAmountBrlCents: number } | { netAmountBrlCents: number },
    ): Promise<EulenFeeCalculation> => {
      return depixService.calculateFee(params);
    },
    [],
  );

  const pendingDeposit = deposits.find(d => isDepositPendingUserAction(d.status)) ?? null;
  const hasDepositPendingProviderAction = deposits.some(d =>
    isDepositPendingProviderAction(d.status),
  );

  return {
    deposits,
    isLoadingDeposits,
    depositError,
    pendingDeposit,
    hasDepositPendingProviderAction,
    refreshDeposits,
    submitDeposit,
    calculateFee,
  };
}
