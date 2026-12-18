/**
 * The heart toggle for one card, scoped to the active wallet. Saved state is
 * read reactively from the table, so the icon stays right if the same card is
 * un-saved elsewhere while details is open.
 */

import { useCallback, useEffect, useState } from 'react';
import { logger } from '../../../utils/logger';
import { useApp } from '../../useApp';
import { savedGiftCardStorage } from '../SavedGiftCardStorage';
import type { GiftCardProviderId } from '../types';

const LOG_TAG = 'useGiftCardFavoriteToggle';

export interface UseGiftCardFavoriteToggleResult {
  isSaved: boolean;
  toggle: () => Promise<void>;
}

export function useGiftCardFavoriteToggle(
  provider: GiftCardProviderId,
  cardId: string,
): UseGiftCardFavoriteToggleResult {
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    if (!walletId) {
      setIsSaved(false);
      return;
    }
    const subscription = savedGiftCardStorage
      .observe({ walletId, provider, cardId })
      .subscribe(rows => setIsSaved(rows.length > 0));

    return () => subscription.unsubscribe();
  }, [walletId, provider, cardId]);

  const toggle = useCallback(async () => {
    if (!walletId) {
      return;
    }
    const key = { walletId, provider, cardId };
    try {
      if (isSaved) {
        await savedGiftCardStorage.remove(key);
      } else {
        await savedGiftCardStorage.save(key);
      }
    } catch (error) {
      logger.error(LOG_TAG, `Failed to toggle saved card ${cardId}`, error);
    }
  }, [walletId, provider, cardId, isSaved]);

  return { isSaved, toggle };
}
