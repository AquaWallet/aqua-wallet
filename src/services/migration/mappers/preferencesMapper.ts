import { getDefaultExchangeSource } from '../../price/utils';
import {
  AppSettingKeys,
  FeatureFlagKeys,
  WalletSettingKeys,
  type AppSettingKey,
  type FeatureFlagKey,
} from '../../settings/keys';
import {
  AutoLockDurations,
  BlockExplorers,
  isValidCurrencyCode,
  isValidDisplayUnit,
  isValidExchangeRateSource,
  isValidLanguageCode,
  type AssetPreferences,
} from '../../settings/types';
import { Asset, WALLET_ASSET_IDS, type AssetId } from '../../wallet/types';
import type {
  FlutterPrefEntry,
  FlutterPrefValue,
  PlannedSettingWrite,
  PreferenceOutcome,
  PreferencesMapperContext,
  SettingsMigrationPlan,
} from '../types';

/** Flutter's preference names as the native reader returns them, the `flutter.` prefix stripped. */
export const FLUTTER_PREF_KEYS = {
  theme: 'theme',
  darkMode: 'dark_mode',
  botevMode: 'botev_mode',
  languageCode: 'language_code',
  exchangeRate: 'exchange_rate',
  priceSource: 'price_source',
  displayUnits: 'display_units',
  blockExplorer: 'block_explorer',
  region: 'region',
  userAssets: 'user_assets',
  balanceHidden: 'balance_hidden',
  biometric: 'biometric',
  autoLockAfter: 'auto_lock_after',
  walletBackedUp: 'wallet_backed_up',
  lightningWarning: 'lightning_receive_warning_displayed',
  altUsdtWarning: 'non_liquid_usdt_receive_warning_displayed',
  jan3CardExpanded: 'jan3_card_expanded',
  directPegIn: 'direct_peg_in',
  electrumBtcUrl: 'custom_electrum_btc_url',
  electrumLiquidUrl: 'custom_electrum_liquid_url',
  electrumEnabled: 'customElectrumUrlEnabled',
  lnurlWithdraw: 'lnurl_withdraw_enabled',
  notifications: 'notifications_enabled',
  mockMarketplaceTiles: 'marketplaceTilesMockDataEnabled',
} as const;

const K = FLUTTER_PREF_KEYS;

/** The `from` of a language that came from the platform locale rather than a Flutter key. */
export const PLATFORM_LOCALE_SOURCE = 'platformLocale';

// Written by Flutter's multi-wallet migration and never read back by Flutter itself.
const WALLET_ASSET_LIST = /^user_assets_[0-9a-f]{8}$/;

/** Known Flutter keys with no aqua-neo counterpart; anything else unmapped is `unknown`. */
const DROPPED_PREF_KEYS: ReadonlySet<string> = new Set([
  'isFirstRun',
  'env',
  'has_transacted',
  'hidden_languages',
  'enabled_conversion_currencies',
  'transaction_notifications',
  'txn_db_restore_reminder',
  'has_seen_lightning_address_welcome_screen',
  'backup_reminder_hint_last_shown',
  'backup_flow_last_shown',
  'user_testnet_assets',
  'user_regtest_assets',
  'swap_order_version',
  'transaction_version',
  'multiple_onramps',
  'status_indicator',
  'poker_chip_sweep_enabled',
  'activate_subaccounts_enabled',
  'force_boltz_failed_normal_swap_enabled',
  'fake_broadcasts_enabled',
  'throw_aqua_broadcast_error_enabled',
  'db_export_enabled',
  'force_aqua_node_not_synced_enabled',
  'changelly_usdt_swaps_enabled',
  'btc_direct_enabled',
  'lendASatMockDataEnabled',
  // Debug toggle added in v0.5.4+275.
  'debug_ln_swap_referral_id_enabled',
  // Pointed only the JAN3 account API at staging; aqua-neo's ankaraEnvironment would also take the
  // Lightning swap hosts from the staging config.
  'jan3StagingEnabled',
]);
const DROPPED_PREF_PATTERNS: readonly RegExp[] = [/^user_assets_(testnet|regtest)_/, /^btcPrice/];

// Flutter fell back to the phone's language only among the languages its picker shows.
const FLUTTER_PICKER_LANGUAGES: ReadonlySet<string> = new Set([
  'sq',
  'ar',
  'ca',
  'zh',
  'en',
  'fr',
  'de',
  'it',
  'pl',
  'pt',
  'sr',
  'es',
]);

const THEME_MODES: Readonly<Record<string, 'light' | 'dark' | 'system'>> = {
  light: 'light',
  dark: 'dark',
  botev: 'dark',
  system: 'system',
};

const SECONDS_PER_MINUTE = 60;
const ISO_REGION = /^[A-Z]{2}$/;
const CURRENCY_GROUP = 'referenceCurrency';
const ELECTRUM_GROUP = 'customElectrumServer';

const APP_BOOLEANS: ReadonlyArray<readonly [string, AppSettingKey]> = [
  [K.lightningWarning, AppSettingKeys.lightningWarningDisplayed],
  [K.altUsdtWarning, AppSettingKeys.altUsdtWarningDisplayed],
  [K.jan3CardExpanded, AppSettingKeys.jan3CardExpanded],
  [K.directPegIn, AppSettingKeys.directPegInEnabled],
];

// Developer toggles carry over only when on; off is aqua-neo's default already.
const ENABLED_FLAGS: ReadonlyArray<readonly [string, FeatureFlagKey, string]> = [
  [K.electrumEnabled, FeatureFlagKeys.customElectrumUrlEnabled, 'true'],
  [K.lnurlWithdraw, FeatureFlagKeys.lnurlWithdrawEnabled, 'true'],
  [K.notifications, FeatureFlagKeys.notifications, 'true'],
  [K.mockMarketplaceTiles, FeatureFlagKeys.mockMarketplaceTiles, 'true'],
];

type PrefType = FlutterPrefValue['type'];
type PrefOf<T extends PrefType> = Extract<FlutterPrefValue, { type: T }>['value'];

function parseRegionIso(json: string): string | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const iso = (parsed as { ISO?: unknown }).ISO;
    if (typeof iso !== 'string') return null;
    const upper = iso.toUpperCase();
    return ISO_REGION.test(upper) ? upper : null;
  } catch {
    return null;
  }
}

/**
 * One slot per non-BTC wallet asset, in Manage Assets' encoding (visible at `order > 0`, hidden
 * as `-(slot + 1)`): Flutter's assets in Flutter order, then the ones aqua-neo cannot hide, then
 * the rest hidden.
 */
function buildAssetPreferences(flutterIds: readonly string[]): {
  preferences: AssetPreferences;
  warnings: string[];
} {
  const warnings: string[] = [];
  const listed: AssetId[] = [];
  for (const flutterId of flutterIds) {
    const asset = Asset.fromLiquidId(flutterId);
    if (asset.isUnknown()) {
      if (!warnings.includes(`assetUnknown:${flutterId}`))
        warnings.push(`assetUnknown:${flutterId}`);
    } else if (!asset.isBTC() && !listed.includes(asset.id)) {
      listed.push(asset.id);
    }
  }

  const candidates = WALLET_ASSET_IDS.map(id => Asset.fromId(id))
    .filter(asset => !asset.isBTC())
    .sort((a, b) => a.order - b.order);
  const enabled = listed.filter(id => candidates.some(asset => asset.id === id));
  const alwaysVisible = candidates.filter(
    asset => !asset.isRemovable() && !enabled.includes(asset.id),
  );
  const hidden = candidates.filter(asset => asset.isRemovable() && !enabled.includes(asset.id));

  const preferences: AssetPreferences = {};
  let slot = 1;
  for (const id of enabled) {
    preferences[id] = { order: slot };
    slot++;
  }
  for (const asset of alwaysVisible) {
    preferences[asset.id] = { order: slot };
    slot++;
    warnings.push(`assetAlwaysVisible:${asset.id}`);
  }
  for (const asset of hidden) {
    preferences[asset.id] = { order: -(slot + 1) };
    slot++;
  }
  return { preferences, warnings };
}

export function mapPreferences(
  prefs: Record<string, FlutterPrefEntry>,
  context: PreferencesMapperContext,
): SettingsMigrationPlan {
  const writes: PlannedSettingWrite[] = [];
  const warnings: string[] = [];
  const outcomes: Record<string, PreferenceOutcome> = {};
  let restoreBiometric = false;

  const settle = (key: string, outcome: PreferenceOutcome): void => {
    if (prefs[key] !== undefined && outcomes[key] === undefined) outcomes[key] = outcome;
  };
  const invalid = (key: string, warning: string): void => {
    outcomes[key] = 'invalid';
    warnings.push(warning);
  };
  const plan = (write: PlannedSettingWrite): void => {
    writes.push(write);
    write.from.forEach(source => settle(source, 'migrated'));
  };
  // A value of the wrong type, or one the reader could not decode, is reported and never written.
  const read = <T extends PrefType>(key: string, type: T): PrefOf<T> | undefined => {
    const entry = prefs[key];
    if (entry === undefined) return undefined;
    if (entry.type !== type) {
      invalid(
        key,
        entry.type === 'unreadable' ? `prefUnreadable:${key}` : `prefTypeMismatch:${key}`,
      );
      return undefined;
    }
    // T is still abstract here, so the conditional type behind PrefOf<T> can't be resolved
    // against it structurally; the cast to PrefOf<T> is not derivable from the check above.
    return (entry as Extract<FlutterPrefValue, { type: T }>).value as unknown as
      | PrefOf<T>
      | undefined;
  };

  const theme = read(K.theme, 'string');
  if (theme !== undefined) {
    const themeKey = theme.toLowerCase();
    // An indexed lookup on a plain object also matches inherited keys like `constructor`; those
    // are never valid theme names, so only an own property counts.
    const mode = Object.prototype.hasOwnProperty.call(THEME_MODES, themeKey)
      ? THEME_MODES[themeKey]
      : undefined;
    if (mode)
      plan({ scope: 'wallet', key: WalletSettingKeys.themeMode, value: mode, from: [K.theme] });
    else invalid(K.theme, 'themeUnknown');
  } else if (prefs[K.theme] === undefined) {
    // Installs from before the `theme` string kept two booleans instead.
    const legacyDark = [K.darkMode, K.botevMode].find(key => read(key, 'bool') === true);
    if (legacyDark) {
      plan({
        scope: 'wallet',
        key: WalletSettingKeys.themeMode,
        value: 'dark',
        from: [legacyDark],
      });
    }
  }
  settle(K.darkMode, 'noEffect');
  settle(K.botevMode, 'noEffect');

  const language = read(K.languageCode, 'string');
  if (language !== undefined) {
    if (isValidLanguageCode(language)) {
      plan({ scope: 'app', key: AppSettingKeys.language, value: language, from: [K.languageCode] });
    } else {
      invalid(K.languageCode, `languageUnsupported:${language}`);
    }
  } else if (prefs[K.languageCode] === undefined) {
    const fromLocale = context.platformLocale?.slice(0, 2).toLowerCase();
    if (
      fromLocale !== undefined &&
      fromLocale !== 'en' &&
      FLUTTER_PICKER_LANGUAGES.has(fromLocale) &&
      isValidLanguageCode(fromLocale)
    ) {
      plan({
        scope: 'app',
        key: AppSettingKeys.language,
        value: fromLocale,
        from: [PLATFORM_LOCALE_SOURCE],
      });
      warnings.push(`languageFromPlatformLocale:${fromLocale}`);
    }
  }

  const currency = read(K.exchangeRate, 'string')?.toUpperCase();
  const source = read(K.priceSource, 'string')?.toUpperCase();
  if (currency !== undefined) {
    if (isValidCurrencyCode(currency)) {
      const usableSource =
        source !== undefined && isValidExchangeRateSource(source) ? source : undefined;
      if (source !== undefined && usableSource === undefined) {
        invalid(K.priceSource, `priceSourceUnknown:${source}`);
      }
      plan({
        scope: 'wallet',
        key: WalletSettingKeys.referenceCurrency,
        value: currency,
        from: [K.exchangeRate],
        group: CURRENCY_GROUP,
      });
      plan({
        scope: 'wallet',
        key: WalletSettingKeys.priceSource,
        value: usableSource ?? getDefaultExchangeSource(currency),
        from: usableSource ? [K.priceSource] : [K.exchangeRate],
        group: CURRENCY_GROUP,
      });
    } else {
      invalid(K.exchangeRate, `currencyUnsupported:${currency}`);
      settle(K.priceSource, 'noEffect');
    }
  } else if (source !== undefined) {
    settle(K.priceSource, 'noEffect');
    warnings.push('priceSourceWithoutCurrency');
  }

  const displayUnit = read(K.displayUnits, 'string');
  if (displayUnit !== undefined) {
    if (isValidDisplayUnit(displayUnit)) {
      plan({
        scope: 'wallet',
        key: WalletSettingKeys.displayUnit,
        value: displayUnit,
        from: [K.displayUnits],
      });
    } else {
      invalid(K.displayUnits, 'displayUnitUnknown');
    }
  }

  const explorer = read(K.blockExplorer, 'string');
  if (explorer !== undefined) {
    const match = BlockExplorers.find(
      candidate => candidate.domain.toLowerCase() === explorer.toLowerCase(),
    );
    if (match)
      plan({
        scope: 'wallet',
        key: WalletSettingKeys.blockExplorer,
        value: match.id,
        from: [K.blockExplorer],
      });
    else invalid(K.blockExplorer, 'explorerUnknown');
  }

  const regionJson = read(K.region, 'string');
  if (regionJson !== undefined) {
    const iso = parseRegionIso(regionJson);
    if (iso) plan({ scope: 'wallet', key: WalletSettingKeys.region, value: iso, from: [K.region] });
    else invalid(K.region, 'regionMalformed');
  }

  const balanceHidden = read(K.balanceHidden, 'bool');
  if (balanceHidden !== undefined) {
    plan({
      scope: 'wallet',
      key: WalletSettingKeys.balanceVisibility,
      value: balanceHidden ? 'hidden' : 'visible',
      from: [K.balanceHidden],
    });
  }

  const backedUp = read(K.walletBackedUp, 'bool');
  // Flutter keeps one flag for every wallet, so it names the backed-up wallet only when there is
  // one; with several, none is marked and each keeps its reminder until its own backup quiz.
  if (backedUp === true && context.walletIds.length > 1) {
    settle(K.walletBackedUp, 'noEffect');
    warnings.push('backedUpNotApplied');
  } else if (backedUp !== undefined) {
    plan({
      scope: 'wallet',
      key: WalletSettingKeys.isBackedUp,
      value: String(backedUp),
      from: [K.walletBackedUp],
    });
  }

  const autoLockMinutes = read(K.autoLockAfter, 'int');
  if (autoLockMinutes !== undefined) {
    if (Number.isInteger(autoLockMinutes) && autoLockMinutes >= 0) {
      const seconds = autoLockMinutes * SECONDS_PER_MINUTE;
      // Never keep the phone unlocked longer than the user chose.
      const duration = Math.max(...AutoLockDurations.filter(candidate => candidate <= seconds));
      plan({
        scope: 'app',
        key: AppSettingKeys.autoLockDuration,
        value: String(duration),
        from: [K.autoLockAfter],
      });
    } else {
      invalid(K.autoLockAfter, 'autoLockUnknown');
    }
  }

  for (const [flutterKey, key] of APP_BOOLEANS) {
    const value = read(flutterKey, 'bool');
    if (value !== undefined) plan({ scope: 'app', key, value: String(value), from: [flutterKey] });
  }

  // Flutter connects to a custom server whenever a URL is stored; its flag only shows the row.
  const electrumUrls: Array<{ flutterKey: string; key: AppSettingKey; url: string }> = [];
  for (const [flutterKey, key] of [
    [K.electrumBtcUrl, AppSettingKeys.customElectrumServerBtcUrl],
    [K.electrumLiquidUrl, AppSettingKeys.customElectrumServerLiquidUrl],
  ] as const) {
    const url = read(flutterKey, 'string');
    if (url === undefined) continue;
    if (url.trim() === '') settle(flutterKey, 'noEffect');
    else electrumUrls.push({ flutterKey, key, url });
  }
  for (const { flutterKey, key, url } of electrumUrls) {
    plan({ scope: 'app', key, value: url, from: [flutterKey], group: ELECTRUM_GROUP });
  }
  if (electrumUrls.length > 0) {
    plan({
      scope: 'app',
      key: AppSettingKeys.customElectrumServerEnabled,
      value: 'true',
      from: electrumUrls.map(({ flutterKey }) => flutterKey),
      group: ELECTRUM_GROUP,
    });
  }

  for (const [flutterKey, key, value] of ENABLED_FLAGS) {
    const enabled = read(flutterKey, 'bool');
    if (enabled === true) plan({ scope: 'flag', key, value, from: [flutterKey] });
    else if (enabled === false) settle(flutterKey, 'noEffect');
  }

  const biometric = read(K.biometric, 'bool');
  if (biometric === true && context.pinMigrated) {
    restoreBiometric = true;
    settle(K.biometric, 'migrated');
  } else if (biometric === true) {
    settle(K.biometric, 'noEffect');
    warnings.push('biometricWithoutPin');
  } else if (biometric === false) {
    settle(K.biometric, 'noEffect');
  }

  // Flutter reads only user_assets. Its multi-wallet upgrade copied that list to
  // user_assets_<walletId> once and removed it; what user_assets holds since is what the user
  // edited. A copy stands in only while user_assets is absent, and is never merged in.
  const walletCopies = Object.keys(prefs)
    .filter(key => WALLET_ASSET_LIST.test(key))
    .sort();
  const assetLists = (prefs[K.userAssets] !== undefined ? [K.userAssets] : walletCopies)
    .map(key => ({ key, ids: read(key, 'stringList') }))
    .filter((entry): entry is { key: string; ids: string[] } => entry.ids !== undefined);
  assetLists.filter(({ ids }) => ids.length === 0).forEach(({ key }) => settle(key, 'noEffect'));
  const filledLists = assetLists.filter(({ ids }) => ids.length > 0);
  if (filledLists.length > 0) {
    const assets = buildAssetPreferences(filledLists.flatMap(({ ids }) => ids));
    plan({
      scope: 'app',
      key: AppSettingKeys.assetPreferences,
      value: JSON.stringify(assets.preferences),
      from: filledLists.map(({ key }) => key),
    });
    warnings.push(...assets.warnings);
  }

  const mapped = new Set<string>(Object.values(K));
  for (const key of Object.keys(prefs)) {
    if (outcomes[key] !== undefined) continue;
    if (mapped.has(key) || WALLET_ASSET_LIST.test(key)) outcomes[key] = 'noEffect';
    else if (DROPPED_PREF_KEYS.has(key) || DROPPED_PREF_PATTERNS.some(pattern => pattern.test(key)))
      outcomes[key] = 'dropped';
    else outcomes[key] = 'unknown';
  }

  const walletWrites = writes.filter(write => write.scope === 'wallet').length;
  if (walletWrites > 0 && context.walletIds.length === 0) warnings.push('noWalletsForSettings');
  const tally = (outcome: PreferenceOutcome): number =>
    Object.values(outcomes).filter(value => value === outcome).length;

  return {
    writes,
    walletIds: [...context.walletIds],
    restoreBiometric,
    outcomes,
    counts: {
      app: writes.filter(write => write.scope === 'app').length,
      wallet: walletWrites,
      wallets: context.walletIds.length,
      flags: writes.filter(write => write.scope === 'flag').length,
      biometric: restoreBiometric ? 1 : 0,
      dropped: tally('dropped'),
      unknown: tally('unknown'),
      invalid: tally('invalid'),
    },
    warnings,
  };
}
