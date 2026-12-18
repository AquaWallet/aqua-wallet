import { useCallback, useEffect, useState } from 'react';
import { appService, InitializationStatus, MAX_WALLETS } from './appService';
import type { ConnectWithMnemonicOptions, ReconnectOptions } from './appService';
import type { NetworkService } from './network/NetworkService';
import type { StoredWallet } from './storage';
import type { Asset } from './wallet/types';

export interface UseAppResult {
  initStatus: InitializationStatus;
  currentWallet: StoredWallet | null;
  wallets: StoredWallet[];
  initialize: () => Promise<void>;
  switchWallet: (walletId: string, options?: ConnectWithMnemonicOptions) => Promise<void>;
  createWallet: (
    name: string,
    description?: string,
  ) => Promise<{ walletId: string; mnemonic: string }>;
  updateWalletName: (walletId: string, newName: string) => Promise<void>;
  reorderWallets: (orderedWalletIds: string[]) => Promise<void>;
  deleteWallet: (walletId: string) => Promise<void>;
  generateMnemonic: () => Promise<string>;
  validateMnemonic: (mnemonic: string) => Promise<boolean>;
  restoreWallet: (
    name: string,
    mnemonic: string,
    description?: string,
  ) => Promise<{ walletId: string; mnemonic: string }>;
  isWalletNameTaken: (name: string, excludeWalletId?: string) => boolean;
  generateUniqueWalletName: (base: string, startFrom?: number) => string;
  isWalletLimitReached: boolean;
  getCurrentBlockHeight: (asset: Asset) => number;
  getLiquidNetwork: () => NetworkService | null;
  getBitcoinNetwork: () => NetworkService | null;
  reconnectNetworks: (options?: ReconnectOptions) => Promise<void>;
  clearElectrumFallbackNotice: () => void;
  retryFlutterMigration: () => Promise<string | null>;
  reset: () => void;
}

export function useApp(): UseAppResult {
  const [initStatus, setInitStatus] = useState<InitializationStatus>(appService.getInitStatus());
  const [currentWallet, setCurrentWallet] = useState<StoredWallet | null>(
    appService.getCurrentWallet(),
  );
  const [wallets, setWallets] = useState<StoredWallet[]>(appService.getWallets());

  useEffect(() => {
    const unsubscribe = appService.subscribe(
      ({ initStatus: newInitStatus, currentWallet: newCurrentWallet, wallets: newWallets }) => {
        setInitStatus(newInitStatus);
        setCurrentWallet(newCurrentWallet);
        setWallets(newWallets);
      },
    );

    // Update state immediately in case it changed before subscription
    setInitStatus(appService.getInitStatus());
    setCurrentWallet(appService.getCurrentWallet());
    setWallets(appService.getWallets());

    return unsubscribe;
  }, []);

  const initialize = useCallback(async () => {
    await appService.initialize();
  }, []);

  const switchWallet = async (walletId: string, options?: ConnectWithMnemonicOptions) => {
    await appService.switchWallet(walletId, options);
  };

  const createWallet = async (name: string, description?: string) => {
    return await appService.createWallet(name, description);
  };

  const updateWalletName = async (walletId: string, newName: string) => {
    await appService.updateWalletName(walletId, newName);
  };

  const reorderWallets = async (orderedWalletIds: string[]) => {
    await appService.reorderWallets(orderedWalletIds);
  };

  const deleteWallet = useCallback(async (walletId: string) => {
    await appService.deleteWallet(walletId);
  }, []);

  const generateMnemonic = async () => {
    return await appService.generateMnemonic();
  };

  const validateMnemonic = async (mnemonic: string) => {
    return await appService.validateMnemonic(mnemonic);
  };

  const restoreWallet = async (name: string, mnemonic: string, description?: string) => {
    return await appService.restoreWallet(name, mnemonic, description);
  };

  const isWalletNameTaken = (name: string, excludeWalletId?: string): boolean => {
    const normalized = name.trim().toLowerCase();
    return wallets.some(w => w.name.toLowerCase() === normalized && w.id !== excludeWalletId);
  };

  const generateUniqueWalletName = (base: string, startFrom: number = 1): string => {
    const taken = new Set(wallets.map(w => w.name));
    let n = startFrom;
    while (taken.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  };

  const isWalletLimitReached = wallets.length >= MAX_WALLETS;

  const getCurrentBlockHeight = (asset: Asset): number => {
    if (asset.isUnknown()) return 0;
    return appService.getCurrentBlockHeight(asset);
  };

  const getLiquidNetwork = (): NetworkService | null => appService.getLiquidNetwork();

  const getBitcoinNetwork = (): NetworkService | null => appService.getBitcoinNetwork();

  const reconnectNetworks = async (options?: ReconnectOptions) => {
    await appService.reconnectNetworks(options);
  };

  const clearElectrumFallbackNotice = () => {
    appService.clearElectrumFallbackNotice();
  };

  const retryFlutterMigration = () => appService.retryFlutterMigration();

  const reset = () => {
    appService.reset();
    setInitStatus(appService.getInitStatus());
    setCurrentWallet(appService.getCurrentWallet());
    setWallets(appService.getWallets());
  };

  return {
    initStatus,
    currentWallet,
    wallets,
    initialize,
    switchWallet,
    createWallet,
    updateWalletName,
    reorderWallets,
    deleteWallet,
    generateMnemonic,
    validateMnemonic,
    restoreWallet,
    isWalletNameTaken,
    generateUniqueWalletName,
    isWalletLimitReached,
    getCurrentBlockHeight,
    getLiquidNetwork,
    getBitcoinNetwork,
    reconnectNetworks,
    clearElectrumFallbackNotice,
    retryFlutterMigration,
    reset,
  };
}
