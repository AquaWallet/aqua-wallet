import { useState, useEffect, useCallback, useMemo } from 'react';
import { nativeBuysService } from '../NativeBuysService';
import type { RampOrderListItem } from '../types';
import { logger } from '../../../utils/logger';
import { rampOrdersMatch } from '../orderIdentity';

const LOG_TAG = 'useNativeBuysOrders';

// Module-level cache for stale-while-revalidate
let _cache: RampOrderListItem[] | null = null;

type OrdersCacheListener = (orders: RampOrderListItem[]) => void;
const _cacheListeners = new Set<OrdersCacheListener>();

function notifyOrdersCacheListeners(): void {
  if (!_cache) {
    return;
  }
  for (const listener of _cacheListeners) {
    listener(_cache);
  }
}

export function subscribeNativeBuysOrdersCache(listener: OrdersCacheListener): () => void {
  _cacheListeners.add(listener);
  return () => {
    _cacheListeners.delete(listener);
  };
}

export function invalidateNativeBuysOrdersCache(): void {
  _cache = null;
}

export function patchNativeBuysOrderInCache(updated: RampOrderListItem): void {
  if (!_cache) {
    return;
  }

  const index = _cache.findIndex(o => rampOrdersMatch(o, updated));
  if (index >= 0) {
    _cache = [..._cache.slice(0, index), updated, ..._cache.slice(index + 1)];
  } else {
    _cache = [updated, ..._cache];
  }

  notifyOrdersCacheListeners();
}

export interface UseNativeBuysOrdersResult {
  orders: RampOrderListItem[];
  filteredOrders: RampOrderListItem[];
  availableStatuses: string[];
  availableProviders: string[];
  selectedStatus: string | null;
  selectedProvider: string | null;
  setSelectedStatus: (s: string | null) => void;
  setSelectedProvider: (p: string | null) => void;
  isLoading: boolean;
  error: boolean;
  refresh: () => void;
}

export function useNativeBuysOrders(): UseNativeBuysOrdersResult {
  const [orders, setOrders] = useState<RampOrderListItem[]>(_cache ?? []);
  const [isLoading, setIsLoading] = useState(_cache === null);
  const [error, setError] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);

  const fetchOrders = useCallback(async (isCancelled: () => boolean = () => false) => {
    setIsLoading(true);
    setError(false);
    try {
      invalidateNativeBuysOrdersCache();
      const result = await nativeBuysService.getOrders();
      // Module cache can update even after unmount; skip React state if cancelled.
      _cache = result;
      if (isCancelled()) return;
      setOrders(result);
    } catch (err) {
      if (isCancelled()) return;
      logger.error(LOG_TAG, 'Failed to fetch orders', err);
      setError(true);
    } finally {
      if (!isCancelled()) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchOrders(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchOrders]);

  useEffect(() => subscribeNativeBuysOrdersCache(setOrders), []);

  const availableStatuses = useMemo(
    () => [...new Set(orders.map(o => o.orderStatus))].sort(),
    [orders],
  );

  const availableProviders = useMemo(
    () => [...new Set(orders.map(o => o.providerId))].sort(),
    [orders],
  );

  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      if (selectedStatus !== null && o.orderStatus !== selectedStatus) return false;
      if (selectedProvider !== null && o.providerId !== selectedProvider) return false;
      return true;
    });
  }, [orders, selectedStatus, selectedProvider]);

  return {
    orders,
    filteredOrders,
    availableStatuses,
    availableProviders,
    selectedStatus,
    selectedProvider,
    setSelectedStatus,
    setSelectedProvider,
    isLoading,
    error,
    refresh: () => {
      void fetchOrders();
    },
  };
}
