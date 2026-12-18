import {
  mapPreferences,
  PLATFORM_LOCALE_SOURCE,
} from '../../src/services/migration/mappers/preferencesMapper';
import type {
  FlutterPrefEntry,
  PlannedSettingWrite,
  PreferencesMapperContext,
} from '../../src/services/migration/types';
import { AssetLiquidId } from '../../src/services/wallet/types';

const ID1 = '73c5da0a';
const ID2 = 'b8688df1';

const str = (value: string): FlutterPrefEntry => ({ type: 'string', value });
const bool = (value: boolean): FlutterPrefEntry => ({ type: 'bool', value });
const int = (value: number): FlutterPrefEntry => ({ type: 'int', value });
const list = (...value: string[]): FlutterPrefEntry => ({ type: 'stringList', value });

const context = (overrides: Partial<PreferencesMapperContext> = {}): PreferencesMapperContext => ({
  walletIds: [ID1, ID2],
  pinMigrated: false,
  platformLocale: 'en-US',
  ...overrides,
});

/** `scope:key` -> stored value. */
const writesOf = (writes: readonly PlannedSettingWrite[]): Record<string, string> =>
  Object.fromEntries(writes.map(write => [`${write.scope}:${write.key}`, write.value]));

const assetPreferencesOf = (writes: readonly PlannedSettingWrite[]): unknown =>
  JSON.parse(writes.find(write => write.key === 'assetPreferences')?.value ?? 'null');

describe('mapPreferences', () => {
  it('maps every setting the fixture with non-default settings carries', () => {
    const plan = mapPreferences(
      {
        theme: str('dark'),
        language_code: str('es'),
        exchange_rate: str('EUR'),
        price_source: str('KRAKEN'),
        display_units: str('Sats'),
        block_explorer: str('mempool.space'),
        region: str(JSON.stringify({ Name: 'Mexico', ISO: 'MX' })),
        balance_hidden: bool(true),
        direct_peg_in: bool(true),
        user_assets: list(AssetLiquidId.LBTC, AssetLiquidId.MEX),
        isFirstRun: bool(false),
        auto_lock_after: int(10),
        has_seen_lightning_address_welcome_screen: bool(true),
        transaction_version: int(4),
        swap_order_version: int(2),
        btcPrice: str('{}'),
        btcPriceCurrency: str('{}'),
        btcPriceHistory: str('{}'),
      },
      context(),
    );

    const rest = writesOf(plan.writes);
    delete rest['app:assetPreferences'];
    expect(rest).toEqual({
      'wallet:themeMode': 'dark',
      'app:language': 'es',
      'wallet:referenceCurrency': 'EUR',
      'wallet:priceSource': 'KRAKEN',
      'wallet:displayUnit': 'Sats',
      'wallet:blockExplorer': 'mempool',
      'wallet:region': 'MX',
      'wallet:balanceVisibility': 'hidden',
      'app:directPegInEnabled': 'true',
      'app:autoLockDuration': '300',
    });
    // L-USDt was off in Flutter; aqua-neo cannot hide it, so it gets a visible slot after the others.
    expect(assetPreferencesOf(plan.writes)).toEqual({
      lbtc: { order: 1 },
      mexas: { order: 2 },
      'usdt-liquid': { order: 3 },
      depix: { order: -5 },
      eurx: { order: -6 },
    });
    expect(plan.walletIds).toEqual([ID1, ID2]);
    expect(plan.outcomes).toMatchObject({
      theme: 'migrated',
      user_assets: 'migrated',
      isFirstRun: 'dropped',
    });
    expect(plan.counts).toMatchObject({
      app: 4,
      wallet: 7,
      wallets: 2,
      flags: 0,
      dropped: 7,
      unknown: 0,
      invalid: 0,
    });
    expect(plan.warnings).toEqual(['assetAlwaysVisible:usdt-liquid']);
  });

  it.each<[Record<string, FlutterPrefEntry>, string | undefined]>([
    [{ theme: str('botev') }, 'dark'],
    [{ theme: str('system') }, 'system'],
    [{ dark_mode: bool(true) }, 'dark'],
    [{ botev_mode: bool(true) }, 'dark'],
    [{ theme: str('light'), dark_mode: bool(true) }, 'light'],
    [{ dark_mode: bool(false) }, undefined],
    [{ theme: str('constructor') }, undefined],
  ])('theme %j becomes %s', (prefs, themeMode) => {
    expect(writesOf(mapPreferences(prefs, context()).writes)['wallet:themeMode']).toBe(themeMode);
  });

  it('copies a supported language and falls back to the phone language the way Flutter did', () => {
    expect(
      writesOf(mapPreferences({ language_code: str('pt') }, context()).writes)['app:language'],
    ).toBe('pt');

    const czech = mapPreferences(
      { language_code: str('cs') },
      context({ platformLocale: 'es-ES' }),
    );
    expect(czech.writes).toEqual([]);
    expect(czech.warnings).toContain('languageUnsupported:cs');

    const fromPhone = mapPreferences({}, context({ platformLocale: 'es-MX' }));
    expect(fromPhone.writes).toEqual([
      { scope: 'app', key: 'language', value: 'es', from: [PLATFORM_LOCALE_SOURCE] },
    ]);
    expect(fromPhone.warnings).toEqual(['languageFromPlatformLocale:es']);

    // Bulgarian sits behind Flutter's hidden-languages flag, so Flutter showed English there.
    for (const platformLocale of ['bg-BG', 'en-GB', 'ja-JP', null]) {
      expect(mapPreferences({}, context({ platformLocale })).writes).toEqual([]);
    }
  });

  it.each<[string, string]>([
    ['sq-AL', 'sq'],
    ['ar-SA', 'ar'],
    ['ca-ES', 'ca'],
    ['zh-Hans-CN', 'zh'],
    ['fr-FR', 'fr'],
    ['de-DE', 'de'],
    ['it-IT', 'it'],
    ['pl-PL', 'pl'],
    ['pt-BR', 'pt'],
    ['sr-Latn-RS', 'sr'],
    ['es-MX', 'es'],
  ])(
    'phone language %s falls back to %s when Flutter never stored a language_code',
    (platformLocale, code) => {
      expect(mapPreferences({}, context({ platformLocale })).writes).toEqual([
        { scope: 'app', key: 'language', value: code, from: [PLATFORM_LOCALE_SOURCE] },
      ]);
    },
  );

  it('moves the currency and its price source together', () => {
    const noSource = mapPreferences({ exchange_rate: str('eur') }, context());
    expect(writesOf(noSource.writes)).toEqual({
      'wallet:referenceCurrency': 'EUR',
      'wallet:priceSource': 'KRAKEN',
    });
    expect(noSource.writes.every(write => write.group === 'referenceCurrency')).toBe(true);

    const oddSource = mapPreferences(
      { exchange_rate: str('USD'), price_source: str('MTGOX') },
      context(),
    );
    expect(writesOf(oddSource.writes)['wallet:priceSource']).toBe('BITSTAMP');
    expect(oddSource.outcomes.price_source).toBe('invalid');

    const noCurrency = mapPreferences({ price_source: str('KRAKEN') }, context());
    expect(noCurrency.writes).toEqual([]);
    expect(noCurrency.warnings).toEqual(['priceSourceWithoutCurrency']);

    const unsupported = mapPreferences(
      { exchange_rate: str('ARS'), price_source: str('KRAKEN') },
      context(),
    );
    expect(unsupported.writes).toEqual([]);
    expect(unsupported.warnings).toContain('currencyUnsupported:ARS');
  });

  it.each<[number, string]>([
    [0, '0'],
    [1, '60'],
    [10, '300'],
    [30, '1800'],
    [45, '1800'],
    [60, '3600'],
    [600, '3600'],
  ])(
    'auto-lock after %i minutes becomes %s seconds, never longer than before',
    (minutes, seconds) => {
      expect(
        writesOf(mapPreferences({ auto_lock_after: int(minutes) }, context()).writes)[
          'app:autoLockDuration'
        ],
      ).toBe(seconds);
    },
  );

  it("builds the asset map from Flutter's own list, with a slot for each asset", () => {
    const flutter = {
      user_assets: list(AssetLiquidId.LBTC, AssetLiquidId.USDt),
      [`user_assets_${ID1}`]: list(AssetLiquidId.DePix, AssetLiquidId.LBTC, 'ffff', 'btc'),
      [`user_assets_testnet_${ID1}`]: list(AssetLiquidId.EURx),
    };
    const plan = mapPreferences(flutter, context());

    // The per-wallet copy is the list from before the multi-wallet upgrade: DePix, hidden since,
    // must stay hidden.
    const assets = assetPreferencesOf(plan.writes) as Record<string, { order: number }>;
    expect(assets).toMatchObject({ lbtc: { order: 1 }, 'usdt-liquid': { order: 2 } });
    expect(assets.depix.order).toBeLessThan(0);
    expect(plan.writes.find(write => write.key === 'assetPreferences')?.from).toEqual([
      'user_assets',
    ]);
    expect(plan.warnings).toEqual([]);
    expect(plan.outcomes[`user_assets_${ID1}`]).toBe('noEffect');
    expect(plan.outcomes[`user_assets_testnet_${ID1}`]).toBe('dropped');

    // Only with user_assets gone does the copy stand in, in its own order.
    const { user_assets: _ownList, ...copyOnly } = flutter;
    const fallback = mapPreferences(copyOnly, context());
    expect(assetPreferencesOf(fallback.writes)).toMatchObject({
      depix: { order: 1 },
      lbtc: { order: 2 },
    });
    expect(fallback.warnings).toEqual(['assetUnknown:ffff', 'assetAlwaysVisible:usdt-liquid']);

    // Flutter reseeds its defaults from an empty list, which are aqua-neo's defaults too; the
    // copy does not stand in for it.
    expect(
      mapPreferences(
        { user_assets: list(), [`user_assets_${ID1}`]: list(AssetLiquidId.DePix) },
        context(),
      ).writes,
    ).toEqual([]);
  });

  it('enables a custom Electrum server only when a URL came over and copies enabled developer flags', () => {
    const plan = mapPreferences(
      {
        custom_electrum_btc_url: str('electrum.example.org:50002'),
        custom_electrum_liquid_url: str(''),
        customElectrumUrlEnabled: bool(true),
        lnurl_withdraw_enabled: bool(true),
        notifications_enabled: bool(false),
        jan3StagingEnabled: bool(true),
      },
      context(),
    );

    expect(writesOf(plan.writes)).toEqual({
      'app:customElectrumServerBtcUrl': 'electrum.example.org:50002',
      'app:customElectrumServerEnabled': 'true',
      'flag:customElectrumUrlEnabled': 'true',
      'flag:lnurlWithdrawEnabled': 'true',
    });
    expect(
      plan.writes
        .filter(write => write.scope === 'app')
        .every(write => write.group === 'customElectrumServer'),
    ).toBe(true);
    expect(plan.outcomes).toMatchObject({
      custom_electrum_liquid_url: 'noEffect',
      notifications_enabled: 'noEffect',
      // Flutter's toggle only pointed the JAN3 account API at staging; aqua-neo's would move the
      // Lightning swap hosts too.
      jan3StagingEnabled: 'dropped',
    });
    expect(
      mapPreferences({ customElectrumUrlEnabled: bool(true) }, context()).writes.map(
        write => write.key,
      ),
    ).toEqual(['customElectrumUrlEnabled']);
  });

  it('copies the app-boolean and developer-flag keys no other test touches', () => {
    const plan = mapPreferences(
      {
        lightning_receive_warning_displayed: bool(true),
        non_liquid_usdt_receive_warning_displayed: bool(true),
        jan3_card_expanded: bool(false),
        marketplaceTilesMockDataEnabled: bool(true),
        notifications_enabled: bool(true),
      },
      context(),
    );

    expect(writesOf(plan.writes)).toEqual({
      'app:lightningWarningDisplayed': 'true',
      'app:altUsdtWarningDisplayed': 'true',
      'app:jan3CardExpanded': 'false',
      'flag:mockMarketplaceTiles': 'true',
      'flag:notifications': 'true',
    });
  });

  it('fans per-wallet settings out to the wallets from Flutter, and biometrics follow a migrated passcode', () => {
    const prefs = {
      wallet_backed_up: bool(true),
      backup_flow_last_shown: str('2026-09-23T10:18:22.123456'),
      biometric: bool(true),
    };

    const withPin = mapPreferences(prefs, context({ pinMigrated: true, walletIds: [ID1] }));
    expect(writesOf(withPin.writes)).toEqual({
      'wallet:isBackedUp': 'true',
    });
    expect(withPin.outcomes.backup_flow_last_shown).toBe('dropped');
    expect(withPin.restoreBiometric).toBe(true);
    expect(withPin.counts).toMatchObject({ wallet: 1, wallets: 1, biometric: 1 });

    // Flutter's one flag cannot say which of several wallets was backed up, so none is marked and
    // each keeps its reminder.
    const twoWallets = mapPreferences(prefs, context({ walletIds: [ID1, ID2] }));
    expect(writesOf(twoWallets.writes)['wallet:isBackedUp']).toBeUndefined();
    expect(twoWallets.outcomes.wallet_backed_up).toBe('noEffect');
    expect(twoWallets.warnings).toContain('backedUpNotApplied');
    const notBackedUp = mapPreferences({ wallet_backed_up: bool(false) }, context());
    expect(writesOf(notBackedUp.writes)['wallet:isBackedUp']).toBe('false');

    const noPinNoWallets = mapPreferences(prefs, context({ walletIds: [] }));
    expect(noPinNoWallets.restoreBiometric).toBe(false);
    expect(noPinNoWallets.warnings).toEqual(
      expect.arrayContaining(['biometricWithoutPin', 'noWalletsForSettings']),
    );
    expect(noPinNoWallets.warnings).not.toContain('backedUpNotApplied');
  });

  it('never writes a value of the wrong type or one the reader could not decode, and keeps unknown keys apart', () => {
    const plan = mapPreferences(
      {
        theme: str('dark'),
        balance_hidden: str('true'),
        user_assets: { type: 'unreadable' },
        auto_lock_after: int(2.5),
        region: str('{"Name":"Nowhere"}'),
        block_explorer: str('explorer.example'),
        display_units: str('mBTC'),
        some_future_key: bool(true),
        btcPriceHistory: str('{}'),
      },
      context(),
    );

    expect(plan.writes).toEqual([
      { scope: 'wallet', key: 'themeMode', value: 'dark', from: ['theme'] },
    ]);
    expect(plan.outcomes).toEqual({
      theme: 'migrated',
      balance_hidden: 'invalid',
      user_assets: 'invalid',
      auto_lock_after: 'invalid',
      region: 'invalid',
      block_explorer: 'invalid',
      display_units: 'invalid',
      some_future_key: 'unknown',
      btcPriceHistory: 'dropped',
    });
    expect(plan.warnings).toEqual(
      expect.arrayContaining([
        'prefTypeMismatch:balance_hidden',
        'prefUnreadable:user_assets',
        'autoLockUnknown',
        'regionMalformed',
        'explorerUnknown',
        'displayUnitUnknown',
      ]),
    );
    expect(plan.counts).toMatchObject({ invalid: 6, unknown: 1, dropped: 1 });
  });
});
