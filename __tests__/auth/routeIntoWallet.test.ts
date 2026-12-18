import { AppState, type AppStateStatus } from 'react-native';
import { routeIntoWallet } from '../../src/screens/shared/routeIntoWallet';
import { Routes } from '../../src/navigation/types';

const mockStatus = { authState: 'DISABLED' };
const mockBiometric = { isEnabled: false, isAvailable: false };
const mockRecordAuthentication = jest.fn();
const mockAuthenticateWithBiometric = jest.fn();

jest.mock('../../src/services/pin', () => ({
  PinAuthState: { DISABLED: 'DISABLED', ENABLED: 'ENABLED', LOCKED: 'LOCKED', UNKNOWN: 'UNKNOWN' },
  isPinRequired: (authState: string) => authState !== 'DISABLED',
  pinAuthService: {
    getStatus: () => mockStatus,
    getBiometricState: () => mockBiometric,
    recordAuthentication: () => mockRecordAuthentication(),
    authenticateWithBiometric: () => mockAuthenticateWithBiometric(),
  },
}));

const mockTakeLoadDecision = jest.fn();
const mockEndLoad = jest.fn();

jest.mock('../../src/services/backup', () => ({
  backupReminderService: {
    takeLoadDecision: (walletId: string) => mockTakeLoadDecision(walletId),
    endLoad: (reason: string) => mockEndLoad(reason),
  },
}));

const navigation = () => ({ replace: jest.fn(), reset: jest.fn() });
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const homeWithReminder = (walletId: string) => ({
  index: 1,
  routes: [{ name: Routes.HOME }, { name: Routes.WALLET_BACKUP, params: { walletId } }],
});
type Nav = Parameters<typeof routeIntoWallet>[0];
// The preset's AppState mock defines currentState as a jest.fn, which replaceProperty refuses.
const setAppState = (state: AppStateStatus) => {
  (AppState as { currentState: AppStateStatus }).currentState = state;
};

describe('routeIntoWallet', () => {
  beforeEach(() => {
    mockStatus.authState = 'DISABLED';
    mockBiometric.isEnabled = false;
    mockBiometric.isAvailable = false;
    mockRecordAuthentication.mockClear();
    mockAuthenticateWithBiometric.mockClear();
    mockTakeLoadDecision.mockReset();
    mockEndLoad.mockClear();
    mockTakeLoadDecision.mockResolvedValue(false);
    setAppState('active');
  });

  it('opens Home directly when no passcode is set', () => {
    const nav = navigation();
    routeIntoWallet(nav as unknown as Nav);
    expect(nav.replace).toHaveBeenCalledWith(Routes.HOME);
  });

  it('puts the passcode screen in front of Home when a passcode is set', () => {
    mockStatus.authState = 'ENABLED';
    const nav = navigation();

    routeIntoWallet(nav as unknown as Nav);

    expect(nav.replace).toHaveBeenCalledTimes(1);
    const [route, params] = nav.replace.mock.calls[0];
    expect(route).toBe(Routes.CHECK_PIN);
    expect(params).toMatchObject({ mode: 'verify', canCancel: false });
    expect(params.allowBiometricUnlock).toBeUndefined();
    expect(nav.reset).not.toHaveBeenCalled();

    params.onSuccess();
    expect(mockRecordAuthentication).toHaveBeenCalledTimes(1);
    expect(nav.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: Routes.HOME }] });
  });

  it('keeps a locked passcode in front of Home too', () => {
    mockStatus.authState = 'LOCKED';
    const nav = navigation();
    routeIntoWallet(nav as unknown as Nav);
    expect(nav.replace.mock.calls[0][0]).toBe(Routes.CHECK_PIN);
  });

  it('keeps an unreadable passcode state in front of Home', () => {
    mockStatus.authState = 'UNKNOWN';
    const nav = navigation();
    routeIntoWallet(nav as unknown as Nav);
    expect(nav.replace.mock.calls[0][0]).toBe(Routes.CHECK_PIN);
    expect(nav.replace.mock.calls[0][1]).toMatchObject({ canCancel: false });
  });

  it('still offers biometrics when the passcode state could not be read', async () => {
    mockStatus.authState = 'UNKNOWN';
    mockBiometric.isEnabled = true;
    mockBiometric.isAvailable = true;
    mockAuthenticateWithBiometric.mockResolvedValue(true);
    const nav = navigation();

    await routeIntoWallet(nav as unknown as Nav);

    expect(mockAuthenticateWithBiometric).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith(Routes.HOME);
  });

  describe('with usable biometrics', () => {
    beforeEach(() => {
      mockStatus.authState = 'ENABLED';
      mockBiometric.isEnabled = true;
      mockBiometric.isAvailable = true;
    });

    it('opens Home straight after a successful prompt, without moving the logo', async () => {
      mockAuthenticateWithBiometric.mockResolvedValue(true);
      const alignLogoWithPasscode = jest.fn(() => Promise.resolve());
      const nav = navigation();

      await routeIntoWallet(nav as unknown as Nav, { alignLogoWithPasscode });

      expect(mockRecordAuthentication).toHaveBeenCalledTimes(1);
      expect(nav.replace).toHaveBeenCalledWith(Routes.HOME);
      expect(alignLogoWithPasscode).not.toHaveBeenCalled();
    });

    it('moves the logo, then fades in a passcode that offers a biometric retry after a failed prompt', async () => {
      mockAuthenticateWithBiometric.mockResolvedValue(false);
      let finishAlignment = () => {};
      const alignLogoWithPasscode = jest.fn(
        () => new Promise<void>(resolve => (finishAlignment = resolve)),
      );
      const nav = navigation();

      const routed = routeIntoWallet(nav as unknown as Nav, { alignLogoWithPasscode });
      await Promise.resolve();
      expect(alignLogoWithPasscode).toHaveBeenCalledTimes(1);
      expect(nav.replace).not.toHaveBeenCalled();

      finishAlignment();
      await routed;
      expect(mockRecordAuthentication).not.toHaveBeenCalled();
      expect(nav.replace).toHaveBeenCalledWith(
        Routes.CHECK_PIN,
        expect.objectContaining({
          canCancel: false,
          noTransition: true,
          fadeInContent: true,
          allowBiometricUnlock: true,
        }),
      );
    });

    it('waits for the foreground before prompting when routing starts in the background', async () => {
      setAppState('background');
      let emitAppState: (state: AppStateStatus) => void = () => {};
      const remove = jest.fn();
      jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        emitAppState = listener;
        return { remove };
      });
      mockAuthenticateWithBiometric.mockResolvedValue(true);
      const nav = navigation();

      const routed = routeIntoWallet(nav as unknown as Nav);
      emitAppState('inactive');
      await Promise.resolve();
      expect(mockAuthenticateWithBiometric).not.toHaveBeenCalled();
      expect(nav.replace).not.toHaveBeenCalled();

      emitAppState('active');
      await routed;
      expect(remove).toHaveBeenCalledTimes(1);
      expect(mockAuthenticateWithBiometric).toHaveBeenCalledTimes(1);
      expect(mockRecordAuthentication).toHaveBeenCalledTimes(1);
      expect(nav.replace).toHaveBeenCalledWith(Routes.HOME);
    });
  });

  describe('backup reminder', () => {
    const homeAlone = { index: 0, routes: [{ name: Routes.HOME }] };

    it.each([true, false])('without a passcode, opens Home (reminder due: %s)', async isDue => {
      mockTakeLoadDecision.mockResolvedValue(isDue);
      const nav = navigation();
      await routeIntoWallet(nav as unknown as Nav, { walletId: 'w1' });

      if (isDue) expect(nav.reset).toHaveBeenCalledWith(homeWithReminder('w1'));
      else expect(nav.replace).toHaveBeenCalledWith(Routes.HOME);
    });

    it('ends the load without reading any wallet when there is no current wallet', async () => {
      const nav = navigation();
      await routeIntoWallet(nav as unknown as Nav);

      expect(mockTakeLoadDecision).not.toHaveBeenCalled();
      expect(mockEndLoad).toHaveBeenCalledTimes(1);
      expect(nav.replace).toHaveBeenCalledWith(Routes.HOME);
    });

    it('decides after the passcode, and opens the wallet once when it is entered again', async () => {
      mockStatus.authState = 'ENABLED';
      let resolveDecision: (isDue: boolean) => void = () => {};
      mockTakeLoadDecision.mockReturnValueOnce(new Promise(r => (resolveDecision = r)));
      const nav = navigation();
      await routeIntoWallet(nav as unknown as Nav, { walletId: 'w1' });
      expect(mockTakeLoadDecision).not.toHaveBeenCalled();
      const { onSuccess } = nav.replace.mock.calls[0][1];

      onSuccess();
      onSuccess();
      resolveDecision(true);
      await flush();

      expect(nav.reset).toHaveBeenCalledTimes(1);
      expect(nav.reset).toHaveBeenCalledWith(homeWithReminder('w1'));
    });

    it('lets the passcode open the wallet again when navigating failed', async () => {
      mockStatus.authState = 'ENABLED';
      const nav = navigation();
      nav.reset.mockImplementationOnce(() => {
        throw new Error('navigation failed');
      });
      await routeIntoWallet(nav as unknown as Nav, { walletId: 'w1' });
      const { onSuccess } = nav.replace.mock.calls[0][1];

      onSuccess();
      await flush();
      onSuccess();
      await flush();

      expect(nav.reset).toHaveBeenCalledTimes(2);
      expect(nav.reset).toHaveBeenLastCalledWith(homeAlone);
    });
  });
});
