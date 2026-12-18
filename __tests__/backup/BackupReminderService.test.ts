jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => true },
}));

import { AppState, type AppStateStatus } from 'react-native';
import { databaseService } from '../../src/services/database';
import { walletSettingsService } from '../../src/services/settings/WalletSettingsService';
import { WalletSettingKeys } from '../../src/services/settings/keys';
import { BackupReminderService } from '../../src/services/backup/BackupReminderService';

const START = 1_754_000_000_000;
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

let now = START;
let emitAppState: (state: AppStateStatus) => void = () => {};

const settingsOf = (walletId: string) => walletSettingsService.getSettings(walletId);
const fund = (walletId: string) =>
  walletSettingsService.setValue(walletId, WalletSettingKeys.hasReceivedFunds, 'true');

const launch = (): BackupReminderService => {
  const service = new BackupReminderService();
  service.init();
  return service;
};

const launchAndTakeLoad = async (): Promise<BackupReminderService> => {
  const service = launch();
  await service.takeLoadDecision('w1');
  return service;
};

const leaveFor = (ms: number) => {
  emitAppState('background');
  now += ms;
  emitAppState('active');
};

beforeAll(() => databaseService.initialize());

beforeEach(async () => {
  await databaseService.recreateDatabase();
  walletSettingsService.clearCache();
  now = START;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    emitAppState = listener;
    return { remove: jest.fn() };
  });
});

afterEach(() => jest.restoreAllMocks());

describe('loads', () => {
  it('shows once per load for a funded, un-backed-up wallet', async () => {
    await fund('w1');
    const service = launch();

    expect(await service.takeLoadDecision('w1')).toBe(true);
    expect(await service.takeLoadDecision('w1')).toBe(false);
  });

  it('starts a new load only after 5+ minutes in the background', async () => {
    await fund('w1');
    const service = await launchAndTakeLoad();
    const observed: boolean[] = [];
    service.subscribe(({ isLoadPending }) => observed.push(isLoadPending));

    leaveFor(5 * MINUTE - 1);
    emitAppState('inactive');
    now += 10 * MINUTE;
    emitAppState('active');
    expect(service.getLoadState().isLoadPending).toBe(false);

    leaveFor(5 * MINUTE);
    expect(await service.takeLoadDecision('w1')).toBe(true);
    expect(observed).toEqual([false, true, false]);
  });

  it('measures a trip from its own background event (Android Back-exit)', async () => {
    await fund('w1');
    const service = await launchAndTakeLoad();

    emitAppState('background');
    now += 10 * MINUTE;
    emitAppState('background');
    now += 15 * 1000;
    emitAppState('active');
    expect(service.getLoadState().isLoadPending).toBe(false);
  });
});

describe('payment links', () => {
  it('skip the launch load they opened, and the next load shows it', async () => {
    await fund('w1');
    const service = launch();
    let resolveInitialUrl: () => void = () => {};
    service.setLaunchLinkCheck(new Promise<void>(resolve => (resolveInitialUrl = resolve)));

    const decision = service.takeLoadDecision('w1');
    service.onPaymentLinkOpened();
    resolveInitialUrl();
    expect(await decision).toBe(false);

    now += MINUTE;
    leaveFor(5 * MINUTE);
    expect(await service.takeLoadDecision('w1')).toBe(true);
  });

  it('skip a resumed load whether they arrive before or after the foreground event', async () => {
    await fund('w1');
    const service = await launchAndTakeLoad();

    emitAppState('background');
    now += 6 * MINUTE;
    service.onPaymentLinkOpened();
    emitAppState('active');
    expect(service.getLoadState().isLoadPending).toBe(false);

    leaveFor(6 * MINUTE);
    service.onPaymentLinkOpened();
    expect(service.getLoadState().isLoadPending).toBe(false);
  });
});

describe('skips and snoozes', () => {
  it('survive a restart and end on time', async () => {
    await fund('w1');
    await launch().recordSkip('w1');

    now = START + 7 * DAY - 1;
    walletSettingsService.clearCache();
    expect(await launch().takeLoadDecision('w1')).toBe(false);

    now = START + 7 * DAY;
    expect(await launch().takeLoadDecision('w1')).toBe(true);
  });

  it('belong to one wallet only', async () => {
    await fund('w1');
    await fund('w2');
    await launch().recordSkip('w1');

    expect(await launch().takeLoadDecision('w1')).toBe(false);
    expect(await launch().takeLoadDecision('w2')).toBe(true);
  });
});

describe('a load', () => {
  it('that shows the reminder holds the other startup notices for that load only', async () => {
    await fund('w1');
    const service = launch();

    expect(await service.takeLoadDecision('w1')).toBe(true);
    expect(service.getLoadState()).toEqual({ isLoadPending: false, isReminderShownThisLoad: true });

    leaveFor(6 * MINUTE);
    expect(service.getLoadState()).toEqual({ isLoadPending: true, isReminderShownThisLoad: false });
  });

  it('ended without a reminder holds nothing back, and the next load shows it', async () => {
    await fund('w1');
    const service = await launchAndTakeLoad();
    leaveFor(6 * MINUTE);

    service.endLoad('did not land on the Wallet tab');
    expect(service.getLoadState()).toEqual({
      isLoadPending: false,
      isReminderShownThisLoad: false,
    });
    expect(await service.takeLoadDecision('w1')).toBe(false);

    leaveFor(6 * MINUTE);
    expect(await service.takeLoadDecision('w1')).toBe(true);
  });
});

describe('skips being saved', () => {
  it('hold back a load decision that starts before the skip lands (Later after 5+ min away)', async () => {
    await fund('w1');
    const service = await launchAndTakeLoad();
    leaveFor(6 * MINUTE);

    const skip = service.recordSkip('w1');
    const decision = service.takeLoadDecision('w1');
    await skip;
    expect(await decision).toBe(false);
  });

  it('hold back only their own wallet', async () => {
    await fund('w1');
    await fund('w2');
    const service = launch();
    jest
      .spyOn(walletSettingsService, 'setValues')
      .mockImplementationOnce(() => new Promise<void>(() => {}));

    void service.recordSkip('w1');
    expect(await service.takeLoadDecision('w2')).toBe(true);
  });

  it('that fail to save release the load decision and can be retried', async () => {
    await fund('w1');
    const service = await launchAndTakeLoad();
    leaveFor(6 * MINUTE);
    jest.spyOn(walletSettingsService, 'setValues').mockRejectedValueOnce(new Error('disk full'));

    const skip = service.recordSkip('w1');
    const decision = service.takeLoadDecision('w1');
    await expect(skip).rejects.toThrow('disk full');
    expect(await decision).toBe(true);

    await service.recordSkip('w1');
    expect((await settingsOf('w1')).backupReminderSnoozedUntil).toBe(now + 7 * DAY);
  });

  it('persist 7 then 30 days, and are not derived from defaults when the state cannot be read', async () => {
    await fund('w1');
    const service = launch();
    await service.recordSkip('w1');
    expect(await settingsOf('w1')).toMatchObject({
      backupReminderSnoozedUntil: START + 7 * DAY,
      backupReminderFirstSkipAt: START,
    });

    now = START + 7 * DAY;
    walletSettingsService.clearCache();
    jest.spyOn(databaseService, 'query').mockRejectedValueOnce(new Error('disk I/O error'));

    await expect(service.recordSkip('w1')).rejects.toThrow('disk I/O error');
    expect((await settingsOf('w1')).backupReminderFirstSkipAt).toBe(START);

    await service.recordSkip('w1');
    expect(await settingsOf('w1')).toMatchObject({
      backupReminderSnoozedUntil: now + 30 * DAY,
      backupReminderFirstSkipAt: null,
    });
  });
});

test('funds found mid-session make only that wallet due, on the next load', async () => {
  const service = launch();
  expect(await service.takeLoadDecision('w1')).toBe(false);

  const mutate = jest.spyOn(databaseService, 'mutate');
  await walletSettingsService.markHasReceivedFunds('w1');
  await walletSettingsService.markHasReceivedFunds('w1');
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(service.getLoadState().isLoadPending).toBe(false);
  expect((await settingsOf('w2')).hasReceivedFunds).toBe(false);

  leaveFor(6 * MINUTE);
  expect(await service.takeLoadDecision('w1')).toBe(true);
});

test('a load its caller cannot show yet stays pending, unless a payment link takes it', async () => {
  await fund('w1');
  const service = launch();
  expect(await service.takeLoadDecision('w1', () => false)).toBe(false);
  expect(service.getLoadState().isLoadPending).toBe(true);
  expect(await service.takeLoadDecision('w1')).toBe(true);

  leaveFor(6 * MINUTE);
  const decision = service.takeLoadDecision('w1', () => false);
  service.onPaymentLinkOpened();
  expect(await decision).toBe(false);
  expect(service.getLoadState().isLoadPending).toBe(false);
});
