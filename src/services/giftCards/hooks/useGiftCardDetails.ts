/**
 * Loads one card from the provider that owns it. Saved cards store only an id,
 * so the details screen always fetches rather than being handed a product.
 */

import { useRetryableLoad } from '../../../hooks/useRetryableLoad';
import type { CurrencyCode } from '../../utils/types';
import { giftCardService } from '../GiftCardService';
import type { GiftCardProduct, GiftCardProviderId } from '../types';

const LOG_TAG = 'useGiftCardDetails';

export interface UseGiftCardDetailsResult {
  product: GiftCardProduct | null;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
}

export function useGiftCardDetails(
  provider: GiftCardProviderId,
  cardId: string,
  preferredCurrency: CurrencyCode,
): UseGiftCardDetailsResult {
  const {
    data: product,
    isLoading,
    error,
    retry,
  } = useRetryableLoad<GiftCardProduct | null>(
    () => giftCardService.getProduct(provider, cardId, preferredCurrency),
    [provider, cardId, preferredCurrency],
    { empty: null, logTag: LOG_TAG },
  );

  return { product, isLoading, error, retry };
}
