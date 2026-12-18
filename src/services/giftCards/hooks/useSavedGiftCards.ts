import { useEffect, useState } from 'react';
import type { SavedGiftCard } from '../../database/models/SavedGiftCard';
import { useApp } from '../../useApp';
import type { GiftCardProviderId } from '../types';
import { savedGiftCardStorage } from '../SavedGiftCardStorage';

export interface UseSavedGiftCardsResult {
  cards: SavedGiftCard[];
  /** True until the first emit, so an existing list never flashes the empty state. */
  isLoading: boolean;
}

export function useSavedGiftCards(provider: GiftCardProviderId): UseSavedGiftCardsResult {
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const [cards, setCards] = useState<SavedGiftCard[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!walletId) {
      setCards([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const subscription = savedGiftCardStorage
      .observeForWallet(walletId, provider)
      .subscribe(observed => {
        setCards(observed);
        setIsLoading(false);
      });

    return () => subscription.unsubscribe();
  }, [walletId, provider]);

  return { cards, isLoading };
}
