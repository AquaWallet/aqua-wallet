import React from 'react';
import { Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { LockedWalletModal } from '../../src/screens/auth/LockedWalletModal';
import type { AutoLockState } from '../../src/services/pin/hooks/useAutoLock';

// Counts how often the host's shared subtree mounts, which is what distinguishes "one host for the
// whole lock episode" from "a host torn down and rebuilt whenever the step changes".
const mockSafeArea = { mounts: 0 };

const mockLockState: AutoLockState = {
  isLocked: false,
  isAuthenticating: false,
  showPasscode: false,
  showBiometricKey: true,
  biometricKeyEnabled: false,
  onUnlockWithBiometrics: jest.fn(),
  onPasscodeSuccess: jest.fn(),
};

jest.mock('react-native-screens', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    FullWindowOverlay: ({ children }: { children: React.ReactNode }) =>
      createElement(View, { testID: 'full-window-overlay' }, children),
  };
});

// The test tree holds host elements only, and React Native's own Modal mock renders nothing while
// `visible` is false; this one always renders a `Modal` host element, so the tests can read its props.
jest.mock('react-native/Libraries/Modal/Modal', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { __esModule: true, default: (props: object) => createElement('Modal', props) };
});

jest.mock('react-native-safe-area-context', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement, useEffect } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    SafeAreaView: ({ children }: { children: React.ReactNode }) => {
      useEffect(() => {
        mockSafeArea.mounts += 1;
      }, []);
      return createElement(View, { testID: 'lock-safe-area' }, children);
    },
  };
});

jest.mock('../../src/components', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    AquaIcon: { logo: () => createElement(View, { testID: 'lock-cover-logo' }) },
    PinEntryView: (props: object) => createElement(View, { testID: 'pin-entry', ...props }),
  };
});

jest.mock('../../src/services', () => ({
  useApp: () => ({ currentWallet: { id: 'abcd1234' } }),
  useAppSettings: () => ({ autoLockDuration: 0 }),
  useAutoLock: () => mockLockState,
}));

function setLockState(next: Partial<AutoLockState>) {
  Object.assign(mockLockState, next);
}

async function renderLock() {
  const view = await render(<LockedWalletModal />);
  const modals = () => view.container.queryAll(node => node.type === 'Modal');
  return {
    ...view,
    modals,
    /** The one Modal host element. */
    modal: () => {
      const [host] = modals();
      if (!host) throw new Error('no Modal element in the tree');
      return host;
    },
    /** Applies a new auto-lock state without remounting LockedWalletModal itself. */
    apply: async (next: Partial<AutoLockState>) => {
      setLockState(next);
      await view.rerender(<LockedWalletModal />);
    },
  };
}

beforeEach(() => {
  mockSafeArea.mounts = 0;
  setLockState({ isLocked: false, showPasscode: false, biometricKeyEnabled: false });
});

describe('LockedWalletModal host selection', () => {
  // A Modal presented from the app root is dropped by UIKit whenever a sheet is already
  // presented, so the cover must never be hosted in one on iOS; and an overlay container added
  // to the window before that sheet is presented would land underneath it, so it may only be
  // mounted while locked.
  it('hosts the cover in a FullWindowOverlay, only while locked and never in a Modal', async () => {
    const view = await renderLock();
    const { apply, getByTestId, queryByTestId } = view;

    expect(queryByTestId('full-window-overlay')).toBeNull();
    expect(view.modals()).toHaveLength(0);

    await apply({ isLocked: true });

    expect(getByTestId('full-window-overlay')).toBeTruthy();
    expect(getByTestId('lock-cover-logo')).toBeTruthy();
    expect(view.modals()).toHaveLength(0);

    await apply({ isLocked: false });

    expect(queryByTestId('full-window-overlay')).toBeNull();
  });

  describe('on Android', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
    });

    it('keeps the Modal element mounted and drives it with visible alone, never the iOS overlay', async () => {
      const view = await renderLock();

      expect(view.modal().props.visible).toBe(false);

      await view.apply({ isLocked: true });

      expect(view.modal().props.visible).toBe(true);
      expect(view.queryByTestId('full-window-overlay')).toBeNull();
    });

    /** The Dialog reporting itself on screen, as Android does once the activity has resumed. */
    const showHost = async (view: Awaited<ReturnType<typeof renderLock>>) =>
      await act(() => view.modal().props.onShow());

    it('keeps one host for the whole lock episode across the passcode swap', async () => {
      const view = await renderLock();

      await view.apply({ isLocked: true });
      await showHost(view);
      expect(view.getByTestId('lock-cover-logo')).toBeTruthy();
      await view.apply({ isLocked: true, showPasscode: true });
      expect(view.getByTestId('pin-entry')).toBeTruthy();

      expect(mockSafeArea.mounts).toBe(1);
    });

    it('keeps one host for the whole lock episode as a biometric retry settles', async () => {
      const view = await renderLock();

      await view.apply({ isLocked: true, showPasscode: true });
      await showHost(view);
      await view.apply({ isLocked: true, showPasscode: false, biometricKeyEnabled: false });
      await view.apply({ isLocked: true, showPasscode: true, biometricKeyEnabled: true });

      expect(view.getByTestId('pin-entry')).toBeTruthy();
      expect(mockSafeArea.mounts).toBe(1);
    });

    it('waits for the Dialog to be on screen before revealing the passcode', async () => {
      const view = await renderLock();

      await view.apply({ isLocked: true, showPasscode: true });
      expect(view.queryByTestId('pin-entry')).toBeNull();

      await showHost(view);
      expect(view.getByTestId('pin-entry')).toBeTruthy();
    });

    it('still reaches the passcode when the Dialog never reports itself shown', async () => {
      jest.useFakeTimers();
      const { apply, getByTestId, queryByTestId } = await renderLock();

      await apply({ isLocked: true, showPasscode: true });
      expect(queryByTestId('pin-entry')).toBeNull();

      await act(() => jest.advanceTimersByTime(1000));
      expect(getByTestId('pin-entry')).toBeTruthy();
      jest.useRealTimers();
    });
  });
});
