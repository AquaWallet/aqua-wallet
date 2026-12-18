/**
 * Swap warnings — advisory, non-blocking checks surfaced to the user before a swap.
 *
 * Kept separate from `validationService` (which blocks submission): these warnings never prevent a
 * swap, they only inform.
 */

import { SwapType, isPegOrder } from './types';
import type { ServerStatusResult } from './sideswap/SideSwapTypes';

/**
 * DEBUG preview switch. Flip to `true` and reload (Fast Refresh) to force the insufficient-peg-
 * liquidity warning on for any BTC↔L-BTC peg with a positive amount, so the banner can be seen in
 * the app without real SideSwap liquidity being exhausted. Gated by `__DEV__` so it can never
 * affect a release build — keep it `false` in commits.
 */
export const DEBUG_FORCE_PEG_LIQUIDITY_WARNING = __DEV__ && false;

/**
 * True when a peg's gross deliver amount exceeds SideSwap's live peg-wallet liquidity for that
 * direction — meaning the peg still completes but is deferred to ~102 confirmations (~17h).
 *
 * Advisory and fail-open: returns false for non-peg swaps, non-positive amounts, and whenever the
 * matching liquidity is unknown (nullish). Compares the GROSS deliver amount (before fees), in
 * satoshis.
 */
export function hasInsufficientPegLiquidity(args: {
  swapType: SwapType | null;
  deliverAmount: number; // gross, satoshis
  serverStatus: ServerStatusResult | null;
}): boolean {
  const { swapType, deliverAmount, serverStatus } = args;
  if (!isPegOrder(swapType)) {
    return false;
  }
  if (deliverAmount <= 0) {
    return false;
  }
  if (DEBUG_FORCE_PEG_LIQUIDITY_WARNING) {
    return true;
  }
  const liquidity =
    swapType === SwapType.PEG_IN
      ? serverStatus?.PegInWalletBalance
      : serverStatus?.PegOutWalletBalance;
  return liquidity != null && liquidity < deliverAmount;
}
