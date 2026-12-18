/**
 * Fetches each network's canonical watch-only subaccount from GDK and formats it
 * for external re-import: Bitcoin as a zpub-style extended pubkey, Liquid as
 * receive + change core descriptors joined by a newline.
 */

import { useCallback, useEffect, useState } from 'react';
import { appService } from '../../appService';
import { logger } from '../../../utils/logger';
import type { GdkSubaccount } from '../../gdk/models/GdkConfig';
import { selectCanonicalSubaccount, type WatchOnlyNetwork } from '../canonicalSubaccount';

export type { WatchOnlyNetwork };

const LOG_TAG = 'WatchOnlyExport';

export interface UseWatchOnlyExportResult {
  bitcoin: string | null;
  liquid: string | null;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

/**
 * Bitcoin: `slip132_extended_pubkey` (xpub/ypub/zpub). For p2wpkh this is zpub.
 * Liquid: `core_descriptors[0] + "\n" + core_descriptors[1]` (receive + change).
 */
function computeExportData(network: WatchOnlyNetwork, subaccount: GdkSubaccount): string {
  if (network === 'bitcoin') {
    return subaccount.slip132_extended_pubkey ?? '';
  }
  const descriptors = subaccount.core_descriptors;
  if (!descriptors || descriptors.length < 2) {
    return '';
  }
  return `${descriptors[0]}\n${descriptors[1]}`;
}

export function useWatchOnlyExport(): UseWatchOnlyExportResult {
  const [bitcoin, setBitcoin] = useState<string | null>(null);
  const [liquid, setLiquid] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchExportData = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    const bitcoinNetwork = appService.getBitcoinNetwork();
    const liquidNetwork = appService.getLiquidNetwork();

    if (!bitcoinNetwork || !liquidNetwork) {
      const err = new Error('Networks not initialized');
      logger.error(LOG_TAG, 'Networks not available', err);
      setError(err);
      setIsLoading(false);
      return;
    }

    logger.info(LOG_TAG, 'Fetching subaccounts for both networks');

    try {
      const [btcSubs, liquidSubs] = await Promise.all([
        bitcoinNetwork.getSubaccounts(),
        liquidNetwork.getSubaccounts(),
      ]);

      const btcSubaccount = selectCanonicalSubaccount('bitcoin', btcSubs) ?? null;
      const liquidSubaccount = selectCanonicalSubaccount('liquid', liquidSubs) ?? null;

      const btcOut = btcSubaccount ? computeExportData('bitcoin', btcSubaccount) : null;
      const liquidOut = liquidSubaccount ? computeExportData('liquid', liquidSubaccount) : null;

      if (btcSubaccount && !btcOut) {
        logger.warn(LOG_TAG, 'Bitcoin slip132_extended_pubkey is missing', {
          pointer: btcSubaccount.pointer,
        });
      }
      if (liquidSubaccount && !liquidOut) {
        logger.warn(LOG_TAG, 'Liquid core_descriptors are missing or incomplete', {
          pointer: liquidSubaccount.pointer,
        });
      }

      logger.info(LOG_TAG, 'Export data computed', {
        btcLength: btcOut?.length ?? 0,
        liquidLength: liquidOut?.length ?? 0,
      });

      setBitcoin(btcOut);
      setLiquid(liquidOut);
    } catch (err) {
      const wrappedError = err instanceof Error ? err : new Error(String(err));
      logger.error(LOG_TAG, 'Failed to fetch export data', wrappedError);
      setError(wrappedError);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchExportData();
  }, [fetchExportData]);

  return {
    bitcoin,
    liquid,
    isLoading,
    error,
    refresh: fetchExportData,
  };
}
