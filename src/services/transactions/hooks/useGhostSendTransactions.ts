/**
 * Placeholder "ghost" rows for sends just broadcast but not yet indexed by GDK.
 *
 * - Ghost sends are read from walletService's in-memory list and re-read on every
 *   WalletEvent.TRANSACTIONS_UPDATED (both adding a ghost and reconciling it against
 *   newly-fetched transactions emit that event)
 * - A row disappears once its txHash shows up in the real transaction list or
 *   GHOST_SEND_WINDOW_MS has elapsed since broadcast — useGhostExpiry re-renders
 *   exactly when that window closes
 */
import { useState, useEffect, useMemo } from 'react';
import { Asset, WalletEvent } from '../../wallet/types';
import { walletService, GHOST_SEND_WINDOW_MS, type GhostSend } from '../../wallet/WalletService';
import { useGhostExpiry } from './useGhostExpiry';
import { DisplayUnit } from '../../utils/units';
import type { ExchangeRateData } from '../../price/exchangeTypes';
import { buildGhostSendTransaction } from '../buildGhostSendTransaction';
import { parseTxHashKey } from '../displayUtils';
import type { Transaction } from '../types';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'GhostSend';

export function useGhostSendTransactions(
  asset: Asset,
  txHashKey: string,
  displayUnit: DisplayUnit,
  rate: ExchangeRateData | null,
): Transaction[] {
  const isUnknown = asset.isUnknown();
  const [ghostSends, setGhostSends] = useState<GhostSend[]>(() =>
    isUnknown ? [] : walletService.getGhostSends(asset.id),
  );

  // Re-read on every wallet update — add and reconcile both emit this event
  useEffect(() => {
    if (isUnknown) return;
    const update = () => setGhostSends(walletService.getGhostSends(asset.id));
    update();
    walletService.on(WalletEvent.TRANSACTIONS_UPDATED, update);
    return () => {
      walletService.off(WalletEvent.TRANSACTIONS_UPDATED, update);
    };
  }, [asset.id, isUnknown]);

  const realTxHashes = useMemo(() => parseTxHashKey(txHashKey), [txHashKey]);

  // Re-render at the earliest ghost expiry so stale ghosts drop while mounted
  const now = useGhostExpiry(ghostSends.map(p => p.timestamp + GHOST_SEND_WINDOW_MS));

  return useMemo(() => {
    if (ghostSends.length === 0) return [];

    const rows = ghostSends
      .filter(p => !realTxHashes.has(p.txHash) && now - p.timestamp < GHOST_SEND_WINDOW_MS)
      .map(p =>
        buildGhostSendTransaction({
          txHash: p.txHash,
          asset,
          recipientAmount: p.amount,
          address: p.address,
          feeAmount: p.feeAmount,
          isTaxiFee: p.isTaxiFee,
          timestamp: p.timestamp,
          displayUnit,
          rate,
          fiatRateSnapshot: p.fiatRateSnapshot,
          orderId: p.orderId,
        }),
      );

    if (rows.length > 0) {
      logger.log(LOG_TAG, `${asset.ticker}: ${rows.length} ghost sending row(s)`);
    }
    return rows;
  }, [ghostSends, realTxHashes, now, asset, displayUnit, rate]);
}
