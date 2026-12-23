import { Routes } from '../../src/navigation/types';

type Route = { name: string };

const mockDispatch = jest.fn();
const mockOnPaymentLinkOpened = jest.fn();
let mockCurrentRoute: Route = { name: Routes.SPLASH };
let mockStateListener: () => void = () => {};
let mockUrlListener: (event: { url: string }) => void = () => {};

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  navigationRef: {
    isReady: () => true,
    getCurrentRoute: () => mockCurrentRoute,
    addListener: (_event: string, listener: () => void) => {
      mockStateListener = listener;
      return () => {};
    },
    dispatch: (action: unknown) => mockDispatch(action),
  },
}));
// Ships ESM that jest's transformIgnorePatterns does not cover; same action shapes as the library.
jest.mock('@react-navigation/native', () => ({
  StackActions: {
    push: (name: string, params?: object) => ({ type: 'PUSH', payload: { name, params } }),
    replace: (name: string, params?: object) => ({ type: 'REPLACE', payload: { name, params } }),
  },
}));
jest.mock('../../src/services/appService', () => ({
  appService: { getCurrentWallet: () => ({ id: 'w1' }), subscribe: () => () => {} },
}));
jest.mock('../../src/services/pin/appLockState', () => ({
  appLockState: { isLocked: () => false, subscribe: () => () => {} },
}));
jest.mock('../../src/services/backup/BackupReminderService', () => ({
  backupReminderService: {
    onPaymentLinkOpened: () => mockOnPaymentLinkOpened(),
    setLaunchLinkCheck: jest.fn(),
  },
}));
jest.mock('react-native', () => ({
  I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }) },
  Linking: {
    addEventListener: (_event: string, listener: (event: { url: string }) => void) => {
      mockUrlListener = listener;
      return { remove: () => {} };
    },
    getInitialURL: () => Promise.resolve(null),
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { deepLinkService } = require('../../src/services/deepLink/DeepLinkService');
/* eslint-enable @typescript-eslint/no-require-imports */

const LINK = 'bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

const navigateTo = (name: string) => {
  mockCurrentRoute = { name };
  mockStateListener();
};

beforeEach(() => {
  deepLinkService.dispose();
  mockDispatch.mockClear();
  mockOnPaymentLinkOpened.mockClear();
  mockCurrentRoute = { name: Routes.SPLASH };
  deepLinkService.init();
});

afterAll(() => deepLinkService.dispose());

test.each<[string, string[], string | null]>([
  ['replaces the reminder shown before Home', [Routes.WALLET_BACKUP], 'REPLACE'],
  ['pushes over Home', [Routes.HOME], 'PUSH'],
  ['waits behind the passcode', [Routes.CHECK_PIN], null],
])('a payment link %s', (_, visited, actionType) => {
  visited.forEach(navigateTo);
  mockUrlListener({ url: LINK });
  // Even while it waits, the link has taken this load from the reminder.
  expect(mockOnPaymentLinkOpened).toHaveBeenCalledTimes(1);

  if (actionType === null) {
    expect(mockDispatch).not.toHaveBeenCalled();
  } else {
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0][0]).toMatchObject({
      type: actionType,
      payload: { name: Routes.SEND_ASSET },
    });
  }
});
