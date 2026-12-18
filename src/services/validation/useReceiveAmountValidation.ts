/**
 * Reactive counterpart to `useAmountValidation` — Receive's copy, with no balance check.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useUtils } from '../utils/useUtils';
import { validationService } from './ValidationService';
import type { Asset } from '../wallet/types';
import type { DisplayUnit } from '../utils/units';

export interface UseReceiveAmountValidationArgs {
  amount: number;
  asset: Asset;
  displayUnit: DisplayUnit;
  minAmount?: number;
  maxAmount?: number;
  hasLimits: boolean;
}

export function useReceiveAmountValidation({
  amount,
  asset,
  displayUnit,
  minAmount,
  maxAmount,
  hasLimits,
}: UseReceiveAmountValidationArgs): string | null {
  const { t } = useTranslation();
  const { format } = useUtils();

  return useMemo(() => {
    if (!hasLimits) return null;
    const result = validationService.validateAmount({ amount, min: minAmount, max: maxAmount });
    if (result.ok) return null;
    if (result.reason === 'belowMinimum') {
      return t('receiveAmountMinimumIs', {
        amount: format.crypto(result.limit, asset, displayUnit, { withTicker: true }),
      });
    }
    if (result.reason === 'aboveMaximum') {
      return t('receiveAmountMaximumIs', {
        amount: format.crypto(result.limit, asset, displayUnit, { withTicker: true }),
      });
    }
    return null; // empty → not an error
  }, [amount, asset, displayUnit, minAmount, maxAmount, hasLimits, format, t]);
}
