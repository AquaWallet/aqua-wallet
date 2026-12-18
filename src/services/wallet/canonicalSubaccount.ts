import type { GdkSubaccount } from '../gdk/models/GdkConfig';

export type WatchOnlyNetwork = 'bitcoin' | 'liquid';

/**
 * AQUA's canonical subaccount types per network.
 * - Bitcoin uses Native SegWit (p2wpkh) — gives `bc1q...` addresses
 * - Liquid uses Nested SegWit (p2sh-p2wpkh) — gives `VJL.../Gq...` addresses
 */
export const BITCOIN_SUBACCOUNT_TYPE = 'p2wpkh';
export const LIQUID_SUBACCOUNT_TYPE = 'p2sh-p2wpkh';

// No "first subaccount" fallback: on Bitcoin that would hand out the BIP49 account.
export function selectCanonicalSubaccount(
  network: WatchOnlyNetwork,
  subaccounts: GdkSubaccount[],
): GdkSubaccount | undefined {
  const type = network === 'bitcoin' ? BITCOIN_SUBACCOUNT_TYPE : LIQUID_SUBACCOUNT_TYPE;
  return subaccounts.find(subaccount => subaccount.type === type);
}
