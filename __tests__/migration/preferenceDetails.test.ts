import { mapPreferences } from '../../src/services/migration/mappers/preferencesMapper';
import { describePreferences } from '../../src/services/migration/inspection/preferenceDetails';
import { formatPreferenceDetails } from '../../src/services/migration/MigrationReport';
import type { FlutterPrefEntry } from '../../src/services/migration/types';

const ID1 = '73c5da0a';
const ID2 = 'b8688df1';

describe('describePreferences', () => {
  it('shows each Flutter key, where it went and how aqua-neo compares, per wallet', () => {
    const prefs: Record<string, FlutterPrefEntry> = {
      theme: { type: 'string', value: 'botev' },
      auto_lock_after: { type: 'int', value: 45 },
      exchange_rate: { type: 'string', value: 'EUR' },
      biometric: { type: 'bool', value: true },
      isFirstRun: { type: 'bool', value: false },
      wallet_backed_up: { type: 'bool', value: true },
    };
    const plan = mapPreferences(prefs, {
      walletIds: [ID1, ID2],
      pinMigrated: true,
      platformLocale: 'es-ES',
    });

    const rows = describePreferences({
      prefs,
      plan,
      platformLocale: 'es-ES',
      biometricEnabled: 'true',
      stored: {
        app: { autoLockDuration: '1800', language: 'es' },
        wallets: {
          [ID1]: { themeMode: 'dark', referenceCurrency: 'EUR', priceSource: 'KRAKEN' },
          [ID2]: { themeMode: 'light' },
        },
        flags: {},
      },
    });
    const byKey = Object.fromEntries(rows.map(row => [row.flutterKey, row]));

    expect(byKey.theme).toMatchObject({
      flutterValue: 'botev',
      group: 'wallet',
      targets: ['themeMode (each wallet)'],
      comparison: 'differs',
      facts: ['becomes dark', `aqua-neo themeMode ${ID2}: light`],
    });
    expect(byKey.auto_lock_after).toMatchObject({
      group: 'app',
      comparison: 'identical',
      facts: ['becomes 1800'],
    });
    expect(byKey.exchange_rate).toMatchObject({
      targets: ['referenceCurrency (each wallet)', 'priceSource (each wallet)'],
      comparison: 'absent',
    });
    expect(byKey.biometric).toMatchObject({
      group: 'biometric',
      targets: ['biometric_enabled'],
      comparison: 'identical',
    });
    expect(byKey.isFirstRun).toMatchObject({
      group: 'notMigrated',
      comparison: 'notApplicable',
      facts: ['not migrated by design'],
    });
    expect(byKey.wallet_backed_up).toMatchObject({
      comparison: 'notApplicable',
      facts: [
        'not applied: one flag in the old AQUA for several wallets, so each keeps its backup reminder',
      ],
    });
    expect(byKey.platformLocale).toMatchObject({
      flutterValue: 'es-ES',
      targets: ['language'],
      comparison: 'identical',
    });

    expect(formatPreferenceDetails(rows)).toContain(
      'theme = botev -> themeMode (each wallet): differs',
    );
  });

  it('says so when no wallet or passcode came over for a setting that needs one', () => {
    const prefs: Record<string, FlutterPrefEntry> = {
      display_units: { type: 'string', value: 'Sats' },
      biometric: { type: 'bool', value: true },
    };
    const plan = mapPreferences(prefs, { walletIds: [], pinMigrated: false, platformLocale: null });

    expect(
      describePreferences({
        prefs,
        plan,
        stored: { app: {}, wallets: {}, flags: {} },
        biometricEnabled: null,
        platformLocale: null,
      }),
    ).toEqual([
      {
        flutterKey: 'biometric',
        flutterValue: 'true',
        group: 'notMigrated',
        targets: [],
        comparison: 'notApplicable',
        facts: ['not restored: aqua-neo is not protected by the passcode from the old AQUA'],
      },
      {
        flutterKey: 'display_units',
        flutterValue: 'Sats',
        group: 'wallet',
        targets: ['displayUnit (each wallet)'],
        comparison: 'notApplicable',
        facts: ['no wallet came from the old AQUA'],
      },
    ]);
  });

  it('shows the size, never the text, of a key the migration does not use', () => {
    const prefs: Record<string, FlutterPrefEntry> = {
      btcPriceHistory: { type: 'string', value: '{"USD":[64000.5]}' },
      isFirstRun: { type: 'bool', value: false },
      someFutureKey: { type: 'string', value: 'free text' },
      someFutureList: { type: 'stringList', value: ['a', 'b', 'c'] },
    };
    const plan = mapPreferences(prefs, { walletIds: [], pinMigrated: false, platformLocale: null });

    const rows = describePreferences({
      prefs,
      plan,
      stored: { app: {}, wallets: {}, flags: {} },
      biometricEnabled: null,
      platformLocale: null,
    });

    expect(rows.map(row => [row.flutterKey, row.flutterValue, row.facts])).toEqual([
      ['btcPriceHistory', '(17 chars)', ['not migrated by design']],
      ['isFirstRun', 'false', ['not migrated by design']],
      ['someFutureKey', '(9 chars)', ['unknown to aqua-neo']],
      ['someFutureList', '(3 items)', ['unknown to aqua-neo']],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/USD|free text/);
  });

  it("keeps a personal Electrum server's address out of the rows and the report", () => {
    const prefs: Record<string, FlutterPrefEntry> = {
      custom_electrum_btc_url: { type: 'string', value: 'electrum.example.org:50002' },
      custom_electrum_liquid_url: { type: 'string', value: 'liquid.example.org:995' },
    };
    const plan = mapPreferences(prefs, { walletIds: [], pinMigrated: false, platformLocale: null });

    const rows = describePreferences({
      prefs,
      plan,
      stored: {
        app: { customElectrumServerBtcUrl: 'mine.example.net:50002' },
        wallets: {},
        flags: {},
      },
      biometricEnabled: null,
      platformLocale: null,
    });

    const byKey = Object.fromEntries(rows.map(row => [row.flutterKey, row]));
    expect(byKey.custom_electrum_btc_url).toMatchObject({
      flutterValue: '(26 chars)',
      comparison: 'differs',
      facts: [
        'aqua-neo customElectrumServerBtcUrl: another value',
        'aqua-neo customElectrumServerEnabled: not set',
      ],
    });
    expect(byKey.custom_electrum_liquid_url.comparison).toBe('absent');
    expect(JSON.stringify(rows) + formatPreferenceDetails(rows)).not.toMatch(/example\./);
  });
});
