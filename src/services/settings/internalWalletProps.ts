/**
 * `wallet_settings` rows that are bookkeeping, not settings. They map to no
 * WalletSettings field and are skipped when settings are read.
 */

/** Next unused swap-key derivation index for a wallet; see `allocateLnSwapKeyIndex`. */
export const SWAP_KEY_NEXT_INDEX = 'swapKey_nextIndex';

/** In-progress Noviuz pix session, so a closed app can confirm it again. */
export const EULEN_KYC_SESSION_PROP = 'eulenKycSession';

/** This identity is already verified on another JAN3 account. */
export const EULEN_KYC_IDENTITY_CONFLICT_PROP = 'eulenKycIdentityConflict';

/** Net, gross and fee captured when a deposit was quoted. Ankara stores only the gross. */
export const EULEN_DEPOSIT_QUOTES_PROP = 'eulenDepositQuotes';

export const INTERNAL_WALLET_PROPS: ReadonlySet<string> = new Set([
  SWAP_KEY_NEXT_INDEX,
  EULEN_KYC_SESSION_PROP,
  EULEN_KYC_IDENTITY_CONFLICT_PROP,
  EULEN_DEPOSIT_QUOTES_PROP,
]);
