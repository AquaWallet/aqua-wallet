import { useCallback, useEffect, useState } from 'react';

import { logger } from '../../../utils/logger';
import { useFirstLwkSync } from '../../lwk/useFirstLwkSync';
import { useLwk } from '../../lwk/useLwk';
import { AssetLiquidId } from '../../wallet/types';
import type { ChipBalance } from '../ChipService';
import type { ChipKey } from '../chipKey';
import { sweepFeeState } from '../chipSweepFee';
import type { ChipSweepFeeProblem, ChipSweepFeeState } from '../chipSweepFee';
import { buildLiquidSweep } from '../liquidSweep';

const LOG_TAG = 'useLiquidSweepFee';

interface LiquidQuote {
  status: ChipSweepFeeState['status'];
  feeAmount?: number;
  problem?: ChipSweepFeeProblem;
}

const ESTIMATING: LiquidQuote = { status: 'estimating' };
const SYNCING: LiquidQuote = { status: 'estimating', problem: { kind: 'syncing' } };
const SHORT_OF_FEE_FUNDS: LiquidQuote = { status: 'ready', problem: { kind: 'insufficientFee' } };
const failed = (cause: unknown): LiquidQuote => ({
  status: 'ready',
  problem: { kind: 'estimateFailed', cause },
});

export interface UseLiquidSweepFeeParams {
  chip: ChipBalance;
  key: ChipKey | undefined;
  destination: string | undefined;
  walletId: string | undefined;
  frozen: boolean;
  enabled: boolean;
}

/**
 * LWK knows the exact fee only once it has built the sweep, and that build also signs: each quote
 * is a dry build whose signed transaction is thrown away, never broadcast or recorded. It waits in
 * LWK's queue ahead of the real sweep, so a sync that leaves the wallet's L-BTC where it was does
 * not quote again. The last fee stays on screen during a new quote, since `buildChipSweep` refuses
 * a sweep that costs more.
 */
export function useLiquidSweepFee({
  chip,
  key,
  destination,
  walletId,
  frozen,
  enabled,
}: UseLiquidSweepFeeParams): ChipSweepFeeState {
  const { walletState } = useLwk();
  const firstSync = useFirstLwkSync(enabled && !frozen);
  const [built, setBuilt] = useState<LiquidQuote>(ESTIMATING);
  const [attempt, setAttempt] = useState(0);

  const awaitingFirstSync = firstSync.awaiting;
  const lbtcBalance = walletState?.balance?.get(AssetLiquidId.LBTC);
  // Keyed on the chip's fields rather than the object, so a caller that rebuilds an equal chip on
  // every render does not quote in a loop.
  const { address, amount } = chip;
  const inputCount = chip.utxos.length;

  useEffect(() => {
    if (!enabled || frozen || awaitingFirstSync || !key || !destination || !walletId) return;

    let cancelled = false;
    setBuilt(last => (last.feeAmount !== undefined ? last : ESTIMATING));
    buildLiquidSweep({ key, utxos: chip.utxos, destination, walletId }).then(
      build => {
        if (cancelled) return;
        setBuilt(
          build.kind === 'signed' ? { status: 'ready', feeAmount: build.fee } : SHORT_OF_FEE_FUNDS,
        );
      },
      (cause: unknown) => {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Sweep fee quote failed:', cause);
        setBuilt(failed(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    frozen,
    address,
    amount,
    inputCount,
    key,
    destination,
    walletId,
    awaitingFirstSync,
    lbtcBalance,
    attempt,
  ]);

  const retryFirstSync = firstSync.retry;
  const retry = useCallback(() => {
    setAttempt(n => n + 1);
    retryFirstSync();
  }, [retryFirstSync]);

  const { status, feeAmount, problem } = frozen
    ? built
    : !enabled
    ? ESTIMATING
    : awaitingFirstSync
    ? firstSync.failure
      ? failed(firstSync.failure.cause)
      : SYNCING
    : key && destination && walletId
    ? built
    : ESTIMATING;

  return sweepFeeState(chip, { status, feeAmount, problem, retry, choice: undefined });
}
