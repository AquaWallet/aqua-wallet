import { useState, useEffect, useMemo, useCallback } from 'react';
import { exchangeRateService } from '../ExchangeRateService';
import type { BstrCurrencyData } from '../exchangeTypes';
import { type CurrencyDisplayInfo } from '../types';
import { transformBstrCurrenciesToDisplayInfo } from '../utils';
import { connectivityService } from '../../connectivity/ConnectivityService';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useAvailableCurrencies';

export function useAvailableCurrencies() {
  const [bstrCurrencies, setBstrCurrencies] = useState<BstrCurrencyData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => setAttempt(count => count + 1), []);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setLoadFailed(false);

    const loadCurrencies = async () => {
      try {
        const data = await exchangeRateService.getAvailableCurrencies();
        if (!isMounted) return;
        setBstrCurrencies(data);
        logger.log(LOG_TAG, 'Loaded available currencies:', {
          all: data.all?.length || 0,
          sources: Object.keys(data.per_exchange || {}).length,
        });
      } catch (err) {
        logger.error(LOG_TAG, 'Failed to load currencies:', err);
        if (isMounted) setLoadFailed(true);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadCurrencies();

    return () => {
      isMounted = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!loadFailed) return undefined;

    // Any network change, not just the offline→online flip: mobile data with no internet already
    // counts as connected, so turning Wi-Fi on afterwards never flips that verdict.
    const retryOnNetworkChange = (state: { hasNetworkInterface: boolean }) => {
      if (state.hasNetworkInterface) retry();
    };
    connectivityService.on('networkStateChanged', retryOnNetworkChange);
    return () => {
      connectivityService.off('networkStateChanged', retryOnNetworkChange);
    };
  }, [loadFailed, retry]);

  const currencies = useMemo<CurrencyDisplayInfo[]>(() => {
    if (!bstrCurrencies) return [];
    return transformBstrCurrenciesToDisplayInfo(bstrCurrencies);
  }, [bstrCurrencies]);

  return {
    currencies,
    isLoading,
    loadFailed,
    retry,
  };
}
