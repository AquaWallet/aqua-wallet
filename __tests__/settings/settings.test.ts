/**
 * Settings layer safety-net suite — real SQL via the node:sqlite-backed
 * nitro-sqlite mock. Exercises AppSettingsService, WalletSettingsService, and
 * FeatureFlagsService end-to-end on the shared EAV tables: defaults, write →
 * read → observe round-trips, per-wallet scoping, foreign-row handling, and
 * the setCurrentWallet overlap guard.
 */

// FeatureFlagsService retries its config fetch on connectivity, which reaches the native
// NetInfo stack; the settings layer under test never depends on it.
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => true },
}));

import { databaseService, TABLES } from '../../src/services/database';
import { appSettingsService } from '../../src/services/settings/AppSettingsService';
import { walletSettingsService } from '../../src/services/settings/WalletSettingsService';
import { featureFlagsService } from '../../src/services/settings/FeatureFlagsService';
import {
  AppSettingKeys,
  WalletSettingKeys,
  FeatureFlagKeys,
  FEATURE_FLAG_PREFIX,
  REMOTE_OVERRIDE_PREFIX,
} from '../../src/services/settings/keys';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WALLET_SETTINGS,
  type AppSettings,
} from '../../src/services/settings/types';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import { ExchangeRateSource } from '../../src/services/price/exchangeTypes';
import { logger } from '../../src/utils/logger';
import { SWAP_KEY_NEXT_INDEX } from '../../src/services/settings/internalWalletProps';
import {
  AnkaraEnvironment,
  getAnkaraEnvironment,
  getCustomRequestHeader,
  setAnkaraEnvironment,
  setCustomRequestHeader,
} from '../../src/config/ankaraConfig';
import {
  AQUA_ANKARA_PROD_API_URL,
  AQUA_ANKARA_STAGING_API_URL,
  getAnkaraBaseUrl,
  getAnkaraLocalApiUrl,
} from '../../src/config/urls';

/** Let queued microtasks/timers (async reactive emissions) settle. */
const flushAsync = async (ticks = 5): Promise<void> => {
  for (let i = 0; i < ticks; i++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
};

const waitFor = async (predicate: () => boolean, timeoutMs = 2000): Promise<void> => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor: condition not met within timeout');
    }
    await new Promise<void>(resolve => setTimeout(resolve, 5));
  }
};

describe('Settings layer (real SQL via node:sqlite mock)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
    // Let stale reactive re-queries (from prior tests' subscriptions) settle
    // before clearing the in-memory caches, so they can't repopulate them late.
    await flushAsync();
    appSettingsService.clearCache();
    walletSettingsService.clearCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('AppSettingsService', () => {
    it('returns DEFAULT_APP_SETTINGS on an empty store', async () => {
      const settings = await appSettingsService.getSettings();
      expect(settings).toEqual(DEFAULT_APP_SETTINGS);
    });

    it('write → read → observe round-trip; unsubscribe stops emissions', async () => {
      const emissions: AppSettings[] = [];
      const sub = appSettingsService.observeAll().subscribe(s => emissions.push(s));

      await waitFor(() => emissions.length >= 1);
      expect(emissions[0]).toEqual(DEFAULT_APP_SETTINGS); // initial emission = defaults

      await appSettingsService.setValue(AppSettingKeys.directPegInEnabled, 'true');
      await appSettingsService.setValue(
        AppSettingKeys.customElectrumServerBtcUrl,
        'ssl://btc.example.com:50002',
      );

      // Intermediate emissions may be coalesced (latest-wins run token) — only
      // the final state is load-bearing.
      await waitFor(() => {
        const last = emissions[emissions.length - 1];
        return (
          last !== undefined &&
          last.directPegInEnabled === true &&
          last.customElectrumServerBtcUrl === 'ssl://btc.example.com:50002'
        );
      });

      const settings = await appSettingsService.getSettings();
      expect(settings.directPegInEnabled).toBe(true);
      expect(settings.customElectrumServerBtcUrl).toBe('ssl://btc.example.com:50002');
      expect(settings.languageCode).toBe(DEFAULT_APP_SETTINGS.languageCode); // untouched key keeps default

      sub.unsubscribe();
      const countAfterUnsubscribe = emissions.length;
      await appSettingsService.setValue(AppSettingKeys.jan3CardExpanded, 'false');
      await flushAsync();
      expect(emissions.length).toBe(countAfterUnsubscribe); // closed subscription never emits
    });

    it('ignores feature_/remote_override_ rows silently but warns on unknown prop names', async () => {
      const warnSpy = jest.spyOn(logger, 'warn');
      const appWarns = () => warnSpy.mock.calls.filter(call => call[0] === 'AppSettingsService');

      await featureFlagsService.setFlag('someDevToggle', true);
      await databaseService.mutate([TABLES.appSettings], async tx => {
        tx.execute('INSERT INTO app_settings (prop_name, prop_value) VALUES (?, ?)', [
          `${REMOTE_OVERRIDE_PREFIX}ln_address`,
          'true',
        ]);
      });

      appSettingsService.clearCache();
      const settings = await appSettingsService.getSettings();
      expect(settings).toEqual(DEFAULT_APP_SETTINGS); // foreign rows never leak into typed settings
      expect(appWarns()).toHaveLength(0);

      await databaseService.mutate([TABLES.appSettings], async tx => {
        tx.execute('INSERT INTO app_settings (prop_name, prop_value) VALUES (?, ?)', [
          'legacyUnknownKey',
          'whatever',
        ]);
      });
      appSettingsService.clearCache();
      await appSettingsService.getSettings();

      expect(
        appWarns().some(call =>
          String(call[1]).includes('Unknown app setting propName: legacyUnknownKey'),
        ),
      ).toBe(true);
    });

    it('stores several settings in one change and reports only the rows that exist', async () => {
      const mutate = jest.spyOn(databaseService, 'mutate');
      await appSettingsService.setValues([
        { key: AppSettingKeys.language, value: 'es' },
        { key: AppSettingKeys.autoLockDuration, value: '1800' },
      ]);
      expect(mutate).toHaveBeenCalledTimes(1);

      await featureFlagsService.setFlag('someDevToggle', true);
      expect(await appSettingsService.getStoredValues()).toEqual({
        language: 'es',
        autoLockDuration: '1800',
      });
      expect(await appSettingsService.getSettings()).toMatchObject({
        languageCode: 'es',
        autoLockDuration: 1800,
      });
    });
  });

  describe('WalletSettingsService', () => {
    it('isolates settings per wallet and returns pure defaults for an unknown wallet', async () => {
      await walletSettingsService.setValue(
        'walletA',
        WalletSettingKeys.displayUnit,
        DisplayUnit.Sats,
      );
      await walletSettingsService.setValue(
        'walletB',
        WalletSettingKeys.displayUnit,
        DisplayUnit.Bits,
      );
      await walletSettingsService.setValue(
        'walletB',
        WalletSettingKeys.referenceCurrency,
        CurrencyCode.EUR,
      );

      const a = await walletSettingsService.getSettings('walletA');
      expect(a.displayUnit).toBe(DisplayUnit.Sats);
      expect(a.referenceCurrency).toBe(DEFAULT_WALLET_SETTINGS.referenceCurrency); // never B's EUR
      expect(a.themeMode).toBe(DEFAULT_WALLET_SETTINGS.themeMode);

      const b = await walletSettingsService.getSettings('walletB');
      expect(b.displayUnit).toBe(DisplayUnit.Bits);
      expect(b.referenceCurrency).toBe(CurrencyCode.EUR);

      expect(await walletSettingsService.getSettings('unknownWallet')).toEqual(
        DEFAULT_WALLET_SETTINGS,
      );
    });

    it('skips bookkeeping rows such as the swap-key counter, without a warning', async () => {
      const warnSpy = jest.spyOn(logger, 'warn');
      await databaseService.mutate([TABLES.walletSettings], async tx => {
        tx.execute(
          'INSERT INTO wallet_settings (wallet_id, prop_name, prop_value) VALUES (?, ?, ?)',
          ['wKeys', SWAP_KEY_NEXT_INDEX, '42'],
        );
      });

      expect(await walletSettingsService.getSettings('wKeys')).toEqual(DEFAULT_WALLET_SETTINGS);
      expect(warnSpy.mock.calls.filter(call => call[0] === 'WalletSettingsService')).toEqual([]);
    });

    it('round-trips typed keys, upserts one row per key, and deleteValue resets to default', async () => {
      await walletSettingsService.setValue('w1', WalletSettingKeys.displayUnit, DisplayUnit.Sats);
      await walletSettingsService.setValue('w1', WalletSettingKeys.displayUnit, DisplayUnit.Bits);

      const rows = await databaseService.query(
        'SELECT prop_value FROM wallet_settings WHERE wallet_id = ? AND prop_name = ?',
        ['w1', WalletSettingKeys.displayUnit],
      );
      expect(rows).toHaveLength(1); // ON CONFLICT upsert — no duplicate rows
      expect(String(rows[0].prop_value)).toBe(DisplayUnit.Bits);

      await walletSettingsService.setReferenceCurrency(
        'w1',
        CurrencyCode.EUR,
        ExchangeRateSource.KRAKEN,
      );
      let s = await walletSettingsService.getSettings('w1');
      expect(s.displayUnit).toBe(DisplayUnit.Bits);
      expect(s.referenceCurrency).toBe(CurrencyCode.EUR);
      expect(s.priceSource).toBe(ExchangeRateSource.KRAKEN);

      await walletSettingsService.deleteValue('w1', WalletSettingKeys.priceSource);
      s = await walletSettingsService.getSettings('w1');
      expect(s.priceSource).toBe(DEFAULT_WALLET_SETTINGS.priceSource); // reset to default
      expect(s.referenceCurrency).toBe(CurrencyCode.EUR); // untouched

      // backupReminderSnoozedUntil is stored as a string but read back as a number
      await walletSettingsService.setValue(
        'w1',
        WalletSettingKeys.backupReminderSnoozedUntil,
        String(1754000000000),
      );
      s = await walletSettingsService.getSettings('w1');
      expect(s.backupReminderSnoozedUntil).toBe(1754000000000);
    });

    it('setCurrentWallet: a later overlapping switch wins (stale switch must not clobber)', async () => {
      await walletSettingsService.setValue(
        'raceA',
        WalletSettingKeys.displayUnit,
        DisplayUnit.Sats,
      );
      await walletSettingsService.setValue(
        'raceB',
        WalletSettingKeys.displayUnit,
        DisplayUnit.Bits,
      );

      const p1 = walletSettingsService.setCurrentWallet('raceA');
      const p2 = walletSettingsService.setCurrentWallet('raceB');
      await Promise.all([p1, p2]);

      expect(walletSettingsService.getCurrentSettings().displayUnit).toBe(DisplayUnit.Bits);
      // Give the abandoned 'raceA' continuation every chance to clobber late.
      await flushAsync();
      expect(walletSettingsService.getCurrentSettings().displayUnit).toBe(DisplayUnit.Bits);
    });

    it("stores several settings of one wallet in one change and reports only that wallet's rows", async () => {
      await walletSettingsService.setValues('w1', [
        { key: WalletSettingKeys.themeMode, value: 'dark' },
        { key: WalletSettingKeys.region, value: 'MX' },
      ]);
      await walletSettingsService.setValue('w2', WalletSettingKeys.themeMode, 'light');
      await databaseService.mutate([TABLES.walletSettings], async tx => {
        tx.execute(
          'INSERT INTO wallet_settings (wallet_id, prop_name, prop_value) VALUES (?, ?, ?)',
          ['w1', SWAP_KEY_NEXT_INDEX, '42'],
        );
      });

      expect(await walletSettingsService.getStoredValues('w1')).toEqual({
        themeMode: 'dark',
        region: 'MX',
      });
      expect((await walletSettingsService.getSettings('w1')).themeMode).toBe('dark');
    });

    it('reads a region saved as LN as XL', async () => {
      await walletSettingsService.setValue('w1', WalletSettingKeys.region, 'LN');

      expect((await walletSettingsService.getSettings('w1')).region).toBe('XL');
    });
  });

  describe('FeatureFlagsService', () => {
    it('getFlag falls back to the default when unset; setFlag persists under the feature_ prefix', async () => {
      expect(await featureFlagsService.getFlag('neverSet')).toBe(false);
      expect(await featureFlagsService.getFlag('neverSet', true)).toBe(true);

      await featureFlagsService.setFlag('myToggle', true);
      expect(await featureFlagsService.getFlag('myToggle')).toBe(true);

      const rows = await databaseService.query(
        'SELECT prop_name, prop_value FROM app_settings WHERE prop_name = ?',
        [`${FEATURE_FLAG_PREFIX}myToggle`],
      );
      expect(rows).toHaveLength(1);
      expect(String(rows[0].prop_value)).toBe('true');

      await featureFlagsService.setFlag('myToggle', false);
      expect(await featureFlagsService.getFlag('myToggle', true)).toBe(false); // stored value beats default
    });

    it('getStoredFlag returns the stored row, or null when the flag was never set', async () => {
      expect(await featureFlagsService.getStoredFlag('ankaraEnvironment')).toBeNull();
      await featureFlagsService.setStringFlag('ankaraEnvironment', 'staging');
      expect(await featureFlagsService.getStoredFlag('ankaraEnvironment')).toBe('staging');
    });

    it('custom request header: set applies to the request cache and clears on empty, without logging the value', async () => {
      const logSpy = jest.spyOn(logger, 'log');
      expect(await featureFlagsService.getCustomRequestHeader()).toBeNull();

      await featureFlagsService.setCustomRequestHeader('  secret-header-value  ');
      expect(await featureFlagsService.getCustomRequestHeader()).toBe('secret-header-value');
      expect(getCustomRequestHeader()).toBe('secret-header-value');

      await featureFlagsService.setCustomRequestHeader('   ');
      expect(await featureFlagsService.getCustomRequestHeader()).toBeNull();
      expect(getCustomRequestHeader()).toBeNull();
      const rows = await databaseService.query(
        'SELECT prop_name FROM app_settings WHERE prop_name = ?',
        [`${FEATURE_FLAG_PREFIX}customRequestHeader`],
      );
      expect(rows).toHaveLength(0);

      const logged = logSpy.mock.calls.map(call => JSON.stringify(call));
      expect(logged.some(line => line.includes('secret-header-value'))).toBe(false);
    });

    it('preload applies the stored custom request header', async () => {
      await featureFlagsService.setCustomRequestHeader('from-a-previous-launch');
      setCustomRequestHeader(null);

      await featureFlagsService.preload();
      expect(getCustomRequestHeader()).toBe('from-a-previous-launch');
    });

    describe('preload of the stored Ankara environment', () => {
      const globalRef = globalThis as unknown as { __DEV__: boolean };
      const originalDev = globalRef.__DEV__;

      afterEach(() => {
        globalRef.__DEV__ = originalDev;
        setAnkaraEnvironment(AnkaraEnvironment.PROD);
      });

      it.each([
        {
          stored: 'local',
          dev: false,
          applied: AnkaraEnvironment.PROD,
          baseUrl: AQUA_ANKARA_PROD_API_URL,
        },
        {
          stored: 'local',
          dev: true,
          applied: AnkaraEnvironment.LOCAL,
          baseUrl: getAnkaraLocalApiUrl(),
        },
        {
          stored: 'staging',
          dev: false,
          applied: AnkaraEnvironment.STAGING,
          baseUrl: AQUA_ANKARA_STAGING_API_URL,
        },
      ])(
        'applies a stored "$stored" as "$applied" when __DEV__ is $dev',
        async ({ stored, dev, applied, baseUrl }) => {
          await featureFlagsService.setStringFlag(FeatureFlagKeys.ankaraEnvironment, stored);
          globalRef.__DEV__ = dev;

          await featureFlagsService.preload();

          expect(getAnkaraEnvironment()).toBe(applied);
          expect(getAnkaraBaseUrl()).toBe(baseUrl);
          expect(await featureFlagsService.getAnkaraEnvironment()).toBe(applied);
        },
      );
    });
  });
});
