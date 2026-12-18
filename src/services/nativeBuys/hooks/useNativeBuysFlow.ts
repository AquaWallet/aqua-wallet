import { useState, useCallback } from 'react';
import { useAppNavigation, Routes } from '../../../navigation';
import { useAccount } from '../../account/useAccount';
import { logger } from '../../../utils/logger';
import { NativeBuysUnsupportedProviderError } from '../errors';
import { parseRampProvider } from '../types';
import { getProviderHandler } from '../providers';
import type { ProceedContext } from '../providers';
import type { NativeBuysQuote } from '../types';
import type { CurrencyCode } from '../../utils/types';

const LOG_TAG = 'useNativeBuysFlow';

interface UseNativeBuysFlowParams {
  selectedQuote: NativeBuysQuote | null;
  btcAddress: string | null;
  fiatCurrency: CurrencyCode | null;
  fiatAmount: number;
  paymentMethod: string | null;
}

export interface UseNativeBuysFlowResult {
  handleContinue: () => Promise<void>;
  isVerifying: boolean;
  /** Raw verification status when proceed() reports blocked, else null. */
  blockedReason: string | null;
  /** Which leg of a multi-step verification `blockedReason` refers to; unused by providers with a
   * single verification step. */
  blockedDetail: string | null;
  dismissModal: () => void;
  /** Set when handler.proceed() throws (e.g. network failure) — distinct from a 'blocked' result. */
  error: Error | null;
  dismissError: () => void;
}

export function useNativeBuysFlow({
  selectedQuote,
  btcAddress,
  fiatCurrency,
  fiatAmount,
  paymentMethod,
}: UseNativeBuysFlowParams): UseNativeBuysFlowResult {
  const navigation = useAppNavigation();
  const { isAuthenticated } = useAccount();
  const [isVerifying, setIsVerifying] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [blockedDetail, setBlockedDetail] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const handleContinue = useCallback(async () => {
    if (!selectedQuote || !btcAddress || !fiatCurrency) return;

    const provider = parseRampProvider(selectedQuote.provider);
    const handler = provider != null ? getProviderHandler(provider) : null;
    if (!handler || provider == null) {
      logger.warn(LOG_TAG, 'No handler for provider', selectedQuote.provider);
      setError(new NativeBuysUnsupportedProviderError(selectedQuote.provider));
      return;
    }

    if (handler.requiresJan3Auth && !isAuthenticated) {
      // Login pops back to this screen, keeping the amount and provider the user picked.
      navigation.navigate(Routes.JAN3_LOGIN, { returnTo: Routes.NATIVE_BUYS });
      return;
    }

    const ctx: ProceedContext = {
      quote: selectedQuote,
      btcAddress,
      fiatCurrency,
      fiatAmount,
      paymentMethod,
      navigate: ((...args: Parameters<ProceedContext['navigate']>) => {
        if (navigation.isFocused()) navigation.navigate(...args);
      }) as ProceedContext['navigate'],
    };

    setIsVerifying(true);
    setError(null);
    try {
      const result = await handler.proceed(ctx);

      if (result.type === 'blocked') {
        setBlockedReason(result.reason);
        setBlockedDetail(result.detail ?? null);
      }
    } catch (err) {
      logger.error(LOG_TAG, 'Provider proceed failed', err);
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsVerifying(false);
    }
  }, [
    selectedQuote,
    btcAddress,
    fiatCurrency,
    fiatAmount,
    paymentMethod,
    navigation,
    isAuthenticated,
  ]);

  const dismissModal = useCallback(() => {
    setBlockedReason(null);
    setBlockedDetail(null);
  }, []);
  const dismissError = useCallback(() => setError(null), []);

  return {
    handleContinue,
    isVerifying,
    blockedReason,
    blockedDetail,
    dismissModal,
    error,
    dismissError,
  };
}
