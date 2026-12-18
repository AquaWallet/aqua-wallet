/**
 * Single dispatcher for turning caught errors into user-facing text.
 *
 * - Errors implementing LocalizableError render themselves; everything else falls back to
 *   `.message`, then a generic translated string.
 * - Components should always go through here rather than mapping error types or branching on
 *   `instanceof` locally.
 */

import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useUtils } from '../utils/useUtils';
import { isLocalizableError } from './LocalizableError';
import type { Asset } from '../wallet/types';

/** Headline plus optional copyable detail, the shape a failure sheet renders. */
export interface ErrorSheetContent {
  message: string;
  detail?: string;
}

export interface UseErrorMessageResult {
  formatError: (error: unknown) => string;
  /**
   * Raw, copyable technical detail for a caught error (e.g. a provider's API
   * message), shown beneath the localized headline. `undefined` when there is no
   * extra detail.
   */
  formatErrorDetail: (error: unknown) => string | undefined;
  /**
   * Headline with the raw provider detail appended in parentheses, for single-slot
   * UIs that have no separate/expandable detail surface (e.g. cross-chain screens).
   */
  formatErrorWithDetail: (error: unknown) => string;
  /**
   * For a sheet with a headline and an expandable Details section. An error that
   * localizes itself speaks in the headline; any other error keeps the generic
   * headline and its raw text goes under Details, where a user can copy it.
   */
  formatErrorSheet: (error: unknown) => ErrorSheetContent;
}

export function useErrorMessage(): UseErrorMessageResult {
  const { t } = useTranslation();
  const { format } = useUtils();

  // Single place the error domain formats amounts: default unit, with ticker.
  const formatCrypto = useCallback(
    (amount: number, asset: Asset): string =>
      format.crypto(amount, asset, undefined, { withTicker: true }),
    [format],
  );

  const formatError = useCallback(
    (error: unknown): string => {
      if (isLocalizableError(error)) {
        return error.toLocalizedMessage({ t, formatCrypto });
      }
      // Errors we don't own (3rd-party libs, runtime) can't self-localize.
      return error instanceof Error && error.message ? error.message : t('somethingWentWrong');
    },
    [t, formatCrypto],
  );

  const formatErrorDetail = useCallback(
    (error: unknown): string | undefined =>
      isLocalizableError(error) ? error.toLocalizedDetail?.({ t, formatCrypto }) : undefined,
    [t, formatCrypto],
  );

  const formatErrorWithDetail = useCallback(
    (error: unknown): string => {
      const message = formatError(error);
      const detail = formatErrorDetail(error);
      return detail ? `${message} (${detail})` : message;
    },
    [formatError, formatErrorDetail],
  );

  const formatErrorSheet = useCallback(
    (error: unknown): ErrorSheetContent =>
      isLocalizableError(error)
        ? { message: formatError(error), detail: formatErrorDetail(error) }
        : {
            message: t('somethingWentWrongPeriod'),
            detail: error instanceof Error && error.message ? error.message : undefined,
          },
    [t, formatError, formatErrorDetail],
  );

  return useMemo(
    () => ({ formatError, formatErrorDetail, formatErrorWithDetail, formatErrorSheet }),
    [formatError, formatErrorDetail, formatErrorWithDetail, formatErrorSheet],
  );
}
