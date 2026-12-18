/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { render, act, fireEvent } from '@testing-library/react-native';
import { Routes } from '../../src/navigation/types';
import { ModalType } from '../../src/contexts/ModalContext';

type ReminderState = { isLoadPending: boolean; isReminderShownThisLoad: boolean };

let mockReminderState: ReminderState;
const mockReminderListeners = new Set<() => void>();
const setReminderState = (next: ReminderState) => {
  mockReminderState = next;
  mockReminderListeners.forEach(listener => listener());
};
// Resolves the decision the way the service does: the load is taken, and marks a shown reminder.
const decide = (isDue: boolean) => {
  setReminderState({ isLoadPending: false, isReminderShownThisLoad: isDue });
  return isDue;
};
let mockIsDue: boolean;
const mockTakeLoadDecision = jest.fn(async () => decide(mockIsDue));

let mockIsFocused: boolean;
let mockCurrentModal: ModalType;
let mockGiftPromptDue: boolean;
let mockBiometricNoticeDue: boolean;
const mockNavigate = jest.fn();

jest.mock('../../src/navigation', () => ({
  ...jest.requireActual('../../src/navigation/types'),
  useAppNavigation: () => ({
    navigate: mockNavigate,
    isFocused: () => mockIsFocused,
    addListener: () => () => {},
  }),
  useRoute: () => ({ params: undefined }),
  useIsFocused: () => mockIsFocused,
  useNavigationState: () => true,
}));

// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({}));

jest.mock('../../src/services', () => ({
  useConnectionHealth: () => 'healthy',
  useWallet: () => ({ fiatValuation: null, refetch: () => Promise.resolve() }),
  useApp: () => ({
    currentWallet: { id: 'w1', name: 'Wallet' },
    getLiquidNetwork: () => null,
    getBitcoinNetwork: () => null,
  }),
  useUtils: () => ({ format: { fiat: () => '' } }),
  useWalletSettings: () => ({ region: null, balanceVisibility: 'visible', setValue: jest.fn() }),
  useRegisterLightningAddress: jest.fn(),
  useMarketplaceTilesPrefetch: () => jest.fn(),
  useTranslation: () => ({ t: (key: string) => key }),
  useLightningAddress: () => ({ shouldPromptGiftOpen: mockGiftPromptDue }),
  useFlutterMigration: () => ({
    biometricNoticeDue: mockBiometricNoticeDue,
    acknowledgeBiometricNotice: jest.fn(),
  }),
  useBackupReminder: () => ({
    ...require('react').useSyncExternalStore(
      (listener: () => void) => {
        mockReminderListeners.add(listener);
        return () => mockReminderListeners.delete(listener);
      },
      () => mockReminderState,
    ),
    takeLoadDecision: mockTakeLoadDecision,
    endLoad: () => setReminderState({ isLoadPending: false, isReminderShownThisLoad: false }),
  }),
}));

jest.mock('../../src/contexts', () => ({
  ModalType: jest.requireActual('../../src/contexts/ModalContext').ModalType,
  useModal: () => ({ currentModal: mockCurrentModal, setCurrentModal: jest.fn() }),
}));

jest.mock('../../src/services/pin/hooks/usePinAuth', () => ({
  usePinAuth: () => ({ isPinEnabled: false }),
}));

jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({ theme: { type: 'light', colors: new Proxy({}, { get: () => 'black' }) } }),
}));

// Tabs are pressable by their label so a test can switch them.
jest.mock('../../src/components/BottomNavBar/BottomNavBar', () => {
  const { createElement } = require('react');
  const { Pressable, View } = require('react-native');
  return {
    AquaNavBar: ({ items }: { items: { label: string; onTap: () => void }[] }) =>
      createElement(
        View,
        null,
        items.map(({ label, onTap }) =>
          createElement(Pressable, { key: label, testID: label, onPress: onTap }),
        ),
      ),
  };
});

// A visible sheet renders its title, so a test can tell it is on screen. Its onHidden is kept so a
// test can finish the close animation on purpose.
const mockSheetOnHidden = new Map<string, (() => void) | undefined>();
jest.mock('../../src/components', () => {
  const { createElement } = require('react');
  const { Text } = require('react-native');
  return {
    AquaModalSheet: ({
      visible,
      title,
      onHidden,
    }: {
      visible: boolean;
      title: string;
      onHidden?: () => void;
    }) => {
      mockSheetOnHidden.set(title, onHidden);
      return visible ? createElement(Text, null, title) : null;
    },
  };
});

const mockStubs = () => {
  const { createElement } = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => createElement(View) });
};
jest.mock('../../src/components/Icon/AquaIcon', () => ({ AquaIcon: mockStubs() }));
jest.mock('../../src/components/Header/AquaHeader', () => mockStubs());
jest.mock('../../src/components/HealthChecker/AquaHealthChecker', () => ({
  AquaHealthChecker: mockStubs(),
}));
jest.mock('../../src/screens/home/WalletTab', () => mockStubs());
jest.mock('../../src/screens/home/SwapTab', () => mockStubs());
jest.mock('../../src/screens/home/MarketplaceTab', () => mockStubs());
jest.mock('../../src/screens/home/SettingsTab', () => mockStubs());
jest.mock('../../src/hooks', () => ({
  useNavigationBarColor: jest.fn(),
  useIsScreenVisible: () => mockIsFocused,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));

const { HomeScreen } = require('../../src/screens/home/HomeScreen');

const navigatedTo = (route: string) => mockNavigate.mock.calls.some(([target]) => target === route);
const reminderShown = () => navigatedTo(Routes.WALLET_BACKUP);
const reminderPushes = () =>
  mockNavigate.mock.calls.filter(([target]) => target === Routes.WALLET_BACKUP).length;
const giftPromptShown = () => navigatedTo(Routes.LN_ADDRESS_GIFT);
const biometricNoticeShown = (screen: Awaited<ReturnType<typeof render>>) =>
  screen.queryByText('migrationBiometricDisabledTitle') !== null;

// Home counts as appeared after its fallback delay when no transition event arrives.
const renderAppearedHome = async () => {
  jest.useFakeTimers();
  const screen = await render(<HomeScreen />);
  await act(async () => jest.runOnlyPendingTimers());
  jest.useRealTimers();
  return screen;
};

const startNewLoad = async () =>
  await act(async () => setReminderState({ isLoadPending: true, isReminderShownThisLoad: false }));

beforeEach(() => {
  mockReminderState = { isLoadPending: false, isReminderShownThisLoad: false };
  mockIsDue = true;
  mockIsFocused = true;
  mockCurrentModal = ModalType.NONE;
  mockGiftPromptDue = false;
  mockBiometricNoticeDue = false;
  mockNavigate.mockClear();
  mockSheetOnHidden.clear();
  mockTakeLoadDecision.mockClear();
});

describe('a new load after 5+ minutes away', () => {
  it.each([
    [
      'another screen, then pops back to Home',
      async () => {
        mockIsFocused = false;
        return await render(<HomeScreen />);
      },
      async (screen: Awaited<ReturnType<typeof render>>) => {
        mockIsFocused = true;
        await screen.rerender(<HomeScreen />);
      },
    ],
    [
      'the Settings tab, then opens the Wallet tab',
      async () => {
        const screen = await render(<HomeScreen />);
        await fireEvent.press(screen.getByTestId('settings'));
        return screen;
      },
      async (screen: Awaited<ReturnType<typeof render>>) =>
        await fireEvent.press(screen.getByTestId('homeTabWalletTitle')),
    ],
  ])('that lands on %s, shows no reminder', async (_, land, reachWalletTab) => {
    const screen = await land();
    await startNewLoad();

    await reachWalletTab(screen);
    await act(async () => {});
    expect(reminderShown()).toBe(false);
  });

  it('that lands on the Wallet tab under a Home sheet, shows the reminder once it is gone', async () => {
    mockCurrentModal = ModalType.SWAP_COMPLETE;
    const screen = await renderAppearedHome();
    expect(screen.queryByText('homeSwapCompleteTitle')).not.toBeNull();
    await startNewLoad();
    expect(reminderShown()).toBe(false);

    // Closing: currentModal is cleared before the sheet's Modal and blur are gone.
    mockCurrentModal = ModalType.NONE;
    await screen.rerender(<HomeScreen />);
    await act(async () => {});
    expect(reminderShown()).toBe(false);

    await act(async () => mockSheetOnHidden.get('homeSwapCompleteTitle')?.());
    expect(mockTakeLoadDecision).toHaveBeenCalledWith('w1', expect.any(Function));
    expect(reminderPushes()).toBe(1);
  });
});

describe('startup notices', () => {
  it('hold the gift prompt for the reminder, and show it on the next load it is not due', async () => {
    mockGiftPromptDue = true;
    mockReminderState = { isLoadPending: true, isReminderShownThisLoad: false };
    await render(<HomeScreen />);
    await act(async () => {});
    expect(reminderShown()).toBe(true);
    expect(giftPromptShown()).toBe(false);

    mockIsDue = false;
    await startNewLoad();
    expect(giftPromptShown()).toBe(true);
  });

  it('keep a deferred biometric notice back on a later load where the reminder is due again', async () => {
    mockBiometricNoticeDue = true;
    mockReminderState = { isLoadPending: false, isReminderShownThisLoad: true };
    const screen = await renderAppearedHome();
    let finishDecision: () => void = () => {};
    mockTakeLoadDecision.mockImplementationOnce(
      () => new Promise<boolean>(resolve => (finishDecision = () => resolve(decide(true)))),
    );

    await startNewLoad();
    expect(biometricNoticeShown(screen)).toBe(false);

    await act(async () => finishDecision());
    expect(reminderShown()).toBe(true);
    expect(biometricNoticeShown(screen)).toBe(false);
  });

  it('bring deferred notices back on a load where the reminder is not due, biometric notice first', async () => {
    mockBiometricNoticeDue = true;
    mockGiftPromptDue = true;
    mockReminderState = { isLoadPending: false, isReminderShownThisLoad: true };
    const screen = await renderAppearedHome();
    expect(biometricNoticeShown(screen)).toBe(false);
    expect(giftPromptShown()).toBe(false);

    mockIsDue = false;
    await startNewLoad();
    expect(biometricNoticeShown(screen)).toBe(true);
    expect(giftPromptShown()).toBe(false);
  });

  it('let a biometric notice already on screen stay up ahead of the reminder', async () => {
    mockBiometricNoticeDue = true;
    const screen = await renderAppearedHome();
    expect(biometricNoticeShown(screen)).toBe(true);

    await startNewLoad();
    expect(biometricNoticeShown(screen)).toBe(true);
    expect(reminderShown()).toBe(false);
  });
});
