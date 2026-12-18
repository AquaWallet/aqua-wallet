import { useState, useEffect, useCallback } from 'react';
import { pinAuthService, PinAuthState, isPinRequired } from '../PinAuthService';
import type { PinAuthStatus } from '../PinAuthService';
import type { BiometricState } from '../../storage/types';

export interface UsePinAuthResult {
  authState: PinAuthState;
  failedAttempts: number;
  remainingLockSeconds: number;
  isPinEnabled: boolean;
  isLocked: boolean;

  setupPin: (pin: string) => Promise<void>;
  verifyPin: (pin: string) => Promise<boolean>;
  /** Remove PIN and all related data */
  removePin: () => Promise<void>;
  changePin: (newPin: string) => Promise<void>;
  /** Remove an unreadable PIN after the phrase is matched to one of `walletIds` */
  resetUnreadablePin: (mnemonic: string, walletIds: readonly string[]) => Promise<boolean>;

  /** Device biometric capability and user preference */
  biometricState: BiometricState;
  /** Toggle biometric on/off (triggers OS prompt when enabling) */
  toggleBiometric: () => Promise<boolean>;
  authenticateWithBiometric: () => Promise<boolean>;
  /** Record a successful authentication (marks the time to suppress duplicate biometric prompts) */
  recordAuthentication: () => void;
}

export function usePinAuth(): UsePinAuthResult {
  const [status, setStatus] = useState<PinAuthStatus>(pinAuthService.getStatus());
  const [biometricState, setBiometricState] = useState<BiometricState>(
    pinAuthService.getBiometricState(),
  );

  useEffect(() => {
    const unsubscribe = pinAuthService.subscribe(newStatus => {
      setStatus(newStatus);
      // Biometric state may change when PIN is toggled
      setBiometricState(pinAuthService.getBiometricState());
    });

    // Sync initial state (in case it changed between render and effect)
    setStatus(pinAuthService.getStatus());
    setBiometricState(pinAuthService.getBiometricState());

    return unsubscribe;
  }, []);

  const setupPin = useCallback(async (pin: string) => {
    await pinAuthService.setupPin(pin);
  }, []);

  const verifyPin = useCallback(async (pin: string) => {
    return pinAuthService.verifyPin(pin);
  }, []);

  const removePin = useCallback(async () => {
    await pinAuthService.removePin();
  }, []);

  const changePin = useCallback(async (newPin: string) => {
    await pinAuthService.changePin(newPin);
  }, []);

  const resetUnreadablePin = useCallback(
    async (mnemonic: string, walletIds: readonly string[]) =>
      pinAuthService.resetUnreadablePin(mnemonic, walletIds),
    [],
  );

  const toggleBiometric = useCallback(async () => {
    const result = await pinAuthService.toggleBiometric();
    setBiometricState(pinAuthService.getBiometricState());
    return result;
  }, []);

  const authenticateWithBiometric = useCallback(async () => {
    return pinAuthService.authenticateWithBiometric();
  }, []);

  const recordAuthentication = useCallback(() => {
    pinAuthService.recordAuthentication();
  }, []);

  return {
    authState: status.authState,
    failedAttempts: status.failedAttempts,
    remainingLockSeconds: status.remainingLockSeconds,
    isPinEnabled: isPinRequired(status.authState),
    isLocked: status.authState === PinAuthState.LOCKED,

    setupPin,
    verifyPin,
    removePin,
    changePin,
    resetUnreadablePin,

    biometricState,
    toggleBiometric,
    authenticateWithBiometric,
    recordAuthentication,
  };
}
