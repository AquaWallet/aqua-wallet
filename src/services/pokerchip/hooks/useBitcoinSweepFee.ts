import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { feeEstimateService } from '../../fee/FeeEstimateService';
import { useFeeQuote } from '../../fee/hooks/useFeeQuote';
import type { FeeQuoteState } from '../../fee/hooks/useFeeQuote';
import type { ChipBalance } from '../ChipService';
import { sweepFeeQuote } from '../chipSweepFee';

export interface UseBitcoinSweepFeeParams {
  chip: ChipBalance;
  frozen: boolean;
  enabled: boolean;
}

/**
 * Prices a chip sweep with live rates and keeps the quote current as they move. While `frozen` the
 * quote holds still, so the fee the user confirmed is the fee that gets signed.
 */
export function useBitcoinSweepFee({
  chip,
  frozen,
  enabled,
}: UseBitcoinSweepFeeParams): FeeQuoteState {
  const frozenRef = useRef(frozen);
  // The quote reads only these two. Keying the effects on them rather than on `chip` keeps a caller
  // that rebuilds an equal chip on every render from re-quoting in a loop.
  const { amount } = chip;
  const inputCount = chip.utxos.length;

  const fetchQuote = useCallback(async () => {
    const rates = await feeEstimateService.getBitcoinFeeRates();
    return sweepFeeQuote(chip, rates);
  }, [amount, inputCount]);
  const { fee, commitQuote } = useFeeQuote({
    fetchQuote,
    enabled,
    // The subscription can price the quote before this fetch settles; a fetch that settles once
    // frozen must not re-price it.
    acceptsFetchResult: () => !frozenRef.current,
  });

  // A layout effect, so the guard holds from the commit that freezes, ahead of the passive cleanup
  // that unsubscribes.
  useLayoutEffect(() => {
    frozenRef.current = frozen;
  }, [frozen]);

  useEffect(() => {
    if (frozen || !enabled) return;
    return feeEstimateService.subscribe(rates => {
      if (!frozenRef.current) commitQuote(sweepFeeQuote(chip, rates));
    });
  }, [frozen, enabled, amount, inputCount]);

  // A retry re-runs the fetch, which would flip `status` to 'estimating' mid-sweep.
  const retry = useCallback(() => {
    if (!frozenRef.current) fee.retry();
  }, [fee.retry]);

  return { ...fee, retry };
}
