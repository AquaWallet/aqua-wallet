import { useCallback } from 'react';
import { useUtils } from '../../utils/useUtils';
import { DisplayUnit } from '../../utils/units';
import type { CurrencyCode } from '../../utils/types';
import type { Asset } from '../../wallet/types';
import { formatTransactionFee } from '../displayUtils';
import type { FiatRateSnapshot } from '../types';

/**
 * Binds a send receipt's fee formatting: the unit and currency the amount was entered in, falling
 * back to the global settings, priced at the snapshot frozen when the user confirmed.
 */
export function useReceiptFee(inputUnit?: DisplayUnit, inputCurrency?: CurrencyCode) {
  const { displayUnit, currency } = useUtils();

  return useCallback(
    (
      feeAmount: number,
      txAsset: Asset,
      feeInAsset: boolean,
      snapshot: FiatRateSnapshot | undefined,
      { approx }: { approx: boolean },
    ) =>
      formatTransactionFee(
        feeAmount,
        txAsset,
        feeInAsset,
        inputUnit ?? displayUnit,
        inputCurrency ?? currency,
        { kind: 'snapshot', snapshot, approx },
      ),
    [inputUnit, inputCurrency, displayUnit, currency],
  );
}
