import { useRetryableLoad } from '../../../hooks/useRetryableLoad';
import type { CurrencyCode } from '../../utils/types';
import { giftCardService } from '../GiftCardService';
import type { GiftCardProviderId, GiftCardSummary } from '../types';

const LOG_TAG = 'useGiftCardCatalog';

export interface UseGiftCardCatalogResult {
  products: GiftCardSummary[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
}

/** `country` is '' when the wallet has no region — without one there is nothing to ask the provider for, so no request is made. */
export function useGiftCardCatalog(
  provider: GiftCardProviderId,
  country: string,
  preferredCurrency: CurrencyCode,
): UseGiftCardCatalogResult {
  const {
    data: products,
    isLoading,
    error,
    retry,
  } = useRetryableLoad(
    () => giftCardService.listProducts(provider, country, preferredCurrency),
    [provider, country, preferredCurrency],
    { empty: [], enabled: !!country, logTag: LOG_TAG },
  );

  return { products, isLoading, error, retry };
}
