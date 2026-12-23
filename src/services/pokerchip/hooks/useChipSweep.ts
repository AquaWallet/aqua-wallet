import { useCallback, useRef, useState } from 'react';

import { logger } from '../../../utils/logger';
import { transactionMetadataStorage } from '../../transactions/TransactionMetadataStorage';
import { TransactionMetadataType } from '../../transactions/types';
import { chipService } from '../ChipService';
import type { ChipBalance } from '../ChipService';
import type { ChipKey } from '../chipKey';
import { buildChipSweep } from '../chipSweepBuild';
import type { ChipSweepBuild } from '../chipSweepBuild';
import { EsploraBroadcastRejectedError } from '../../esplora/esploraErrors';
import { ChipSweepFeeRaisedError, ChipSweepInsufficientFeeError } from '../chipErrors';

const LOG_TAG = 'useChipSweep';

export type ChipSweepStatus = 'idle' | 'sweeping' | 'succeeded' | 'failed';

export interface UseChipSweepResult {
  status: ChipSweepStatus;
  /** Unset when success is inferred from the chip's outputs being spent, whose spender is unknown. */
  txid?: string;
  error?: unknown;
  canRetry: boolean;
  sweep: (feeAmount: number) => Promise<void>;
  retry: () => Promise<void>;
  /** Returns a failure to the fee choice, with the key intact. */
  dismissFailure: () => void;
}

export interface UseChipSweepParams {
  chip: ChipBalance;
  key: ChipKey | undefined;
  /** The user's own address, where the swept coins land. */
  destination: string | undefined;
  /** Owner of the destination address; the swept transaction is recorded against it. */
  walletId: string | undefined;
  note?: string;
}

/**
 * Every sweep pays the user's own wallet, so a second signature racing an earlier one cannot lose
 * funds: whichever confirms lands in the wallet. A broadcast failure that is not the node's plain
 * refusal is therefore settled by asking the explorer whether each swept output is spent: all spent
 * means a sweep went through, and anything else returns to the fee choice. A build that fails after
 * an earlier broadcast was attempted is settled the same way, since that sweep may be why it fails.
 */
export function useChipSweep({
  chip,
  key,
  destination,
  walletId,
  note,
}: UseChipSweepParams): UseChipSweepResult {
  const [status, setStatus] = useState<ChipSweepStatus>('idle');
  const [txid, setTxid] = useState<string | undefined>();
  const [error, setError] = useState<unknown>();
  const [canRetry, setCanRetry] = useState(true);
  const lastFeeAmount = useRef<number | undefined>(undefined);
  const broadcastAttempted = useRef(false);
  const inFlight = useRef(false);

  // Recorded before it is sent: when two signatures race, whichever confirms is listed as a chip
  // sweep rather than a plain receive.
  const record = useCallback(
    async (signedTxid: string, owner: string) => {
      try {
        await transactionMetadataStorage.save({
          txHash: signedTxid,
          walletId: owner,
          assetId: chip.asset.id,
          network: chip.chain,
          txType: TransactionMetadataType.CHIP_SWEEP,
          note,
        });
      } catch (err) {
        logger.error(LOG_TAG, 'Could not record the sweep', err);
      }
    },
    [chip.asset.id, chip.chain, note],
  );

  const chipSwept = useCallback(async () => {
    try {
      return await chipService.isChipSwept(chip);
    } catch (error) {
      logger.warn(LOG_TAG, 'Could not re-read the chip', error);
      return false;
    }
  }, [chip]);

  const sweep = useCallback(
    async (feeAmount: number) => {
      if (inFlight.current) {
        logger.info(LOG_TAG, 'A sweep is already running; ignoring another start');
        return;
      }
      if (!key || !destination || !walletId) {
        logger.error(LOG_TAG, 'Sweep started without a key, a destination or a wallet id');
        return;
      }

      const succeed = (sweptTxid: string | undefined) => {
        setTxid(sweptTxid);
        setStatus('succeeded');
      };
      const fail = (err: unknown) => {
        setError(err);
        setStatus('failed');
      };
      const failUnlessSwept = async (err: unknown) => {
        if (broadcastAttempted.current && (await chipSwept())) {
          logger.info(LOG_TAG, 'The swept outputs are spent: a sweep went through');
          succeed(undefined);
          return;
        }
        fail(err);
      };

      inFlight.current = true;
      setStatus('sweeping');
      setError(undefined);
      lastFeeAmount.current = feeAmount;

      try {
        let built: ChipSweepBuild;
        try {
          built = await buildChipSweep({ chip, key, destination, walletId, feeAmount });
        } catch (err) {
          await failUnlessSwept(err);
          return;
        }
        if (built.kind !== 'signed') {
          setCanRetry(false);
          await failUnlessSwept(
            built.kind === 'feeRaised'
              ? new ChipSweepFeeRaisedError()
              : new ChipSweepInsufficientFeeError(),
          );
          return;
        }
        await record(built.txid, walletId);

        broadcastAttempted.current = true;
        try {
          await chipService.broadcast(built.hex, chip.chain);
          logger.info(LOG_TAG, `Chip sweep broadcast: ${built.txid}`);
          succeed(built.txid);
        } catch (err) {
          const refusal = err instanceof EsploraBroadcastRejectedError ? err : undefined;
          if (refusal?.isAlreadyInChain) {
            succeed(built.txid);
            return;
          }
          if (refusal && !refusal.isAlreadySpent) {
            logger.warn(LOG_TAG, 'Node refused the sweep');
            fail(err);
            return;
          }
          logger.warn(LOG_TAG, 'Broadcast failed; asking whether the swept outputs are spent');
          await failUnlessSwept(err);
        }
      } finally {
        inFlight.current = false;
      }
    },
    [key, destination, walletId, chip, record, chipSwept],
  );

  const retry = useCallback(async () => {
    if (canRetry && lastFeeAmount.current !== undefined) await sweep(lastFeeAmount.current);
  }, [canRetry, sweep]);

  const dismissFailure = useCallback(() => {
    setError(undefined);
    setCanRetry(true);
    setStatus(current => (current === 'failed' ? 'idle' : current));
  }, []);

  return { status, txid, error, canRetry, sweep, retry, dismissFailure };
}
