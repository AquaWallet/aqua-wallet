import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { pinAuthService, PinAuthState, isPinRequired } from '../PinAuthService';
import { appLockState } from '../appLockState';
import { bootClockNow, windowElapsedSince } from '../bootClock';
import { navigationRef } from '../../../navigation';
import { Routes } from '../../../navigation/types';
import type { RootStackParamList } from '../../../navigation/types';
import { logger } from '../../../utils/logger';
import type { StoredWallet } from '../../storage/types';
import type { AutoLockDuration } from '../../settings/types';

const LOG_TAG = 'AutoLock';

type LockPhase = 'none' | 'cover' | 'authenticating' | 'passcode';

// Routes where the app is not yet ready to lock.
const NON_LOCKABLE_ROUTES: readonly string[] = [Routes.SPLASH];

// Only the non-cancellable PIN screen is exempt from auto-lock.
// Cancellable PIN prompts must lock to prevent returning to an unlocked wallet.
function isPasscodeGateRoute(route: { name: string; params?: object }): boolean {
  const params = route.params as RootStackParamList[typeof Routes.CHECK_PIN];
  return route.name === Routes.CHECK_PIN && params?.canCancel === false;
}

// Seed entry standing in for an unreadable PIN is part of the auth gate: locking over it would
// leave a passcode prompt that cannot succeed. Leaving the app to look up the phrase is expected.
function isSeedUnlockRoute(route: { name: string; params?: object }): boolean {
  const params = route.params as RootStackParamList[typeof Routes.WALLET_RESTORE_INPUT];
  return (
    route.name === Routes.WALLET_RESTORE_INPUT &&
    params?.mode === 'unlockPin' &&
    pinAuthService.getStatus().authState === PinAuthState.UNKNOWN
  );
}

export interface AutoLockState {
  isLocked: boolean;
  isAuthenticating: boolean;
  showPasscode: boolean;
  showBiometricKey: boolean;
  biometricKeyEnabled: boolean;
  onUnlockWithBiometrics: () => void;
  onPasscodeSuccess: () => void;
}

// Auto-lock stays inside the privacy Modal and never touches navigation.
export function useAutoLock({
  currentWallet,
  autoLockDuration,
}: {
  currentWallet: StoredWallet | null;
  autoLockDuration: AutoLockDuration;
}): AutoLockState {
  // Null when the app has not been backgrounded; `startedAt` is null when the clock was unreadable.
  const departureRef = useRef<{ startedAt: number | null } | null>(null);
  const [phase, setPhaseState] = useState<LockPhase>('none');
  const phaseRef = useRef<LockPhase>('none');

  // AppState and navigation callbacks fire outside render, so the phase is mirrored in a ref.
  const setPhase = useCallback((next: LockPhase) => {
    phaseRef.current = next;
    appLockState.setLocked(next !== 'none');
    setPhaseState(next);
  }, []);

  // A held deep link must not wait forever on a lock whose owner is gone.
  useEffect(() => () => appLockState.setLocked(false), []);

  const attemptBiometric = useCallback(() => {
    setPhase('authenticating');
    pinAuthService
      .authenticateWithBiometric()
      .then(success => setPhase(success ? 'none' : 'passcode'))
      .catch(error => {
        logger.error(LOG_TAG, 'Biometric attempt failed', error);
        setPhase('passcode');
      });
  }, [setPhase]);

  const onPasscodeSuccess = useCallback(() => {
    pinAuthService.recordAuthentication();
    setPhase('none');
  }, [setPhase]);

  useEffect(() => {
    const isPinEnabled = () => isPinRequired(pinAuthService.getStatus().authState);

    const isCoverableRoute = () => {
      const currentRoute = navigationRef.getCurrentRoute();
      return (
        currentRoute != null &&
        !NON_LOCKABLE_ROUTES.includes(currentRoute.name) &&
        !isPasscodeGateRoute(currentRoute)
      );
    };

    const isLockableRoute = () => {
      const currentRoute = navigationRef.getCurrentRoute();
      return isCoverableRoute() && currentRoute != null && !isSeedUnlockRoute(currentRoute);
    };

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'inactive' || nextState === 'background') {
        // 'background' is the only state that means the user actually left.
        if (nextState === 'background') {
          departureRef.current = { startedAt: bootClockNow() };
        }
        // The splash's own Face ID prompt passes through here on iOS; those screens hide nothing.
        // The seed-unlock entry is covered but never locked: the app-switcher snapshot would
        // otherwise show the typed words.
        if (phaseRef.current === 'none' && currentWallet && isPinEnabled() && isCoverableRoute()) {
          setPhase('cover');
        }
        return;
      }

      if (nextState !== 'active') return;

      const departure = departureRef.current;
      departureRef.current = null;

      // Where a Face ID prompt lands on iOS: its own inactive/active is not a departure.
      if (phaseRef.current !== 'none' && phaseRef.current !== 'cover') return;

      // inactive without background is not a departure, even for "Immediately".
      if (departure === null) {
        setPhase('none');
        return;
      }

      const elapsed = windowElapsedSince(departure.startedAt);
      const expired = autoLockDuration === 0 || elapsed >= autoLockDuration * 1000;
      const shouldLock =
        expired &&
        !!currentWallet &&
        isPinEnabled() &&
        !pinAuthService.wasRecentlyAuthenticated() &&
        navigationRef.isReady() &&
        isLockableRoute();

      if (!shouldLock) {
        setPhase('none');
        return;
      }

      logger.log(
        LOG_TAG,
        `Locking after ${Math.round(elapsed / 1000)}s (threshold: ${autoLockDuration}s)`,
      );

      const biometricState = pinAuthService.getBiometricState();
      if (biometricState.isEnabled && biometricState.isAvailable) {
        attemptBiometric();
      } else {
        setPhase('passcode');
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [currentWallet, autoLockDuration, setPhase, attemptBiometric]);

  const biometricState = pinAuthService.getBiometricState();

  return {
    isLocked: phase !== 'none',
    isAuthenticating: phase === 'authenticating',
    showPasscode: phase === 'passcode',
    showBiometricKey: biometricState.isEnabled && biometricState.isAvailable,
    biometricKeyEnabled: phase === 'passcode',
    onUnlockWithBiometrics: attemptBiometric,
    onPasscodeSuccess,
  };
}
