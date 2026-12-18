/**
 * For a crypto target pass the *display* asset (Lightning → BTC, not L-BTC).
 */

import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useUtils } from '../utils/useUtils';
import { validationService } from './ValidationService';
import type { AmountCheckReason } from './ValidationService';
import type { AmountFormatTarget, CryptoFormatOptions } from '../utils/format';
import type { CurrencyCode } from '../utils/types';

export type AmountBound = 'min' | 'max';

/** Renders smallest-unit bounds in fiat, for an amount typed in fiat but validated in sats. */
export interface FiatBounds {
  currency: CurrencyCode;
  satoshiToFiat: (amount: number) => number;
}

export interface AmountValidationUiResult {
  isValid: boolean;
  /** Null when valid. */
  reason: AmountCheckReason | null;
  error: string | null;
  balanceOverride: string | undefined;
  /** Formats a bound judged outside this hook (e.g. a server-quoted limit) the same way. */
  formatBound: (limit: number, bound: AmountBound) => string;
}

export interface UseAmountValidationArgs {
  /** Amount — smallest units for a crypto `target`, fiat major units for a fiat `target`. */
  amount: number;
  /** Spendable balance in the same unit as `amount`; omit to skip the funds check. */
  balance?: number;
  /** Minimum bound (`null`/`undefined`/`<= 0` ⇒ none), same unit as `amount`. */
  min?: number | null;
  /** Maximum bound (`null`/`undefined`/`<= 0` ⇒ none), same unit as `amount`. */
  max?: number | null;
  /** How to render the offending bound or balance: crypto (asset) or fiat (no asset). */
  target: AmountFormatTarget;
  /**
   * With a crypto `target`, shows bounds in this fiat currency instead. A minimum rounds up
   * and a maximum down, so typing the figure shown always lands inside the bound.
   */
  fiatBounds?: FiatBounds;
  /** With a crypto `target`, the format of the screen's own balance line, kept when it turns red. */
  balanceFormat?: CryptoFormatOptions;
}

const DEFAULT_BALANCE_FORMAT: CryptoFormatOptions = {
  compactStablecoin: true,
  revealSubCent: true,
};

export function useAmountValidation({
  amount,
  balance,
  min,
  max,
  target,
  fiatBounds,
  balanceFormat = DEFAULT_BALANCE_FORMAT,
}: UseAmountValidationArgs): AmountValidationUiResult {
  const { t } = useTranslation();
  const { format } = useUtils();

  const formatBound = useCallback(
    (limit: number, bound: AmountBound): string =>
      fiatBounds
        ? format.amount(fiatBounds.satoshiToFiat(limit), {
            kind: 'fiat',
            currency: fiatBounds.currency,
            options: { rounding: bound === 'min' ? 'up' : 'down' },
          })
        : format.amount(limit, target),
    [fiatBounds, target, format],
  );

  // The screens' balance line format (display unit, no ticker), kept while typing in fiat too.
  const formatBalance = useCallback(
    (value: number): string =>
      target.kind === 'crypto'
        ? format.crypto(value, target.asset, target.displayUnit, balanceFormat, target.currency)
        : format.amount(value, target),
    [target, format, balanceFormat],
  );

  return useMemo(() => {
    const result = validationService.validateAmount({ amount, balance, min, max });

    if (result.ok) {
      return { isValid: true, reason: null, error: null, balanceOverride: undefined, formatBound };
    }

    switch (result.reason) {
      case 'empty':
        return {
          isValid: false,
          reason: result.reason,
          error: null,
          balanceOverride: undefined,
          formatBound,
        };
      case 'insufficientFunds':
        // Show the figure that was actually judged. Callers pass the spendable balance,
        // which during an in-flight send is lower than the balance the same screen
        // labels — leaving the label alone would reject an amount the user can see.
        return {
          isValid: false,
          reason: result.reason,
          error: t('insufficientFundsTitle'),
          balanceOverride:
            balance === undefined
              ? undefined
              : t('amountInputBalance', { balance: formatBalance(balance) }),
          formatBound,
        };
      case 'belowMinimum':
        return {
          isValid: false,
          reason: result.reason,
          error: t('sendBelowMinimumAmount'),
          balanceOverride: t('sendMinLabel', { amount: formatBound(result.limit, 'min') }),
          formatBound,
        };
      case 'aboveMaximum':
        return {
          isValid: false,
          reason: result.reason,
          error: t('sendExceedsMaxAmount'),
          balanceOverride: t('sendMaxLabel', { amount: formatBound(result.limit, 'max') }),
          formatBound,
        };
      default: {
        const _exhaustive: never = result;
        return _exhaustive;
      }
    }
  }, [amount, balance, min, max, formatBound, formatBalance, t]);
}
