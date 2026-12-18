/**
 * A provider with server-side orders is fetched live; its first fetch provisions a provider
 * session (TBC's anonymous sign-up), so callers gate `enabled` on the user opening the list.
 * Orders kept on the device are followed from the table while a background sync updates them.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRetryableLoad } from '../../../hooks/useRetryableLoad';
import { useAppNavigation } from '../../../navigation';
import { logger } from '../../../utils/logger';
import { useApp } from '../../useApp';
import { giftCardOrderStorage, toPaidOrderSummaries } from '../GiftCardOrderStorage';
import { giftCardService } from '../GiftCardService';
import type { GiftCardOrderSummary, GiftCardProviderId } from '../types';

const LOG_TAG = 'useGiftCardOrders';

export interface UseGiftCardOrdersResult {
  orders: GiftCardOrderSummary[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
}

export function useGiftCardOrders(
  provider: GiftCardProviderId,
  enabled: boolean,
): UseGiftCardOrdersResult {
  const navigation = useAppNavigation();
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const isActive = enabled && !!walletId;
  const deviceOrders = giftCardService.deviceOrders(provider);

  const remote = useRetryableLoad(
    () => giftCardService.listOrders(provider, walletId),
    [provider, walletId],
    { empty: [], enabled: isActive && !deviceOrders, logTag: LOG_TAG },
  );

  const [stored, setStored] = useState<GiftCardOrderSummary[] | null>(null);

  const syncStored = useCallback(() => {
    deviceOrders
      ?.sync(walletId)
      .catch(error => logger.error(LOG_TAG, 'Failed to sync stored orders', error));
  }, [deviceOrders, walletId]);

  useEffect(() => {
    if (!isActive || !deviceOrders) {
      setStored([]);
      return;
    }
    setStored(null);
    const subscription = giftCardOrderStorage
      .observeForWallet(walletId, provider)
      .subscribe(records => setStored(toPaidOrderSummaries(records)));
    syncStored();
    return () => subscription.unsubscribe();
  }, [isActive, deviceOrders, walletId, provider, syncStored]);

  const retry = deviceOrders ? syncStored : remote.retry;

  // Refresh on coming back to the screen (e.g. after deleting a card in its details), but not on
  // the first focus: the load above already covers it.
  useEffect(() => {
    let wasBlurred = false;
    const unsubscribeBlur = navigation.addListener('blur', () => {
      wasBlurred = true;
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      if (wasBlurred && isActive) {
        retry();
      }
      wasBlurred = false;
    });
    return () => {
      unsubscribeBlur();
      unsubscribeFocus();
    };
  }, [navigation, retry, isActive]);

  return deviceOrders
    ? { orders: stored ?? [], isLoading: stored === null, error: null, retry }
    : { orders: remote.data, isLoading: remote.isLoading, error: remote.error, retry };
}
