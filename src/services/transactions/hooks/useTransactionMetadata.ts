import { useState, useEffect, useCallback } from 'react';
import { transactionMetadataStorage } from '../TransactionMetadataStorage';
import type { TransactionMetadata } from '../../database/models/TransactionMetadata';
import type { Asset } from '../../wallet/types';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useTransactionMetadata';

export interface UseTransactionMetadataResult {
  /** Metadata record (null if not found or loading) */
  metadata: TransactionMetadata | null;
  isLoading: boolean;
  /**
   * Pass `asset` to enable find-or-create for old transactions without metadata.
   * Returns false if no metadata exists and no asset provided.
   */
  setNote: (note: string, asset?: Asset) => Promise<boolean>;
}

export function useTransactionMetadata(
  txHash: string | undefined,
  walletId?: string,
): UseTransactionMetadataResult {
  const [metadata, setMetadata] = useState<TransactionMetadata | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!txHash) {
      setMetadata(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const observable = transactionMetadataStorage.observeByTxHash(txHash);
    const subscription = observable.subscribe((results: TransactionMetadata[]) => {
      const match = walletId ? results.find(r => r.walletId === walletId) : results[0];
      setMetadata(match || null);
      setIsLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [txHash, walletId]);

  const setNote = useCallback(
    async (note: string, asset?: Asset): Promise<boolean> => {
      if (!txHash) {
        logger.warn(LOG_TAG, 'Cannot set note: no txHash');
        return false;
      }
      const effectiveWalletId = walletId || metadata?.walletId;
      if (!effectiveWalletId) {
        logger.warn(LOG_TAG, 'Cannot set note: no walletId');
        return false;
      }

      const createContext = asset
        ? {
            assetId: asset.id,
            network: asset.isLiquidNetwork() ? ('liquid' as const) : ('bitcoin' as const),
          }
        : undefined;

      logger.debug(
        LOG_TAG,
        `setNote: txHash=${txHash}, walletId=${effectiveWalletId}, hasMetadata=${!!metadata}, createContext=${JSON.stringify(
          createContext,
        )}`,
      );
      const result = await transactionMetadataStorage.setNote(
        txHash,
        effectiveWalletId,
        note,
        createContext,
      );
      logger.debug(LOG_TAG, `setNote result: ${result}`);
      return result;
    },
    [txHash, walletId, metadata?.walletId],
  );

  return { metadata, isLoading, setNote };
}
