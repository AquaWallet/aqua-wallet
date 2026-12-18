/**
 * Contract for errors that know how to render themselves as a localized,
 * user-facing string via toLocalizedMessage (and optionally
 * toLocalizedDetail). Lets the central dispatcher (useErrorMessage) stay
 * open/closed — a new error type implements this interface instead of
 * growing another `instanceof` branch there.
 */

import type { TFunction } from 'i18next';
import type { Asset } from '../wallet/types';

/**
 * Reactive localization deps an error needs to render itself, supplied by
 * useErrorMessage (which closes over the live `t` + formatter from hooks).
 * Deliberately narrow — `formatCrypto` is the only formatting any self-localizing
 * error needs, so the "default unit, with ticker" choice lives in one place.
 */
export interface ErrorLocalizationContext {
  t: TFunction;
  /** Format a smallest-unit amount of an asset for display (default unit, with ticker). */
  formatCrypto: (amount: number, asset: Asset) => string;
}

export interface LocalizableError {
  toLocalizedMessage(ctx: ErrorLocalizationContext): string;
  /** Raw, copyable technical detail shown beneath the headline (e.g. a provider's API message). */
  toLocalizedDetail?(ctx: ErrorLocalizationContext): string | undefined;
}

/** Runtime guard so the dispatcher can delegate to self-localizing errors. */
export function isLocalizableError(error: unknown): error is LocalizableError {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as Partial<LocalizableError>).toLocalizedMessage === 'function'
  );
}
