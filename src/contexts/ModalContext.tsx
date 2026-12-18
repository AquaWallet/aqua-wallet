import React, { createContext, useContext, useState, useCallback } from 'react';
import type { AssetId } from '../services/wallet/types';

export enum ModalType {
  NONE = 'none',
  WALLET_RESTORED = 'walletRestored',
  WALLET_CREATED = 'walletCreated',
  WALLET_DELETE = 'walletDelete',
  WALLET_DELETED = 'walletDeleted',
  ADD_PASSCODE_WARNING = 'addPasscodeWarning',
  SWAP_INITIATED = 'swapInitiated',
  SWAP_COMPLETE = 'swapComplete',
  SWAP_FAILED = 'swapFailed',
  BACKUP_VERIFIED = 'backupVerified',
  BACKUP_QUIZ_FAILED = 'backupQuizFailed',
  JAN3_LOGOUT_CONFIRM = 'jan3LogoutConfirm',
  JAN3_ACCOUNT_LINKED = 'jan3AccountLinked',
}

export type SwapResultModal = ModalType.SWAP_INITIATED | ModalType.SWAP_COMPLETE;

export interface SwapRetryParams {
  deliverAssetId: AssetId;
  receiveAssetId: AssetId;
  amount: number;
}

interface ModalContextValue {
  currentModal: ModalType;
  setCurrentModal: (modal: ModalType) => void;
  /** Localized headline for the swap failed modal */
  swapError: string | null;
  /** Raw technical detail (copyable) for the swap failed modal */
  swapErrorDetail: string | null;
  swapRetry: SwapRetryParams | null;
  showSwapFailed: (error: string, detail?: string, retry?: SwapRetryParams) => void;
  swapOrderId: string | null;
  showSwapResult: (modal: SwapResultModal, orderId?: string) => void;
}

const ModalContext = createContext<ModalContextValue | undefined>(undefined);

export const ModalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentModal, setCurrentModalState] = useState<ModalType>(ModalType.NONE);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [swapErrorDetail, setSwapErrorDetail] = useState<string | null>(null);
  const [swapOrderId, setSwapOrderId] = useState<string | null>(null);
  const [swapRetry, setSwapRetry] = useState<SwapRetryParams | null>(null);

  const setCurrentModal = useCallback((modal: ModalType) => {
    setSwapOrderId(null);
    setSwapRetry(null);
    setCurrentModalState(modal);
  }, []);

  const showSwapFailed = useCallback((error: string, detail?: string, retry?: SwapRetryParams) => {
    setSwapError(error);
    setSwapErrorDetail(detail ?? null);
    setSwapOrderId(null);
    setSwapRetry(retry ?? null);
    setCurrentModalState(ModalType.SWAP_FAILED);
  }, []);

  const showSwapResult = useCallback((modal: SwapResultModal, orderId?: string) => {
    setSwapOrderId(orderId ?? null);
    setCurrentModalState(modal);
  }, []);

  return (
    <ModalContext.Provider
      value={{
        currentModal,
        setCurrentModal,
        swapError,
        swapErrorDetail,
        swapRetry,
        showSwapFailed,
        swapOrderId,
        showSwapResult,
      }}
    >
      {children}
    </ModalContext.Provider>
  );
};

export const useModal = (): ModalContextValue => {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error('useModal must be used within ModalProvider');
  }
  return context;
};
