/**
 * `wallet_settings` rows that are bookkeeping, not settings. They map to no
 * WalletSettings field and are skipped when settings are read.
 */

/** Next unused swap-key derivation index for a wallet; see `allocateLnSwapKeyIndex`. */
export const SWAP_KEY_NEXT_INDEX = 'swapKey_nextIndex';

export const INTERNAL_WALLET_PROPS: ReadonlySet<string> = new Set([SWAP_KEY_NEXT_INDEX]);
