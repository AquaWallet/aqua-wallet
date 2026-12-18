/**
 * Async flow behind "Use All Funds".
 *
 * - BTC/L-BTC: estimates the sweep fee with a real GDK create_transaction
 *   (is_greedy), then delegates to `computeSendMaxAmount` (sendMax.ts) — GDK's
 *   resolved greedy output when available, else `balance − fee`.
 * - Other Liquid assets (L-USDt, DePix, …): the max is simply the spendable balance —
 *   the network fee is paid in L-BTC, or (L-USDt only) deducted from the recipient by
 *   the Taxi build, so there is nothing to estimate.
 * - The eventual broadcast is greedy, so this estimate only affects what the user
 *   sees. The button is hidden for Lightning and cross-chain.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Asset, useWallet, useFeeEstimate, defaultSendFeeRate } from '../../services';
import type {
  LocalizableError,
  ErrorLocalizationContext,
} from '../../services/errors/LocalizableError';
import { logger } from '../../utils/logger';
import { getOnChainDustMinimum } from '../../services/wallet/dustLimits';
import { computeSendMaxAmount, type SendMaxResult } from './sendMax';

const LOG_TAG = 'useSendMax';

/** Send Max fee estimate came back non-positive — surfaced to the user as a toast. */
export class SendMaxEstimateError extends Error implements LocalizableError {
  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('feeEstimationFailed');
  }
  toLocalizedDetail(): string {
    return this.message;
  }
}

export interface UseSendMaxOptions {
  asset: Asset;
  /** Recipient address — required to build the on-chain fee-estimate tx. */
  address?: string;
  balance: number;
  /** Sat/vB to estimate at. Defaults to the send flow's own; pegs pass their broadcast rate. */
  feeRate?: number;
  /**
   * Size the sweep against one of our own addresses when the caller has none — a peg address
   * only exists once the order does. Cached per asset: each derivation consumes gap-limit space.
   */
  deriveOwnAddress?: boolean;
}

export interface UseSendMaxResult {
  /**
   * Compute the max sendable amount. Resolves null when superseded (manual
   * input, a newer request, unmount). Rejects when the fee estimate fails —
   * it never silently falls back to the full balance.
   */
  requestSendMax: () => Promise<SendMaxResult | null>;
  /** Call on manual input. */
  invalidateSendMax: () => void;
  isEstimating: boolean;
}

export function useSendMax(options: UseSendMaxOptions): UseSendMaxResult {
  const { asset, address, balance, feeRate: feeRateOverride, deriveOwnAddress } = options;

  const { estimateFee, getReceiveAddress } = useWallet();
  const { bitcoinRates } = useFeeEstimate();
  const [isEstimating, setIsEstimating] = useState(false);

  // Latest-wins guard: any bump discards in-flight estimates.
  const generationRef = useRef(0);
  // Generation of the most recently *started* estimate — so a superseded
  // request still clears the spinner unless a newer estimate took over.
  const activeEstimateRef = useRef(0);
  const ownAddressesRef = useRef(new Map<string, string>());

  useEffect(() => {
    return () => {
      generationRef.current++;
    };
  }, []);

  const invalidateSendMax = useCallback(() => {
    generationRef.current++;
  }, []);

  const resolveRecipient = useCallback(async (): Promise<string | undefined> => {
    if (address) return address;
    if (!deriveOwnAddress) return undefined;

    const cached = ownAddressesRef.current.get(asset.id);
    if (cached) return cached;

    const derived = (await getReceiveAddress(asset.id))?.address;
    if (!derived) return undefined;
    ownAddressesRef.current.set(asset.id, derived);
    return derived;
  }, [address, deriveOwnAddress, asset.id, getReceiveAddress]);

  const requestSendMax = useCallback(async (): Promise<SendMaxResult | null> => {
    const generation = ++generationRef.current;

    // Non-policy assets pay the network fee in L-BTC, or (L-USDt) via Taxi where the
    // build deducts it from the recipient — nothing to estimate, and a GDK estimate
    // would fail outright on a wallet with no L-BTC, exactly the wallet Taxi serves.
    if (!asset.isBTC() && !asset.isLBTC()) {
      return computeSendMaxAmount({
        balance,
        networkFee: 0,
        min: getOnChainDustMinimum(asset),
      });
    }

    const feeRate = feeRateOverride ?? defaultSendFeeRate(asset, bitcoinRates);

    setIsEstimating(true);
    activeEstimateRef.current = generation;
    try {
      const recipient = await resolveRecipient();
      if (generationRef.current !== generation) return null;
      if (!recipient) {
        logger.error(LOG_TAG, 'Send Max requested without a recipient address');
        throw new SendMaxEstimateError('No recipient address to size the sweep against');
      }

      const { fee, sendAmount } = await estimateFee({
        address: recipient,
        amount: balance,
        assetId: asset.id,
        feeRate,
        sendAll: true,
      });
      if (generationRef.current !== generation) return null;
      if (fee <= 0) {
        // Never fall back to the full balance — a bogus estimate must fail
        // loudly or the sweep displays the pre-fee amount again.
        throw new SendMaxEstimateError(`Invalid send-max fee estimate: ${fee}`);
      }
      return computeSendMaxAmount({
        balance,
        networkFee: fee,
        min: getOnChainDustMinimum(asset),
        resolvedAmount: sendAmount,
      });
    } catch (error) {
      if (generationRef.current !== generation) return null; // superseded — swallow
      throw error;
    } finally {
      if (activeEstimateRef.current === generation) {
        setIsEstimating(false);
      }
    }
  }, [asset, balance, bitcoinRates, estimateFee, feeRateOverride, resolveRecipient]);

  return { requestSendMax, invalidateSendMax, isEstimating };
}
