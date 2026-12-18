import type { LocalizableError, ErrorLocalizationContext } from '../errors/LocalizableError';

/**
 * Typed GDK error carrying the raw GDK code (or free-text message) so callers can dispatch
 * by type instead of string-matching.
 *
 * - Thrown from many call sites (GdkService, NetworkService, WalletService), not a single
 *   boundary.
 * - `message` mirrors `code` for back-compat with error.message readers.
 */
export class GdkError extends Error implements LocalizableError {
  constructor(readonly code: string) {
    super(code);
    this.name = 'GdkError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t(gdkErrorMessageKey(this.code) ?? 'somethingWentWrongPeriod');
  }

  // Unmapped GDK text can be a server's raw JSON reply, so it goes under Details, never the headline.
  toLocalizedDetail(): string | undefined {
    return gdkErrorMessageKey(this.code) ? undefined : this.code;
  }
}

export const NETWORK_NOT_INITIALIZED = 'Network not initialized';

const GDK_ERROR_PATTERNS: ReadonlyArray<readonly [string, string]> = [
  ['Insufficient funds for fees', 'insufficientBalanceFeeMessage'],
  ['id_insufficient_funds', 'errorInsufficientFunds'],
  ['id_invalid_address', 'errorInvalidRecipientAddress'],
  ['id_invalid_amount', 'errorInvalidAmount'],
  ['id_fee_rate_is_below_minimum', 'errorFeeRateTooLow'],
  ['id_fee_rate_too_low', 'errorFeeRateTooLow'],
  ['Fee change below the dust threshold', 'errorChangeBelowDustThreshold'],
  ['id_send_all_requires_no_change', 'errorSendAllWithChange'],
  ['id_no_utxos_found', 'errorNoUtxosForFeeBump'],
  [NETWORK_NOT_INITIALIZED, 'errorWalletConnectionLost'],
  // Blockstream's Electrum proxy rate limit.
  ['"code":-32002', 'errorNetworkBusy'],
];

export function gdkErrorMessageKey(code: string): string | null {
  return GDK_ERROR_PATTERNS.find(([pattern]) => code.includes(pattern))?.[1] ?? null;
}

export function isInsufficientFundsError(error: unknown): boolean {
  return (
    error instanceof GdkError &&
    (error.code.includes('id_insufficient_funds') ||
      error.code.includes('Insufficient funds for fees'))
  );
}
