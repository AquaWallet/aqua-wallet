/**
 * `app_settings` row prefixes owned by FeatureFlagsService — feature toggles
 * and remote overrides share the app_settings table. Kept here (not in
 * FeatureFlagsService) so AppSettingsService can skip these foreign rows
 * without depending on FeatureFlagsService.
 */
export const FEATURE_FLAG_PREFIX = 'feature_';
export const REMOTE_OVERRIDE_PREFIX = 'remote_override_';
/** `app_settings` row owned by FlutterMigrationService (JSON state, never a typed setting). */
export const FLUTTER_MIGRATION_STATE_KEY = 'flutterMigration';
/** `app_settings` rows owned by MarketplaceService: the last good tiles response per environment and region. */
export const MARKETPLACE_TILES_PREFIX = 'marketplaceTiles_';

export const AppSettingKeys = {
  language: 'language',
  autoLockDuration: 'autoLockDuration',
  assetPreferences: 'assetPreferences',
  lightningWarningDisplayed: 'lightningWarningDisplayed',
  altUsdtWarningDisplayed: 'altUsdtWarningDisplayed',
  jan3CardExpanded: 'jan3CardExpanded',
  directPegInEnabled: 'directPegInEnabled',
  customElectrumServerEnabled: 'customElectrumServerEnabled',
  customElectrumServerBtcUrl: 'customElectrumServerBtcUrl',
  customElectrumServerLiquidUrl: 'customElectrumServerLiquidUrl',
} as const;

export type AppSettingKey = (typeof AppSettingKeys)[keyof typeof AppSettingKeys];

export const WalletSettingKeys = {
  themeMode: 'themeMode',
  themeSkin: 'themeSkin',
  displayUnit: 'displayUnit',
  balanceVisibility: 'balanceVisibility',
  blockExplorer: 'blockExplorer',
  region: 'region',
  referenceCurrency: 'referenceCurrency',
  priceSource: 'priceSource',
  isBackedUp: 'isBackedUp',
  hasReceivedFunds: 'hasReceivedFunds',
  backupReminderSnoozedUntil: 'backupReminderSnoozedUntil',
  backupReminderFirstSkipAt: 'backupReminderFirstSkipAt',
} as const;

export type WalletSettingKey = (typeof WalletSettingKeys)[keyof typeof WalletSettingKeys];

/** Local flag names (the part after `feature_`) shared by the screens that read them and the Flutter import. */
export const FeatureFlagKeys = {
  notifications: 'notifications',
  mockMarketplaceTiles: 'mockMarketplaceTiles',
  customElectrumUrlEnabled: 'customElectrumUrlEnabled',
  lnurlWithdrawEnabled: 'lnurlWithdrawEnabled',
  ankaraEnvironment: 'ankaraEnvironment',
  customRequestHeader: 'customRequestHeader',
  lnSwapSkipCooperativeRefund: 'lnSwapSkipCooperativeRefund',
  bitcoinChipSweepEnabled: 'bitcoinChipSweepEnabled',
  backupReminderCountdown: 'backupReminderCountdown',
} as const;

export type FeatureFlagKey = (typeof FeatureFlagKeys)[keyof typeof FeatureFlagKeys];

export const RemoteFlagKeys = {
  lnAddress: 'ln_address',
  sideShiftBtcLusdt: 'sideshift_btc_lusdt',
} as const;

export type RemoteFlagKey = (typeof RemoteFlagKeys)[keyof typeof RemoteFlagKeys];
