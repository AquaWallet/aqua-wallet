import { AppState, NativeModules, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useAutoLock } from '../../src/services/pin/hooks/useAutoLock';
import { Routes } from '../../src/navigation/types';
import type { StoredWallet } from '../../src/services/storage/types';
import type { AutoLockDuration } from '../../src/services/settings/types';

// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({}));

jest.mock('../../src/navigation', () => ({
  navigationRef: {
    isReady: jest.fn(() => true),
    getCurrentRoute: jest.fn(() => ({ name: '/home' })),
    getRootState: jest.fn(() => ({ routes: [] })),
    addListener: jest.fn(() => jest.fn()),
    dispatch: jest.fn(),
    goBack: jest.fn(),
    reset: jest.fn(),
  },
}));

jest.mock('../../src/services/pin/PinAuthService', () => ({
  PinAuthState: { DISABLED: 'DISABLED', ENABLED: 'ENABLED', LOCKED: 'LOCKED', UNKNOWN: 'UNKNOWN' },
  isPinRequired: (authState: string) => authState !== 'DISABLED',
  pinAuthService: {
    getStatus: jest.fn(() => ({ authState: 'ENABLED' })),
    getBiometricState: jest.fn(() => ({ isEnabled: true, isAvailable: true })),
    wasRecentlyAuthenticated: jest.fn(() => false),
    recordAuthentication: jest.fn(),
    authenticateWithBiometric: jest.fn(() => Promise.resolve(true)),
  },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { navigationRef } = require('../../src/navigation');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pinAuthService } = require('../../src/services/pin/PinAuthService');

const WALLET = { id: 'abcd1234' } as StoredWallet;
const AWAY_AT = 1_000_000;

/** Stands in for the native boot clock, which auto-lock measures time away with. */
let bootNow = 0;
NativeModules.AquaClock = { elapsedSinceBootMs: () => bootNow };

async function setup(autoLockDuration: AutoLockDuration) {
  let handler: (state: AppStateStatus) => void = () => {};
  const spy = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener: (state: AppStateStatus) => void) => {
      handler = listener;
      return { remove: jest.fn() } as never;
    });

  const { result } = await renderHook(() =>
    useAutoLock({ currentWallet: WALLET, autoLockDuration }),
  );
  spy.mockRestore();

  return {
    result,
    appState: (state: AppStateStatus) => handler(state),
    /** Leave the app, then come back `awayMs` later. */
    leaveAndReturn: async (awayMs: number, onceAway?: () => void) => {
      bootNow = AWAY_AT;
      await act(() => handler('inactive'));
      await act(() => handler('background'));
      onceAway?.();
      bootNow = AWAY_AT + awayMs;
      await act(() => handler('active'));
    },
  };
}

describe('useAutoLock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    navigationRef.isReady.mockReturnValue(true);
    navigationRef.getCurrentRoute.mockReturnValue({ name: Routes.HOME });
    pinAuthService.getStatus.mockReturnValue({ authState: 'ENABLED' });
    pinAuthService.getBiometricState.mockReturnValue({ isEnabled: true, isAvailable: true });
    pinAuthService.wasRecentlyAuthenticated.mockReturnValue(false);
    // clearAllMocks leaves implementations in place, so a prompt stubbed by one test would
    // otherwise still be stubbed for the next.
    pinAuthService.authenticateWithBiometric.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('covers on the way out, and lifts it when the lock has not expired', async () => {
    const { result, leaveAndReturn } = await setup(30);

    expect(result.current.isLocked).toBe(false);

    await leaveAndReturn(5_000, () => {
      // Raising the cover on 'active' would be a frame late — the wallet has already painted.
      expect(result.current.isLocked).toBe(true);
    });

    expect(result.current.isLocked).toBe(false);
  });

  it('tries biometrics once on expiry, falls back to the passcode, and unlocks on a biometric retry', async () => {
    let settlePrompt: ((success: boolean) => void) | undefined;
    pinAuthService.authenticateWithBiometric.mockImplementation(
      () =>
        new Promise<boolean>(resolve => {
          settlePrompt = resolve;
        }),
    );
    const { result, leaveAndReturn } = await setup(30);

    await leaveAndReturn(60_000);

    expect(pinAuthService.authenticateWithBiometric).toHaveBeenCalledTimes(1);
    expect(result.current.isLocked).toBe(true);
    // The passcode would start a second unlock alongside the prompt still in flight.
    expect(result.current.showPasscode).toBe(false);
    expect(result.current.showBiometricKey).toBe(true);
    expect(result.current.biometricKeyEnabled).toBe(false);

    await act(async () => settlePrompt?.(false));

    expect(result.current.isLocked).toBe(true);
    expect(result.current.showPasscode).toBe(true);
    expect(result.current.biometricKeyEnabled).toBe(true);

    pinAuthService.authenticateWithBiometric.mockResolvedValue(true);
    await act(async () => result.current.onUnlockWithBiometrics());

    expect(result.current.isLocked).toBe(false);
    expect(navigationRef.goBack).not.toHaveBeenCalled();
  });

  it('does not re-prompt when the Face ID sheet drives the app through inactive', async () => {
    let settlePrompt: ((success: boolean) => void) | undefined;
    pinAuthService.authenticateWithBiometric.mockImplementation(
      () =>
        new Promise<boolean>(resolve => {
          settlePrompt = resolve;
        }),
    );
    const { result, appState, leaveAndReturn } = await setup(30);

    await leaveAndReturn(60_000);
    expect(pinAuthService.authenticateWithBiometric).toHaveBeenCalledTimes(1);

    // iOS reports the prompt itself as leaving and coming back.
    await act(() => appState('inactive'));
    await act(() => appState('active'));

    expect(pinAuthService.authenticateWithBiometric).toHaveBeenCalledTimes(1);
    // Read as a return it would measure zero time away and lift the cover unauthenticated.
    expect(result.current.isLocked).toBe(true);

    await act(async () => settlePrompt?.(true));
  });

  it('covers but does not lock the seed entry that stands in for an unreadable PIN', async () => {
    pinAuthService.getStatus.mockReturnValue({ authState: 'UNKNOWN' });
    navigationRef.getCurrentRoute.mockReturnValue({
      name: Routes.WALLET_RESTORE_INPUT,
      params: { mode: 'unlockPin' },
    });
    const { result, leaveAndReturn } = await setup(30);

    await leaveAndReturn(60_000, () => expect(result.current.isLocked).toBe(true));

    expect(pinAuthService.authenticateWithBiometric).not.toHaveBeenCalled();
    expect(result.current.isLocked).toBe(false);
  });

  it.each([
    ['an ordinary restore', 'UNKNOWN', undefined],
    ['a readable PIN state', 'ENABLED', { mode: 'unlockPin' }],
  ])('still locks over the seed entry of %s', async (_case, authState, params) => {
    pinAuthService.getStatus.mockReturnValue({ authState });
    navigationRef.getCurrentRoute.mockReturnValue({ name: Routes.WALLET_RESTORE_INPUT, params });
    // The prompt stays open, so the lock it was raised for is what the test sees.
    pinAuthService.authenticateWithBiometric.mockImplementation(
      () => new Promise<boolean>(() => {}),
    );
    const { result, leaveAndReturn } = await setup(30);

    await leaveAndReturn(60_000);

    expect(result.current.isLocked).toBe(true);
  });

  it('Immediately locks only after a real background departure', async () => {
    const { result, appState, leaveAndReturn } = await setup(0);

    // Control Centre, a system dialog and an app-switcher peek all look like this.
    bootNow = AWAY_AT;
    await act(() => appState('inactive'));
    expect(result.current.isLocked).toBe(true);

    bootNow = AWAY_AT + 400;
    await act(() => appState('active'));

    expect(pinAuthService.authenticateWithBiometric).not.toHaveBeenCalled();
    expect(result.current.isLocked).toBe(false);

    await leaveAndReturn(0);

    expect(pinAuthService.authenticateWithBiometric).toHaveBeenCalledTimes(1);
    await act(async () => {});
  });

  it('hands a passcode-only wallet straight to the passcode, without a biometric key', async () => {
    pinAuthService.getBiometricState.mockReturnValue({ isEnabled: false, isAvailable: false });
    const { result, leaveAndReturn } = await setup(30);

    await leaveAndReturn(60_000);

    // Nothing to prompt for, so the locker has no step to offer.
    expect(pinAuthService.authenticateWithBiometric).not.toHaveBeenCalled();
    expect(result.current.isLocked).toBe(true);
    expect(result.current.showPasscode).toBe(true);
    expect(result.current.showBiometricKey).toBe(false);

    await act(() => result.current.onPasscodeSuccess());

    expect(pinAuthService.recordAuthentication).toHaveBeenCalledTimes(1);
    expect(result.current.isLocked).toBe(false);
    // The screen under the lock is the one the user left, so nothing was pushed or popped.
    expect(navigationRef.dispatch).not.toHaveBeenCalled();
    expect(navigationRef.goBack).not.toHaveBeenCalled();
    expect(navigationRef.reset).not.toHaveBeenCalled();
  });

  it('locks after a real absence even when the wall clock was moved back', async () => {
    pinAuthService.authenticateWithBiometric.mockImplementation(
      () => new Promise<boolean>(() => {}),
    );
    const { result, appState } = await setup(30);

    jest.spyOn(Date, 'now').mockReturnValue(AWAY_AT);
    bootNow = AWAY_AT;
    await act(() => appState('background'));
    jest.spyOn(Date, 'now').mockReturnValue(AWAY_AT - 3_600_000);
    bootNow = AWAY_AT + 600_000;
    await act(() => appState('active'));

    expect(result.current.isLocked).toBe(true);
    expect(pinAuthService.authenticateWithBiometric).toHaveBeenCalledTimes(1);
  });

  it('locks when the clock cannot be read', async () => {
    pinAuthService.authenticateWithBiometric.mockImplementation(
      () => new Promise<boolean>(() => {}),
    );
    const { result, appState } = await setup(30);
    const clock = NativeModules.AquaClock;
    NativeModules.AquaClock = { elapsedSinceBootMs: () => NaN };
    try {
      await act(() => appState('background'));
      await act(() => appState('active'));
    } finally {
      NativeModules.AquaClock = clock;
    }

    expect(result.current.isLocked).toBe(true);
  });

  it('raises no cover on the splash, so its Face ID prompt passes through clean', async () => {
    navigationRef.getCurrentRoute.mockReturnValue({ name: Routes.SPLASH });
    const { result, appState } = await setup(0);

    await act(() => appState('inactive'));
    expect(result.current.isLocked).toBe(false);
  });
});
