import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { logger } from '../../../utils/logger';
import { applyFeeChoice, reconcileChoice } from '../sendFee';
import type { FeeChoice, SendFeeOption, SendFeeQuote, SendFeeQuoteError } from '../sendFee';

const LOG_TAG = 'useFeeQuote';

export interface FeeQuoteState {
  status: 'idle' | 'estimating' | 'ready';
  quote: SendFeeQuote | null;
  /** quote.error, or the rejection when the quote function itself threw. Derived, never stored twice. */
  error: SendFeeQuoteError | null;
  feeChoice: FeeChoice | null;
  selectedFee: SendFeeOption | null;
  /** A payable option is selected and the quote has settled — the gate every send slider uses. */
  canSend: boolean;
  selectFeeChoice: (choice: FeeChoice) => void;
  retry: () => void;
}

export interface UseFeeQuoteParams {
  /** Re-runs whenever its identity changes, so memoize it on the quote's inputs. */
  fetchQuote: () => Promise<SendFeeQuote>;
  enabled: boolean;
  /** Captured when the fetch starts, so it should read refs, not state. */
  acceptsFetchResult?: () => boolean;
}

export interface UseFeeQuoteResult {
  fee: FeeQuoteState;
  commitQuote: (next: SendFeeQuote) => void;
  currentGeneration: () => number;
}

export function useFeeQuote({
  fetchQuote,
  enabled,
  acceptsFetchResult = () => true,
}: UseFeeQuoteParams): UseFeeQuoteResult {
  const [status, setStatus] = useState<FeeQuoteState['status']>(enabled ? 'estimating' : 'idle');
  const [quote, setQuote] = useState<SendFeeQuote | null>(null);
  const [rejection, setRejection] = useState<SendFeeQuoteError | null>(null);
  const [feeChoice, setFeeChoice] = useState<FeeChoice | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Latest-wins guard: any newer run (or unmount) discards an in-flight quote.
  const generationRef = useRef(0);

  const commitQuote = useCallback((next: SendFeeQuote) => {
    setQuote(next);
    setFeeChoice(current => reconcileChoice(next, current));
    setRejection(null);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      setQuote(null);
      setFeeChoice(null);
      setRejection(null);
      return;
    }
    const generation = ++generationRef.current;
    const mayApply = () => generationRef.current === generation && acceptsFetchResult();
    setStatus('estimating');
    setRejection(null);
    (async () => {
      try {
        const next = await fetchQuote();
        if (mayApply()) commitQuote(next);
      } catch (cause) {
        if (!mayApply()) return;
        logger.error(LOG_TAG, 'Fee quote failed:', cause);
        setQuote(null);
        setFeeChoice(null);
        setRejection({ kind: 'estimateFailed', cause });
      } finally {
        if (generationRef.current === generation) setStatus('ready');
      }
    })();
    return () => {
      generationRef.current++;
    };
  }, [fetchQuote, enabled, attempt]);

  const error = quote?.error ?? rejection;
  const selectedFee = useMemo(
    () => (quote && feeChoice ? applyFeeChoice(quote, feeChoice) : null),
    [quote, feeChoice],
  );
  const selectFeeChoice = useCallback((next: FeeChoice) => setFeeChoice(next), []);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const currentGeneration = useCallback(() => generationRef.current, []);

  return {
    fee: {
      status,
      quote,
      error,
      feeChoice,
      selectedFee,
      canSend: status === 'ready' && selectedFee?.isEnabled === true,
      selectFeeChoice,
      retry,
    },
    commitQuote,
    currentGeneration,
  };
}
