/**
 * Asset class is immutable (id, ticker, name, precision, order, network, tokenStandard —
 * definition only, no runtime state). Balances and transactions are stored separately in
 * WalletService — this hook's getBalance/getTransactions (and the standalone useBalance()
 * below) take an Asset instance, not a bare assetId, and resolve via asset.id internally.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { walletService } from '../WalletService';
import { WalletEvent, EMPTY_BALANCE, type Asset, type AssetId, type AssetBalance } from '../types';
import type { AssetPreferences } from '../../settings/types';
import type { GdkTransaction } from '../../gdk/models/GdkTransaction';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useWallet';

// Until the first balance pass every balance is a zero placeholder, which would hide every asset
// shown only because it is held; the last known set stands in until then.
const heldAssetKey = (previous: string): string =>
  walletService.balancesLoaded
    ? walletService
        .getAssets()
        .filter(asset => walletService.holdsAsset(asset.id))
        .map(asset => asset.id)
        .join(',')
    : previous;

export function useWallet() {
  const [assets, setAssets] = useState<Asset[]>(() => walletService.getAssets());
  const [fiatValuation, setFiatValuation] = useState(() => walletService.getFiatValuation());
  const [hasTransactions, setHasTransactions] = useState(() => walletService.hasAnyTransaction());
  const [isLoading, setIsLoading] = useState(() => !walletService.balancesLoaded);
  // Keyed on which assets are held, so a balance or price tick that keeps the set re-renders nothing
  const [heldKey, setHeldKey] = useState(() => heldAssetKey(''));
  const heldAssetIds = useMemo<ReadonlySet<string>>(
    () => new Set(heldKey ? heldKey.split(',') : []),
    [heldKey],
  );

  useEffect(() => {
    const handleUpdate = (_eventName?: string) => {
      const newAssets = walletService.getAssets();
      setAssets(newAssets);
      setFiatValuation(walletService.getFiatValuation());
      setHasTransactions(walletService.hasAnyTransaction());
      setIsLoading(!walletService.balancesLoaded);
      setHeldKey(previous => heldAssetKey(previous));
    };

    // Immediately sync with current WalletService state
    // This ensures we get the latest data even if it was updated
    // between useState initialization and useEffect running
    handleUpdate();

    const onBalance = () => handleUpdate('BALANCE_UPDATED');
    const onTransactions = () => handleUpdate('TRANSACTIONS_UPDATED');
    const onPrice = () => handleUpdate('PRICE_UPDATED');

    walletService.on(WalletEvent.BALANCE_UPDATED, onBalance);
    walletService.on(WalletEvent.TRANSACTIONS_UPDATED, onTransactions);
    walletService.on(WalletEvent.PRICE_UPDATED, onPrice);

    if (walletService.initialized && walletService.getAssets().length === 0) {
      walletService.refresh().catch(err => {
        logger.error(LOG_TAG, 'Failed to refresh wallet:', err);
      });
    }

    return () => {
      walletService.off(WalletEvent.BALANCE_UPDATED, onBalance);
      walletService.off(WalletEvent.TRANSACTIONS_UPDATED, onTransactions);
      walletService.off(WalletEvent.PRICE_UPDATED, onPrice);
    };
  }, []); // Empty deps is correct - we want this to run once on mount

  const refetch = async () => {
    const data = await walletService.refresh();
    setAssets(data);
    setFiatValuation(walletService.getFiatValuation());
    setHeldKey(previous => heldAssetKey(previous));
  };

  const getMnemonic = useCallback(async (walletId: string): Promise<string[] | null> => {
    return walletService.getMnemonic(walletId);
  }, []);

  const getReceiveAddress = useCallback(
    async (
      assetId: AssetId,
    ): Promise<{ address: string; pointer?: number; branch?: number } | null> => {
      return walletService.getReceiveAddress(assetId);
    },
    [],
  );

  const getBalance = useCallback((asset: Asset): AssetBalance => {
    if (asset.isUnknown()) return EMPTY_BALANCE;
    return walletService.getBalance(asset.id) ?? EMPTY_BALANCE;
  }, []);

  const getTransactions = useCallback((asset: Asset): GdkTransaction[] => {
    if (asset.isUnknown()) return [];
    return walletService.getTransactions(asset.id);
  }, []);

  // Param types come straight from walletService so the two can't drift.
  const sendTransaction = useCallback(
    (params: Parameters<typeof walletService.sendTransaction>[0]) =>
      walletService.sendTransaction(params),
    [],
  );

  const sendTaxiTransaction = useCallback(
    (params: Parameters<typeof walletService.sendTaxiTransaction>[0]) =>
      walletService.sendTaxiTransaction(params),
    [],
  );

  const saveLightningSendFiatSnapshot = useCallback(
    // Rest tuple, not indexed params: it preserves the optional second argument.
    (...args: Parameters<typeof walletService.saveLightningSendFiatSnapshot>) =>
      walletService.saveLightningSendFiatSnapshot(...args),
    [],
  );

  const estimateFee = useCallback(
    async (params: {
      address: string;
      amount: number;
      assetId: AssetId;
      feeRate: number;
      sendAll?: boolean;
    }): Promise<{ fee: number; vsize: number; sendAmount: number }> => {
      return walletService.estimateFee(params);
    },
    [],
  );

  const updateRegionAssetPreferences = useCallback(
    (
      previousRegion: string | undefined,
      newRegion: string,
      currentPrefs: AssetPreferences,
    ): AssetPreferences | null => {
      return walletService.updateRegionAssetPreferences(previousRegion, newRegion, currentPrefs);
    },
    [],
  );

  return {
    assets,
    fiatValuation,
    hasTransactions,
    isLoading,
    heldAssetIds,
    refetch,
    getMnemonic,
    getReceiveAddress,
    getBalance,
    getTransactions,
    sendTransaction,
    sendTaxiTransaction,
    saveLightningSendFiatSnapshot,
    estimateFee,
    updateRegionAssetPreferences,
  };
}

function useBalanceField(asset: Asset, field: 'displayBalance' | 'spendable'): number {
  const [balance, setBalance] = useState<number>(
    () => walletService.getBalance(asset.id)?.[field] ?? 0,
  );

  useEffect(() => {
    const handleUpdate = () => {
      setBalance(walletService.getBalance(asset.id)?.[field] ?? 0);
    };

    handleUpdate();

    walletService.on(WalletEvent.BALANCE_UPDATED, handleUpdate);
    return () => {
      walletService.off(WalletEvent.BALANCE_UPDATED, handleUpdate);
    };
  }, [asset, field]);

  return balance;
}

/** The asset's `displayBalance` (see AssetBalance), in smallest units; 0 if unknown. */
export function useBalance(asset: Asset): number {
  return useBalanceField(asset, 'displayBalance');
}

/** The asset's `spendable` (see AssetBalance), in smallest units; 0 if unknown. */
export function useSpendableBalance(asset: Asset): number {
  return useBalanceField(asset, 'spendable');
}
