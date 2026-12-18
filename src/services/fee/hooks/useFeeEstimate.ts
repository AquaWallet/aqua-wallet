import { useState, useEffect } from 'react';
import { feeEstimateService } from '../FeeEstimateService';
import type { FeeRates } from '../types';

export interface UseFeeEstimateResult {
  bitcoinRates: FeeRates | null;
}

export function useFeeEstimate(): UseFeeEstimateResult {
  const [bitcoinRates, setBitcoinRates] = useState<FeeRates | null>(
    feeEstimateService.getCachedRates(),
  );

  useEffect(() => {
    const unsubscribe = feeEstimateService.subscribe(rates => {
      setBitcoinRates(rates);
    });

    return unsubscribe;
  }, []);

  return { bitcoinRates };
}
