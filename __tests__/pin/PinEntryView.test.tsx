import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { PIN_CONFIG } from '../../src/services/storage/types';

const mockOnCancel = jest.fn();
const mockOnSuccess = jest.fn();
const mockVerifyPin = jest.fn();
let mockAuthState = 'ENABLED';

jest.mock('../../src/services', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  useUtils: () => ({ date: { countdown: () => '' } }),
  PinAuthState: { UNKNOWN: 'UNKNOWN' },
  usePinAuth: () => ({
    authState: mockAuthState,
    isLocked: false,
    remainingLockSeconds: 0,
    failedAttempts: 0,
    verifyPin: mockVerifyPin,
    biometricState: { type: 'FaceID' },
  }),
  PIN_CONFIG: jest.requireActual('../../src/services/storage/types').PIN_CONFIG,
}));

jest.mock('../../src/theme/rtl', () => ({ useDirectionStyle: () => ({}) }));

// The icon set pulls in untransformed native SVG libraries; only behaviour is under test here.
jest.mock('../../src/components/Icon', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const stubView = () => createElement(View);
  return { AquaIcon: { logo: stubView, chevronBack: () => createElement(Text, null, 'back') } };
});

jest.mock('../../src/components/Button/AquaButton', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, TouchableOpacity } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    AquaButton: {
      tertiary: ({ text, onPress }: { text: string; onPress: () => void }) =>
        createElement(TouchableOpacity, { onPress }, createElement(Text, null, text)),
    },
  };
});

jest.mock('../../src/components/Pin/PinDots', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    PinDots: ({ filledCount }: { filledCount: number }) =>
      createElement(Text, null, `filled:${filledCount}`),
  };
});

jest.mock('../../src/components/send/AquaNumpad', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, TouchableOpacity, View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */

  return {
    AquaNumpad: ({
      onKeyPress,
      leftAction,
    }: {
      onKeyPress: (key: { type: 'number'; value: string }) => void;
      leftAction: { label?: string; accessibilityLabel?: string; onPress: () => void } | null;
    }) =>
      createElement(
        View,
        null,
        createElement(
          TouchableOpacity,
          { onPress: () => onKeyPress({ type: 'number', value: '1' }) },
          createElement(Text, null, 'digit'),
        ),
        leftAction &&
          createElement(
            TouchableOpacity,
            { onPress: leftAction.onPress },
            createElement(Text, null, leftAction.label ?? leftAction.accessibilityLabel),
          ),
      ),
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PinEntryView } = require('../../src/components/Pin/PinEntryView');

const VERIFY_DEFER_MS = 100;

const enterFullPin = async (press: () => Promise<void>) => {
  for (let i = 0; i < PIN_CONFIG.PIN_LENGTH; i++) await press();
};

describe('PinEntryView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = 'ENABLED';
    mockVerifyPin.mockResolvedValue(true);
  });

  it('is committed from the last digit until the check settles, then hands the passcode over', async () => {
    const onVerifyingChange = jest.fn();
    let settleVerification: (accepted: boolean) => void = () => {};
    mockVerifyPin.mockReturnValue(
      new Promise<boolean>(resolve => {
        settleVerification = resolve;
      }),
    );
    jest.useFakeTimers();
    const { getByText } = await render(
      <PinEntryView
        onSuccess={mockOnSuccess}
        onCancel={mockOnCancel}
        onVerifyingChange={onVerifyingChange}
      />,
    );

    expect(onVerifyingChange).toHaveBeenLastCalledWith(false);

    await enterFullPin(() => fireEvent.press(getByText('digit')));

    // The check is deferred, so this is the window a cancel could otherwise slip through.
    expect(onVerifyingChange).toHaveBeenLastCalledWith(true);
    await fireEvent.press(getByText('back'));
    expect(mockOnCancel).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(VERIFY_DEFER_MS);
    });

    await fireEvent.press(getByText('back'));
    expect(mockOnCancel).not.toHaveBeenCalled();

    await act(async () => {
      settleVerification(true);
    });

    expect(mockOnSuccess).toHaveBeenCalledTimes(1);
    expect(onVerifyingChange).toHaveBeenLastCalledWith(false);
    jest.useRealTimers();
  });

  it('says the passcode state is unreadable instead of opening the wallet', async () => {
    mockAuthState = 'UNKNOWN';
    const { getByText } = await render(<PinEntryView onSuccess={mockOnSuccess} />);

    expect(getByText('pinScreenReadError')).toBeTruthy();
  });

  it('reports a failed check as unreadable, clears the dots, and does not unlock', async () => {
    mockVerifyPin.mockRejectedValue(new Error('PIN state is unreadable'));
    jest.useFakeTimers();
    const { getByText, queryByText } = await render(
      <PinEntryView onSuccess={mockOnSuccess} onRecover={jest.fn()} />,
    );

    expect(queryByText('pinScreenReadError')).toBeNull();
    await enterFullPin(() => fireEvent.press(getByText('digit')));
    expect(getByText(`filled:${PIN_CONFIG.PIN_LENGTH}`)).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(VERIFY_DEFER_MS);
    });

    expect(mockOnSuccess).not.toHaveBeenCalled();
    expect(getByText('pinScreenReadError')).toBeTruthy();
    expect(getByText('filled:0')).toBeTruthy();
    // The state still reads ENABLED, which the phrase check would refuse.
    expect(queryByText('pinUnlockWithSeedButton')).toBeNull();
    jest.useRealTimers();
  });

  it('offers the seed phrase unlock while the PIN state is unreadable', async () => {
    mockAuthState = 'UNKNOWN';
    const onRecover = jest.fn();
    const { getByText } = await render(
      <PinEntryView onSuccess={mockOnSuccess} onRecover={onRecover} />,
    );

    await fireEvent.press(getByText('pinUnlockWithSeedButton'));

    expect(onRecover).toHaveBeenCalledTimes(1);
  });

  it('hides the seed phrase unlock while the PIN state is readable', async () => {
    const { queryByText } = await render(
      <PinEntryView onSuccess={mockOnSuccess} onRecover={jest.fn()} />,
    );

    expect(queryByText('pinUnlockWithSeedButton')).toBeNull();
  });

  it('offers no way out when the host passes no cancel', async () => {
    const { queryByText } = await render(<PinEntryView onSuccess={mockOnSuccess} />);

    expect(queryByText('cancel')).toBeNull();
    expect(queryByText('authScreenUnlockWithBiometricsButton')).toBeNull();
  });

  it('puts the biometric unlock in the cancel slot of an undismissable entry', async () => {
    const onBiometricUnlock = jest.fn();
    const { getByText } = await render(
      <PinEntryView onSuccess={mockOnSuccess} onBiometricUnlock={onBiometricUnlock} />,
    );

    await fireEvent.press(getByText('authScreenUnlockWithBiometricsButton'));

    expect(onBiometricUnlock).toHaveBeenCalledTimes(1);
  });
});
