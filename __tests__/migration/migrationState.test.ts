import { databaseService, TABLES } from '../../src/services/database';
import { readEavRow, upsertEavRow } from '../../src/services/settings/eav';
import { FLUTTER_MIGRATION_STATE_KEY } from '../../src/services/settings/keys';
import { appSettingsService } from '../../src/services/settings/AppSettingsService';
import {
  emptyMigrationState,
  isDomainResolved,
  readMigrationState,
  resetMigrationState,
  writeMigrationState,
} from '../../src/services/migration/migrationState';
import { logger } from '../../src/utils/logger';

describe('flutterMigration state row', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
    appSettingsService.clearCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('starts empty, round-trips through app_settings, and resets', async () => {
    expect(await readMigrationState()).toEqual(emptyMigrationState());

    const state = emptyMigrationState();
    state.secure = {
      status: 'done',
      attempts: 1,
      at: 1,
      counts: { wallets: 2 },
      walletIds: ['73c5da0a'],
    };
    await writeMigrationState(state);

    expect(await readMigrationState()).toEqual(state);
    expect(await readEavRow(TABLES.appSettings, null, FLUTTER_MIGRATION_STATE_KEY)).toBe(
      JSON.stringify(state),
    );

    await resetMigrationState();
    expect(await readMigrationState()).toEqual(emptyMigrationState());
  });

  it('falls back to the empty state on an unreadable row', async () => {
    await upsertEavRow(TABLES.appSettings, null, FLUTTER_MIGRATION_STATE_KEY, '{not json');
    expect(await readMigrationState()).toEqual(emptyMigrationState());

    await upsertEavRow(TABLES.appSettings, null, FLUTTER_MIGRATION_STATE_KEY, '{"version":2}');
    expect(await readMigrationState()).toEqual(emptyMigrationState());
  });

  it('is ignored by the typed app settings without a warning', async () => {
    const warn = jest.spyOn(logger, 'warn');
    await writeMigrationState(emptyMigrationState());
    await appSettingsService.getSettings();
    expect(warn).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Unknown app setting'),
    );
  });

  it('treats done, notNeeded and failed as resolved, never pending or unsupported', () => {
    for (const status of ['pending', 'unsupported'] as const) {
      expect(isDomainResolved({ status, attempts: 2 })).toBe(false);
    }
    for (const status of ['done', 'notNeeded', 'failed'] as const) {
      expect(isDomainResolved({ status, attempts: 1 })).toBe(true);
    }
  });
});
