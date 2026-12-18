import { useTranslation } from 'react-i18next';
import { formatGiftCardAmount, validateGiftCardAmount } from '../giftCardAmounts';
import type { GiftCardProduct } from '../types';

export interface GiftCardAmountValidationResult {
  isValid: boolean;
  /** Copy for the hint and the CTA; null when there is nothing to tell the user. */
  error: string | null;
}

/** Gift-card counterpart of useAmountValidation: bounds render in the card's own currency. */
export function useGiftCardAmountValidation(
  product: GiftCardProduct | null,
  amount: number | null,
): GiftCardAmountValidationResult {
  const { t } = useTranslation();

  if (!product) {
    return { isValid: false, error: null };
  }
  const result = validateGiftCardAmount(product, amount);
  if (result.ok) {
    return { isValid: true, error: null };
  }
  switch (result.reason) {
    case 'belowMinimum':
      return {
        isValid: false,
        error: t('receiveAmountMinimumIs', { amount: formatGiftCardAmount(result.limit, product) }),
      };
    case 'aboveMaximum':
      return {
        isValid: false,
        error: t('receiveAmountMaximumIs', { amount: formatGiftCardAmount(result.limit, product) }),
      };
    case 'offStep':
      return {
        isValid: false,
        error: t('giftCardAmountStep', { amount: formatGiftCardAmount(result.limit, product) }),
      };
    default:
      return { isValid: false, error: null };
  }
}
