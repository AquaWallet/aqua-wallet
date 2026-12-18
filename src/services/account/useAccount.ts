import { useEffect, useState, useCallback } from 'react';
import { accountService } from './AccountService';
import type { Jan3AuthState, ProfileResponse, AccountServiceState } from './types';
import { DEFAULT_ACCOUNT_STATE } from './types';
import { useApp } from '../useApp';

export interface UseAccountResult {
  authState: Jan3AuthState;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: Error | null;
  profile: ProfileResponse | null;
  sendOtp: (email: string) => Promise<void>;
  verifyOtp: (email: string, otp: string) => Promise<void>;
  activateLnAddress: () => Promise<void>;
  resetAuthState: () => void;
  clearError: () => void;
  signOut: () => Promise<void>;
}

export function useAccount(): UseAccountResult {
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id || '';

  const [state, setState] = useState<AccountServiceState>(
    walletId ? accountService.getState(walletId) : DEFAULT_ACCOUNT_STATE,
  );

  useEffect(() => {
    if (!walletId) {
      setState(DEFAULT_ACCOUNT_STATE);
      return;
    }

    setState(accountService.getState(walletId));

    const unsubscribe = accountService.subscribe(
      ({ walletId: changedWalletId, state: newState }) => {
        if (changedWalletId === walletId) {
          setState(newState);
        }
      },
    );

    return unsubscribe;
  }, [walletId]);

  const sendOtp = useCallback(
    async (email: string) => {
      if (!walletId) return;
      await accountService.sendOtp(walletId, email);
    },
    [walletId],
  );

  const verifyOtp = useCallback(
    async (email: string, otp: string) => {
      if (!walletId) return;
      await accountService.verifyOtp(walletId, email, otp);
    },
    [walletId],
  );

  const activateLnAddress = useCallback(async () => {
    if (!walletId) return;
    await accountService.activateLnAddress(walletId);
  }, [walletId]);

  const resetAuthState = useCallback(() => {
    if (!walletId) return;
    accountService.resetAuthState(walletId);
  }, [walletId]);

  const clearError = useCallback(() => {
    if (!walletId) return;
    accountService.clearError(walletId);
  }, [walletId]);

  const signOut = useCallback(async () => {
    if (!walletId) return;
    await accountService.signOut(walletId);
  }, [walletId]);

  const isAuthenticated = state.authState.status === 'authenticated';
  const profile = isAuthenticated
    ? (state.authState as { status: 'authenticated'; profile: ProfileResponse }).profile
    : null;

  return {
    authState: state.authState,
    isAuthenticated,
    isLoading: state.isLoading,
    error: state.error,
    profile,
    sendOtp,
    verifyOtp,
    activateLnAddress,
    resetAuthState,
    clearError,
    signOut,
  };
}
