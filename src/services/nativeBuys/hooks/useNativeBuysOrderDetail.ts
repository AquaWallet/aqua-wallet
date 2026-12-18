import { useState, useCallback } from 'react';
import { logger } from '../../../utils/logger';
import { nativeBuysService } from '../NativeBuysService';
import { getProviderHandler } from '../providers';
import { parseRampProvider, type RampOrderListItem } from '../types';
import { patchNativeBuysOrderInCache } from './useNativeBuysOrders';
import { rampOrdersMatch } from '../orderIdentity';

const LOG_TAG = 'useNativeBuysOrderDetail';

export interface UseNativeBuysOrderDetailResult {
  order: RampOrderListItem;
  isRefreshing: boolean;
  refresh: () => void;
}

export function useNativeBuysOrderDetail(
  initialOrder: RampOrderListItem,
): UseNativeBuysOrderDetailResult {
  const [order, setOrder] = useState(initialOrder);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = useCallback(() => {
    void (async () => {
      setIsRefreshing(true);
      try {
        const provider = parseRampProvider(order.providerId);
        const handler = provider != null ? getProviderHandler(provider) : null;
        const updated = handler
          ? await handler.refreshOrderDetail(order)
          : (await nativeBuysService.refreshOrder(order)) ?? order;

        if (rampOrdersMatch(updated, order)) {
          patchNativeBuysOrderInCache(updated);
        }

        setOrder(updated);
      } catch (err) {
        logger.error(LOG_TAG, 'Failed to refresh order', err);
      } finally {
        setIsRefreshing(false);
      }
    })();
  }, [order]);

  return {
    order,
    isRefreshing,
    refresh,
  };
}
