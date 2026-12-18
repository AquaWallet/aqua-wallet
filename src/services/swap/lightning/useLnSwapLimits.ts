/**
 * Live Lightning swap limits and fees, one direction per hook.
 *
 * Every screen uses one direction, and the two directions have separate hosts
 * of which one may be a placeholder in production: fetching only the direction
 * in use costs the dead host no request, and it can never read as an error on
 * a screen that does not need it.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getLnSwapClient } from './LnSwapClient';
import { LN_SWAP_LIMITS } from './LnSwapConfig';
import {
  LnSwapKind,
  deriveLnSwapFees,
  type LnSwapFeeInfo,
  type LnSwapPairInfo,
  type LnSwapLimits,
} from './LnSwapTypes';
import {
  getLightningSendLimits,
  getLightningReceiveLimits,
  checkLightningSendAmount,
} from '../../lightning/lightningLimits';
import type { LightningSendLimits, LightningReceiveLimits } from '../../lightning/lightningLimits';
import type { LnurlPayParams } from '../../address/types';
import type { Asset } from '../../wallet/types';
import { useUtils } from '../../utils/useUtils';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useLnSwapLimits';

export type { LnSwapLimits, LnSwapFeeInfo } from './LnSwapTypes';

export interface LnPairLimits {
  limits: LnSwapLimits;
  fees: LnSwapFeeInfo;
  isLive: boolean;
}

interface UsePairLimitsResult extends LnPairLimits {
  isLoading: boolean;
  refresh: () => Promise<void>;
}

export interface UseLnSendLimitsResult extends UsePairLimitsResult {
  /** Effective Lightning SEND range (submarine ∩ LNURL), live limits pre-applied. */
  getLightningSendLimits: (lnurl?: LnurlPayParams | null) => LightningSendLimits;
  /** Validates a SEND amount against {@link getLightningSendLimits}; the error is localized. */
  validateLightningSendAmount: (
    amount: number | undefined,
    asset: Asset,
    lnurl?: LnurlPayParams | null,
  ) => { isValid: boolean; error?: string };
}

export interface UseLnReceiveLimitsResult extends UsePairLimitsResult {
  /** Effective Lightning RECEIVE range (reverse), live limits pre-applied. */
  getLightningReceiveLimits: () => LightningReceiveLimits;
}

const DEFAULTS: Record<LnSwapKind, LnPairLimits> = {
  [LnSwapKind.SUBMARINE]: {
    limits: LN_SWAP_LIMITS.submarine,
    fees: deriveLnSwapFees(undefined, LnSwapKind.SUBMARINE),
    isLive: false,
  },
  [LnSwapKind.REVERSE]: {
    limits: LN_SWAP_LIMITS.reverse,
    fees: deriveLnSwapFees(undefined, LnSwapKind.REVERSE),
    isLive: false,
  },
};

/** A pair's limits and fees, or the compiled-in defaults when the host offered none. */
export function pairToLimits(pair: LnSwapPairInfo | null, kind: LnSwapKind): LnPairLimits {
  // A pair without limits is as unusable as an absent one, and the response is
  // an unvalidated cast, so a malformed shape reads as absent too.
  if (!pair?.limits) return DEFAULTS[kind];
  const { minimal, maximal, minimalBatched } = pair.limits;
  return {
    limits: { minimal, maximal, minimalBatched },
    fees: deriveLnSwapFees(pair.fees, kind),
    isLive: true,
  };
}

/** With `enabled` false nothing is fetched and the defaults stand. */
function usePairLimits(kind: LnSwapKind, enabled = true): UsePairLimitsResult {
  const [pair, setPair] = useState<LnPairLimits>(DEFAULTS[kind]);
  const [isLoading, setIsLoading] = useState(enabled);

  const load = useCallback(
    async (fresh: boolean) => {
      setIsLoading(true);
      try {
        setPair(pairToLimits(await getLnSwapClient(kind).getPairInfo({ fresh }), kind));
      } catch (error) {
        // An unconfigured direction is reported where it is used, not here.
        logger.error(LOG_TAG, `Failed to fetch ${kind} limits`, error);
      } finally {
        setIsLoading(false);
      }
    },
    [kind],
  );

  useEffect(() => {
    if (enabled) {
      void load(false);
    }
  }, [enabled, load]);

  const refresh = useCallback(() => load(true), [load]);

  return useMemo(() => ({ ...pair, isLoading, refresh }), [pair, isLoading, refresh]);
}

export function useLnSendLimits(enabled = true): UseLnSendLimitsResult {
  const pair = usePairLimits(LnSwapKind.SUBMARINE, enabled);
  const { t } = useTranslation();
  const { format } = useUtils();
  const { limits } = pair;

  const sendRange = useCallback(
    (lnurl?: LnurlPayParams | null): LightningSendLimits => getLightningSendLimits(limits, lnurl),
    [limits],
  );

  const validateLightningSendAmount = useCallback(
    (
      amount: number | undefined,
      asset: Asset,
      lnurl?: LnurlPayParams | null,
    ): { isValid: boolean; error?: string } => {
      const check = checkLightningSendAmount(amount, limits, lnurl);
      if (check.ok) {
        return { isValid: true };
      }
      switch (check.reason) {
        case 'noAmount':
          return { isValid: false, error: t('invoicesWithoutAmountNotSupported') };
        case 'belowMin':
          return {
            isValid: false,
            error: t('sendLightningBelowMinAmountError', {
              amount: format.crypto(check.limits.minSats, asset, undefined, { withTicker: true }),
            }),
          };
        case 'aboveMax':
          return {
            isValid: false,
            error: t('sendLightningAboveMaxAmountError', {
              amount: format.crypto(check.limits.maxSats, asset, undefined, { withTicker: true }),
            }),
          };
      }
      // Exhaustive: a new LightningAmountReason without a case fails to compile here.
      const _exhaustive: never = check.reason;
      return _exhaustive;
    },
    [limits, t, format],
  );

  return useMemo(
    () => ({ ...pair, getLightningSendLimits: sendRange, validateLightningSendAmount }),
    [pair, sendRange, validateLightningSendAmount],
  );
}

export function useLnReceiveLimits(): UseLnReceiveLimitsResult {
  const pair = usePairLimits(LnSwapKind.REVERSE);
  const { limits } = pair;
  const receiveRange = useCallback(
    (): LightningReceiveLimits => getLightningReceiveLimits(limits),
    [limits],
  );
  return useMemo(
    () => ({ ...pair, getLightningReceiveLimits: receiveRange }),
    [pair, receiveRange],
  );
}
