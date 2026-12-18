import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { Routes } from '../../src/navigation/types';

const WALLET_A = { id: 'aaaa1111', name: 'Main' };
const WALLET_B = { id: 'bbbb2222', name: 'Spare' };

const mockReset = jest.fn();
const mockDeleteWallet = jest.fn();
let mockWallets = [WALLET_A];

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => ({ reset: mockReset }),
}));
// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({ useRoute: () => ({ params: undefined }) }));
jest.mock('../../src/services', () => ({
  useApp: () => ({
    currentWallet: mockWallets[0],
    wallets: mockWallets,
    deleteWallet: mockDeleteWallet,
  }),
  formatFingerprint: (id: string) => id,
  useAuthGuard: () => ({ withAuth: (action: () => void) => action() }),
  useTranslation: () => ({ t: (key: string) => key }),
  useUtils: () => ({}),
}));
jest.mock('../../src/contexts', () => ({
  ModalType: jest.requireActual('../../src/contexts/ModalContext').ModalType,
  useModal: () => ({
    currentModal: jest.requireActual('../../src/contexts/ModalContext').ModalType.WALLET_DELETE,
    setCurrentModal: jest.fn(),
  }),
}));
// The design-system barrel pulls in untransformed native libraries, so it is stubbed down to plain
// RN primitives; the confirm sheet exposes only its primary action.
jest.mock('../../src/components', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { TouchableOpacity, View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const stubView = () => createElement(View);
  return {
    AQUA_TOP_APP_BAR_CONTENT_TOP: 0,
    AquaIcon: new Proxy({}, { get: () => stubView }),
    AquaListItem: stubView,
    AquaTopAppBar: stubView,
    AquaModalSheet: ({
      visible,
      title,
      onPrimaryButtonPress,
    }: {
      visible: boolean;
      title: string;
      onPrimaryButtonPress: () => void;
    }) =>
      visible
        ? createElement(TouchableOpacity, {
            testID: `${title}-confirm`,
            onPress: onPrimaryButtonPress,
          })
        : null,
  };
});
jest.mock('../../src/screens/shared', () => ({
  WalletProcessType: { DELETE: 'delete' },
  WalletProcessingScreen: () => null,
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { WalletDetailsScreen } = require('../../src/screens/settings/WalletDetailsScreen');
/* eslint-enable @typescript-eslint/no-require-imports */

describe('WalletDetailsScreen deleting a wallet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeleteWallet.mockResolvedValue(undefined);
  });

  it('hands the last wallet to the splash to delete, without deleting it here', async () => {
    mockWallets = [WALLET_A];
    const screen = await render(<WalletDetailsScreen />);

    await act(async () => await fireEvent.press(screen.getByTestId('areYouSure-confirm')));

    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: Routes.SPLASH, params: { deleteWalletId: WALLET_A.id } }],
    });
    expect(mockDeleteWallet).not.toHaveBeenCalled();
  });

  it('deletes one of several wallets in place, without resetting to the splash', async () => {
    mockWallets = [WALLET_A, WALLET_B];
    const screen = await render(<WalletDetailsScreen />);

    await act(async () => await fireEvent.press(screen.getByTestId('areYouSure-confirm')));

    expect(mockDeleteWallet).toHaveBeenCalledWith(WALLET_A.id);
    expect(mockReset).not.toHaveBeenCalled();
  });
});
