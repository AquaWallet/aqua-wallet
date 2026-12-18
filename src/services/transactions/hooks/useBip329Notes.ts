import { useCallback } from 'react';
import { useApp } from '../../useApp';
import { useWallet } from '../../wallet/hooks/useWallet';
import { transactionMetadataStorage } from '../TransactionMetadataStorage';
import type { AssetId } from '../../wallet/types';
import type { TransactionNetwork } from '../types';

export interface Bip329NoteEntry {
  txHash: string;
  note: string;
}

export interface UseBip329NotesResult {
  hasNotes: () => Promise<boolean>;
  getExportEntries: () => Promise<Bip329NoteEntry[]>;
  /**
   * Apply one imported label: updates existing metadata, or finds the
   * transaction on a cached network list (Liquid first, then Bitcoin) and
   * creates metadata for it. Returns true if the note was applied.
   */
  importLabel: (txHash: string, note: string) => Promise<boolean>;
}

export function useBip329Notes(): UseBip329NotesResult {
  const { currentWallet } = useApp();
  const { assets, getTransactions } = useWallet();
  const walletId = currentWallet?.id ?? '';

  const hasNotes = useCallback(async (): Promise<boolean> => {
    if (!walletId) return false;
    return transactionMetadataStorage.hasNotes(walletId);
  }, [walletId]);

  const getExportEntries = useCallback(async (): Promise<Bip329NoteEntry[]> => {
    if (!walletId) return [];
    const rows = await transactionMetadataStorage.getAllWithNotes(walletId);
    const entries: Bip329NoteEntry[] = [];
    for (const row of rows) {
      if (row.note) entries.push({ txHash: row.txHash, note: row.note });
    }
    return entries;
  }, [walletId]);

  // Liquid assets first, then Bitcoin.
  const findTransactionAsset = useCallback(
    (txHash: string): { assetId: AssetId; network: TransactionNetwork } | null => {
      const orderedAssets = [
        ...assets.filter(a => a.isLiquidNetwork()),
        ...assets.filter(a => !a.isLiquidNetwork()),
      ];
      for (const asset of orderedAssets) {
        if (getTransactions(asset).some(tx => tx.txhash === txHash)) {
          return { assetId: asset.id, network: asset.isLiquidNetwork() ? 'liquid' : 'bitcoin' };
        }
      }
      return null;
    },
    [assets, getTransactions],
  );

  const importLabel = useCallback(
    async (txHash: string, note: string): Promise<boolean> => {
      if (!walletId) return false;

      const existing = await transactionMetadataStorage.getByTxHash(txHash, walletId);
      if (existing) return transactionMetadataStorage.setNote(txHash, walletId, note);

      const found = findTransactionAsset(txHash);
      if (!found) return false;
      return transactionMetadataStorage.setNote(txHash, walletId, note, found);
    },
    [walletId, findTransactionAsset],
  );

  return { hasNotes, getExportEntries, importLabel };
}
