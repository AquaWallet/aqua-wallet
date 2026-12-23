/**
 * - For active orders, subscribes to `SwapOrderStorage.observeActiveOrders`, which re-runs the
 *   underlying SQLite query whenever the `swap_orders` table changes — via the database layer's
 *   shared `tableChanges` emitter in `database/emitter.ts`, not an in-memory list owned by
 *   `SwapOrderStorage` — so list updates (e.g. provider status polling writes) re-render
 *   automatically.
 * - History and search instead go through one-shot `await` queries.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { swapOrderStorage, ACTIVE_STATUSES, SwapOrderStatus } from '../SwapOrderStorage';
import { swapService } from '../SwapService';
import { ServiceType } from '../types';
import type { SwapOrder } from '../../database/models/SwapOrder';
import { useApp } from '../../useApp';
import { logger } from '../../../utils/logger';
import type { LnSettlementRetryOutcome } from '../lightning/LnSwapTypes';

const LOG_TAG = 'useSwapOrders';

const NO_ORDERS: SwapOrder[] = [];

export type SwapOrderFilterType = 'active' | 'history';

export interface UseSwapOrdersOptions {
  filter: SwapOrderFilterType;
  searchQuery?: string;
  pageSize?: number;
}

export interface UseSwapOrdersResult {
  orders: SwapOrder[];
  isLoading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => Promise<void>;
  totalCount?: number;
}

export function useSwapOrders(options: UseSwapOrdersOptions): UseSwapOrdersResult {
  const { filter, searchQuery, pageSize = 20 } = options;
  const { currentWallet } = useApp();

  const [loaded, setLoaded] = useState({ queryKey: '', orders: NO_ORDERS });
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(0);

  const isMountedRef = useRef(true);

  const subscriptionRef = useRef<{ unsubscribe(): void } | null>(null);

  const walletId = currentWallet?.id;
  const queryKey = `${walletId}|${filter}|${searchQuery ?? ''}`;

  const fetchOrders = useCallback(
    async (pageNum: number, append = false) => {
      if (!isMountedRef.current) return;

      setIsLoading(true);
      try {
        let results: SwapOrder[];

        if (searchQuery && searchQuery.trim().length > 0) {
          results = await swapOrderStorage.searchOrders(searchQuery, walletId);
          // Search doesn't support pagination - return all results
          setHasMore(false);
        } else {
          results = await swapOrderStorage.getHistoryOrders(walletId, pageSize, pageNum * pageSize);
          setHasMore(results.length === pageSize);
        }

        if (!isMountedRef.current) return;

        setLoaded(prev => ({
          queryKey,
          orders: append && pageNum > 0 ? [...prev.orders, ...results] : results,
        }));
      } catch (error) {
        logger.error(LOG_TAG, 'Error fetching orders:', error);
        if (isMountedRef.current) {
          setLoaded({ queryKey, orders: NO_ORDERS });
          setHasMore(false);
        }
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [searchQuery, pageSize, walletId, queryKey],
  );

  const subscribeToActiveOrders = useCallback(() => {
    if (subscriptionRef.current) {
      subscriptionRef.current.unsubscribe();
      subscriptionRef.current = null;
    }

    setIsLoading(true);
    setHasMore(false); // Active orders don't have pagination

    // Subscribe to the active-orders emitter — fires whenever a save/update/
    // delete on the in-memory storage touches an order in this wallet.
    subscriptionRef.current = swapOrderStorage.observeActiveOrders(walletId).subscribe(results => {
      if (isMountedRef.current) {
        setLoaded({ queryKey, orders: results });
        setIsLoading(false);
      }
    });
  }, [walletId, queryKey]);

  const loadMore = useCallback(() => {
    if (isLoading || !hasMore || filter === 'active' || searchQuery) return;

    const nextPage = page + 1;
    setPage(nextPage);
    fetchOrders(nextPage, true);
  }, [isLoading, hasMore, page, fetchOrders, filter, searchQuery]);

  /**
   * Refresh the list
   * For active: re-subscribe (though observable handles this automatically)
   * For history/search: reset to first page and re-fetch
   */
  const refresh = useCallback(async () => {
    setPage(0);
    if (filter === 'active' && !searchQuery) {
      subscribeToActiveOrders();
    } else {
      await fetchOrders(0, false);
    }
  }, [filter, searchQuery, subscribeToActiveOrders, fetchOrders]);

  useEffect(() => {
    if (subscriptionRef.current) {
      subscriptionRef.current.unsubscribe();
      subscriptionRef.current = null;
    }

    setPage(0);

    if (filter === 'active' && (!searchQuery || searchQuery.trim().length === 0)) {
      subscribeToActiveOrders();
    } else {
      fetchOrders(0, false);
    }
  }, [filter, searchQuery, subscribeToActiveOrders, fetchOrders]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (subscriptionRef.current) {
        subscriptionRef.current.unsubscribe();
        subscriptionRef.current = null;
      }
    };
  }, []);

  // Flip any WAITING order whose expiry has already passed to EXPIRED so it drops out of
  // the Active tab; observeActiveOrders picks up the change reactively, no manual refresh needed.
  useEffect(() => {
    swapOrderStorage.markExpiredOrders().catch(error => {
      logger.error(LOG_TAG, 'Failed to mark expired orders:', error);
    });
  }, []);

  const isCurrent = loaded.queryKey === queryKey;

  return {
    orders: isCurrent ? loaded.orders : NO_ORDERS,
    isLoading: isLoading || !isCurrent,
    hasMore,
    loadMore,
    refresh,
  };
}

/**
 * Observes a single swap order via `SwapOrderStorage.observeOrder`. Reactivity is table-level
 * (see `database/emitter.ts`), so the query re-runs — and this hook can re-render — on any
 * write to the `swap_orders` table, not only changes to this specific order. For active peg
 * orders, also triggers a one-shot status refresh on first load (once per orderId, guarded by
 * `hasRefreshedRef`) so a returning user sees fresh data even if the app was killed mid-progress.
 */
export function useSwapOrder(orderId: string | undefined): {
  order: SwapOrder | null;
  isLoading: boolean;
  refresh: () => void;
  retrySettlement: () => Promise<LnSettlementRetryOutcome>;
  /** False once the keychain shows a Lightning order has no keys to sign a claim with. */
  canSignSettlement: boolean;
} {
  const [order, setOrder] = useState<SwapOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const hasRefreshedRef = useRef<string | null>(null);

  // Manual refresh - triggers a re-subscription
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => {
    setRefreshKey(k => k + 1);
    if (order && order.isPegOrder && isActiveOrder(order)) {
      swapService.refreshPegStatusNow(order.orderId, order.isPegIn);
    }
  }, [order]);

  useEffect(() => {
    if (!orderId) {
      setOrder(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    // observeOrder emits an array (0 or 1 element) on every save/update/delete
    const subscription = swapOrderStorage.observeOrder(orderId).subscribe(orders => {
      setOrder(orders[0] || null);
      setIsLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [orderId, refreshKey]);

  useEffect(() => {
    if (!order || !orderId) return;

    if (hasRefreshedRef.current === orderId) return;

    if (order.isPegOrder && isActiveOrder(order)) {
      hasRefreshedRef.current = orderId;

      logger.log(LOG_TAG, `Triggering immediate refresh for active peg order: ${orderId}`);
      swapService.refreshPegStatusNow(orderId, order.isPegIn).catch(error => {
        logger.error(LOG_TAG, `Failed to refresh peg status:`, error);
      });
    }
  }, [order, orderId]);

  const retrySettlement = useCallback(async (): Promise<LnSettlementRetryOutcome> => {
    if (!order) return 'failed';
    return swapService.retryLightningSettlement(order.orderId);
  }, [order]);

  // An imported receive can come without its keys; offering a claim for it only ends in an error.
  const [canSignSettlement, setCanSignSettlement] = useState(true);
  const isLightningOrder = order?.serviceType === ServiceType.BOLTZ;
  useEffect(() => {
    setCanSignSettlement(true);
    if (!orderId || !isLightningOrder) return;
    let cancelled = false;
    swapService
      .canSignLightningSettlement(orderId)
      .then(canSign => {
        if (!cancelled) setCanSignSettlement(canSign);
      })
      .catch(error => {
        logger.warn(LOG_TAG, `Could not check the keys of ${orderId}:`, error);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, isLightningOrder]);

  return {
    order,
    isLoading,
    refresh,
    retrySettlement,
    canSignSettlement,
  };
}

function isActiveOrder(order: SwapOrder): boolean {
  return ACTIVE_STATUSES.includes(order.status as SwapOrderStatus);
}
