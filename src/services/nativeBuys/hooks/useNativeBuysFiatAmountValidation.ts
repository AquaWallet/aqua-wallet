import { useMemo } from 'react';
import { useAmountValidation } from '../../validation/useAmountValidation';
import { CurrencyCode } from '../../utils/types';
import type { NativeBuysQuote } from '../types';
import { getDefaultPaymentMethod, getPaymentMethodBounds } from '../paymentMethodUtils';

export interface UseNativeBuysFiatAmountValidationParams {
  /** Fiat amount in major units. */
  amount: number;
  fiatCurrency: CurrencyCode | null;
  quote: NativeBuysQuote | null;
  /**
   * Selected payment method. When null/undefined, falls back to the quote's default
   * (first method) — used on the amount step before a method is chosen.
   */
  paymentMethod?: string | null;
}

export interface UseNativeBuysFiatAmountValidationResult {
  isValid: boolean;
  /** Prefer limit label (min/max), else the validation error string. */
  amountBoundMessage: string | null;
}

/**
 * Shared fiat min/max validation for native buys amount + provider selection steps.
 */
export function useNativeBuysFiatAmountValidation({
  amount,
  fiatCurrency,
  quote,
  paymentMethod,
}: UseNativeBuysFiatAmountValidationParams): UseNativeBuysFiatAmountValidationResult {
  const method = paymentMethod ?? getDefaultPaymentMethod(quote);
  const { min, max } = getPaymentMethodBounds(quote, method);

  const target = useMemo(
    () => ({
      kind: 'fiat' as const,
      currency: fiatCurrency ?? CurrencyCode.USD,
    }),
    [fiatCurrency],
  );

  const { isValid, error, balanceOverride } = useAmountValidation({
    amount,
    min,
    max,
    target,
  });

  return {
    isValid,
    amountBoundMessage: balanceOverride ?? error,
  };
}
