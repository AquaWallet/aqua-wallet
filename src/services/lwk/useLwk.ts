import { useState, useEffect, useCallback } from 'react';
import { lwkService } from './LwkService';
import { AssetLiquidId } from './LwkTypes';
import type {
  ExplicitSendParams,
  ExplicitSendTx,
  LwkInitStatus,
  LwkWalletState,
  UnblindedUtxo,
  PsetSignOptions,
} from './LwkTypes';

export interface UseLwkResult {
  status: LwkInitStatus;
  /** Null if not logged in */
  walletState: LwkWalletState | null;
  /** True when initialized and logged in */
  isReady: boolean;
  error: Error | undefined;
  syncWallet: () => Promise<void>;
  /** Last-synced snapshot — does not trigger a native call */
  getBalance: () => Map<AssetLiquidId, bigint> | null;
  getUnblindedUtxos: () => Promise<UnblindedUtxo[]>;
  signPset: (psetBase64: string, options?: PsetSignOptions) => Promise<string>;
  extractTransaction: (psetBase64: string) => string;
  broadcastTransaction: (txHex: string) => Promise<string>;
  /** Rejects in a release build. */
  buildExplicitSendTx: (params: ExplicitSendParams) => Promise<ExplicitSendTx>;
}

export function useLwk(): UseLwkResult {
  const [status, setStatus] = useState<LwkInitStatus>(() => lwkService.getStatus());
  const [walletState, setWalletState] = useState<LwkWalletState | null>(() =>
    lwkService.getWalletState(),
  );

  useEffect(() => {
    const unsubscribe = lwkService.subscribe(
      ({ status: newStatus, walletState: newWalletState }) => {
        setStatus(newStatus);
        setWalletState(newWalletState);
      },
    );

    return unsubscribe;
  }, []);

  const syncWallet = useCallback(async (): Promise<void> => {
    return lwkService.syncWallet();
  }, []);

  const getBalance = useCallback((): Map<AssetLiquidId, bigint> | null => {
    return lwkService.getCachedBalance();
  }, []);

  const getUnblindedUtxos = useCallback(async (): Promise<UnblindedUtxo[]> => {
    return lwkService.getUnblindedUtxos();
  }, []);

  const signPset = useCallback(
    async (psetBase64: string, options?: PsetSignOptions): Promise<string> => {
      return lwkService.signPset(psetBase64, options);
    },
    [],
  );

  const extractTransaction = useCallback((psetBase64: string): string => {
    return lwkService.extractTransaction(psetBase64);
  }, []);

  const broadcastTransaction = useCallback(async (txHex: string): Promise<string> => {
    return lwkService.broadcastTransaction(txHex);
  }, []);

  const buildExplicitSendTx = useCallback(
    async (params: ExplicitSendParams): Promise<ExplicitSendTx> => {
      return lwkService.buildExplicitSendTx(params);
    },
    [],
  );

  // Derive convenience properties from status state so they trigger re-renders
  const isReady = status.isInitialized && status.isLoggedIn;

  return {
    status,
    walletState,
    isReady,
    error: status.error,
    syncWallet,
    getBalance,
    getUnblindedUtxos,
    signPset,
    extractTransaction,
    broadcastTransaction,
    buildExplicitSendTx,
  };
}
