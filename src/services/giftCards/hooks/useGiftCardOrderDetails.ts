import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../useApp';
import { giftCardOrderStorage, toStoredOrderDetails } from '../GiftCardOrderStorage';
import { giftCardService } from '../GiftCardService';
import type { GiftCardOrderDetails, GiftCardProviderId } from '../types';

export interface UseGiftCardOrderDetailsResult {
  /** Null while loading and when the order doesn't exist (e.g. just deleted). */
  order: GiftCardOrderDetails | null;
  /** True until the first read lands, so a stored order never flashes "not found". */
  isLoading: boolean;
  deleteOrder: () => Promise<void>;
}

/** Follows the stored row, so a code the poller stores shows up while the screen is open. */
export function useGiftCardOrderDetails(
  provider: GiftCardProviderId,
  orderId: string,
): UseGiftCardOrderDetailsResult {
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const [order, setOrder] = useState<GiftCardOrderDetails | null | undefined>(undefined);

  // A new object per render would resubscribe every time.
  const key = useMemo(() => ({ walletId, provider, orderId }), [walletId, provider, orderId]);

  useEffect(() => {
    if (!walletId) {
      setOrder(null);
      return;
    }
    setOrder(undefined);
    const subscription = giftCardOrderStorage.observe(key).subscribe(record => {
      const details = record ? toStoredOrderDetails(record) : null;
      setOrder(details && { ...details, imageCrop: giftCardService.imageCrop(provider) });
    });
    return () => subscription.unsubscribe();
  }, [walletId, key, provider]);

  const deleteOrder = useCallback(() => giftCardOrderStorage.remove(key), [key]);

  return { order: order ?? null, isLoading: order === undefined, deleteOrder };
}
