/**
 * Swap-provider settings that are NOT hosts. Every host now comes from the
 * Ankara setup config - see `lnSwapHosts.ts` - so nothing here names a provider.
 */

import { getCustomRequestHeader } from '../../../config/ankaraConfig';

const DEFAULT_REFERRAL_ID = 'AQUA';

/**
 * Swap creation runs inside rust-boltz, where no request header can be set,
 * so the Experimental Features secret travels as the referral id instead.
 */
export function getLnSwapReferralId(): string {
  return getCustomRequestHeader() ?? DEFAULT_REFERRAL_ID;
}

export const LN_SWAP_SOCKET_CONFIG = {
  maxReconnectAttempts: 5,
  reconnectDelayMs: 1000,
  reconnectDelayMaxMs: 30000,
  pingIntervalMs: 30000,
} as const;

/** Default amount limits; live values come from the pair endpoints. */
export const LN_SWAP_LIMITS = {
  submarine: {
    minimalBatched: 100,
    minimal: 1000,
    maximal: 25000000, // 0.25 BTC
  },
  reverse: {
    minimal: 1000,
    maximal: 10000000, // 0.1 BTC
  },
} as const;
