import { DisplayUnit } from '../utils/units';
import { CurrencyCode } from '../utils/types';
import { ExchangeRateSource } from '../price/exchangeTypes';
import type { ThemeMode, ThemeSkin } from '../../theme/theme';
import { deviceLanguageCode, resources, type TranslationKey } from '../../i18n';
import type { TransactionNetwork } from '../transactions/types';
import {
  BLOCKSTREAM_INFO_BASE_URL,
  MEMPOOL_SPACE_BITCOIN_URL,
  MEMPOOL_SPACE_LIQUID_URL,
} from '../../config/urls';

// ============================================
// LANGUAGE
// ============================================

export interface Language {
  code: string;
  name: string;
  nameKey: TranslationKey;
  flagIso: string;
}

export const Languages: Language[] = [
  { code: 'en', name: 'English', nameKey: 'languageSettingsEnglish', flagIso: 'US' },
  { code: 'es', name: 'Español', nameKey: 'languageSettingsSpanish', flagIso: 'ES' },
  { code: 'pt', name: 'Português', nameKey: 'languageSettingsPortugal', flagIso: 'PT' },
  { code: 'bg', name: 'Български', nameKey: 'languageSettingsBulgarian', flagIso: 'BG' },
  { code: 'ca', name: 'Català', nameKey: 'languageSettingsCatalan', flagIso: 'ES' },
  { code: 'sq', name: 'Shqip', nameKey: 'languageSettingsAlbanian', flagIso: 'AL' },
  { code: 'ar', name: 'العربية', nameKey: 'languageSettingsArabic', flagIso: 'SA' },
  { code: 'zh', name: '中文简体', nameKey: 'languageSettingsChineseSimplified', flagIso: 'CN' },
  { code: 'fr', name: 'Français', nameKey: 'languageSettingsFrench', flagIso: 'FR' },
  { code: 'de', name: 'Deutsch', nameKey: 'languageSettingsGerman', flagIso: 'DE' },
  { code: 'it', name: 'Italiano', nameKey: 'languageSettingsItalian', flagIso: 'IT' },
  { code: 'pl', name: 'Polski', nameKey: 'languageSettingsPolish', flagIso: 'PL' },
  { code: 'sr', name: 'Srpski', nameKey: 'languageSettingsSerbian', flagIso: 'RS' },
  { code: 'ja', name: '日本語', nameKey: 'languageSettingsJapanese', flagIso: 'JP' },
];

const translatedLanguageCodes = new Set(Object.keys(resources));

export const getVisibleLanguages = (includeUntranslated: boolean = false): Language[] => {
  return includeUntranslated
    ? Languages
    : Languages.filter(lang => translatedLanguageCodes.has(lang.code));
};

export type LanguageCode = (typeof Languages)[number]['code'];

export function toSupportedLanguage<T extends string>(
  supported: readonly T[],
  languageCode: LanguageCode,
  fallback: T,
): T {
  return supported.find(language => language === languageCode) ?? fallback;
}

// ============================================
// BLOCK EXPLORER
// ============================================

export interface BlockExplorer {
  id: string;
  name: string;
  domain: string;
  btcUrl: string;
  liquidUrl: string;
}

export const BlockExplorers: BlockExplorer[] = [
  {
    id: 'blockstream',
    name: 'Blockstream',
    domain: 'Blockstream.info',
    btcUrl: BLOCKSTREAM_INFO_BASE_URL,
    liquidUrl: `${BLOCKSTREAM_INFO_BASE_URL}/liquid`,
  },
  {
    id: 'mempool',
    name: 'Mempool',
    domain: 'mempool.space',
    btcUrl: MEMPOOL_SPACE_BITCOIN_URL,
    liquidUrl: MEMPOOL_SPACE_LIQUID_URL,
  },
];

export type BlockExplorerId = (typeof BlockExplorers)[number]['id'];

const DEFAULT_BLOCK_EXPLORER_ID: BlockExplorerId = 'mempool';

const findBlockExplorer = (id: string | undefined) =>
  BlockExplorers.find(explorer => explorer.id === id);

/** The user's chosen explorer, falling back to the default when the stored id is unknown. */
function resolveBlockExplorer(id: string | undefined): BlockExplorer {
  return findBlockExplorer(id) ?? findBlockExplorer(DEFAULT_BLOCK_EXPLORER_ID) ?? BlockExplorers[0];
}

function blockExplorerUrl(
  id: string | undefined,
  network: TransactionNetwork,
  path: string,
): string {
  const explorer = resolveBlockExplorer(id);
  return `${network === 'bitcoin' ? explorer.btcUrl : explorer.liquidUrl}/${path}`;
}

/** `txid` may carry a `#blinded=…` fragment for an unblinded Liquid view. */
export function blockExplorerTxUrl(
  id: string | undefined,
  txid: string,
  network: TransactionNetwork,
): string {
  return blockExplorerUrl(id, network, `tx/${txid}`);
}

export function blockExplorerAddressUrl(
  id: string | undefined,
  address: string,
  network: TransactionNetwork,
): string {
  return blockExplorerUrl(id, network, `address/${address}`);
}

// ============================================
// THEME
// ============================================

export const ThemeModes: ThemeMode[] = ['light', 'system', 'dark'];
export const ThemeSkins: ThemeSkin[] = ['default', 'aquaBlue'];

export const ThemeModeLabelKeys: Record<ThemeMode, TranslationKey> = {
  light: 'themesSettingsScreenItemLight',
  system: 'themesSettingsScreenItemSystem',
  dark: 'themesSettingsScreenItemDark',
};

export const ThemeSkinLabelKeys: Record<ThemeSkin, TranslationKey> = {
  default: 'themesSettingsScreenItemDefault',
  aquaBlue: 'themesSettingsScreenItemAquaBlue',
};

// ============================================
// BALANCE VISIBILITY
// ============================================

export const BalanceVisibilityOptions = ['visible', 'hidden'] as const;
export type BalanceVisibility = (typeof BalanceVisibilityOptions)[number];

// ============================================
// AUTO-LOCK DURATION
// ============================================

export const AutoLockDurations = [0, 30, 60, 300, 900, 1800, 3600] as const;
export type AutoLockDuration = (typeof AutoLockDurations)[number];

// ============================================
// APP SETTINGS (Global Settings)
// ============================================

/** Per-asset preference: order > 0 = visible at that position, order === -1 = hidden */
export type AssetPreferences = Record<string, { order: number }>;

export interface AppSettings {
  languageCode: LanguageCode;
  autoLockDuration: AutoLockDuration;
  assetPreferences: AssetPreferences;
  lightningWarningDisplayed: boolean;
  altUsdtWarningDisplayed: boolean;
  jan3CardExpanded: boolean;
  directPegInEnabled: boolean;
  customElectrumServerEnabled: boolean;
  customElectrumServerBtcUrl: string;
  customElectrumServerLiquidUrl: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  languageCode: deviceLanguageCode(),
  autoLockDuration: 300,
  assetPreferences: {},
  lightningWarningDisplayed: false,
  altUsdtWarningDisplayed: false,
  jan3CardExpanded: true,
  directPegInEnabled: false,
  customElectrumServerEnabled: false,
  customElectrumServerBtcUrl: '',
  customElectrumServerLiquidUrl: '',
} as const;

// ============================================
// WALLET SETTINGS (Per-Wallet Settings)
// ============================================

export interface WalletSettings {
  themeMode: ThemeMode;
  themeSkin: ThemeSkin;
  displayUnit: DisplayUnit;
  balanceVisibility: BalanceVisibility;
  blockExplorer: BlockExplorerId;
  region?: string;
  referenceCurrency: CurrencyCode;
  priceSource: ExchangeRateSource;
  isBackedUp: boolean;
  hasReceivedFunds: boolean;
  backupReminderSnoozedUntil: number | null;
  backupReminderFirstSkipAt: number | null;
}

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
  themeMode: 'system',
  themeSkin: 'default',
  displayUnit: DisplayUnit.BTC,
  balanceVisibility: 'visible',
  blockExplorer: DEFAULT_BLOCK_EXPLORER_ID,
  region: undefined,
  referenceCurrency: CurrencyCode.USD,
  priceSource: ExchangeRateSource.BITSTAMP,
  isBackedUp: false,
  hasReceivedFunds: false,
  backupReminderSnoozedUntil: null,
  backupReminderFirstSkipAt: null,
};

export function getDefaultWalletSettings(): WalletSettings {
  return { ...DEFAULT_WALLET_SETTINGS };
}

// ============================================
// TYPE VALIDATION FUNCTIONS
// ============================================

export function isValidThemeMode(value: string): value is ThemeMode {
  return ThemeModes.includes(value as ThemeMode);
}

export function isValidThemeSkin(value: string): value is ThemeSkin {
  return ThemeSkins.includes(value as ThemeSkin);
}

export function isValidLanguageCode(value: string): value is LanguageCode {
  return translatedLanguageCodes.has(value);
}

export function isValidBlockExplorerId(value: string): value is BlockExplorerId {
  return BlockExplorers.some(explorer => explorer.id === value);
}

export function isValidDisplayUnit(value: string): value is DisplayUnit {
  return Object.values(DisplayUnit).includes(value as DisplayUnit);
}

export function isValidCurrencyCode(value: string): value is CurrencyCode {
  return Object.values(CurrencyCode).includes(value as CurrencyCode);
}

export function isValidExchangeRateSource(value: string): value is ExchangeRateSource {
  return Object.values(ExchangeRateSource).includes(value as ExchangeRateSource);
}

export function isValidBalanceVisibility(value: string): value is BalanceVisibility {
  return BalanceVisibilityOptions.includes(value as BalanceVisibility);
}

export function isValidAutoLockDuration(value: number): value is AutoLockDuration {
  return AutoLockDurations.includes(value as AutoLockDuration);
}

export function isValidAssetPreferences(value: string): boolean {
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return false;
    return Object.values(parsed).every(
      (v: unknown) =>
        typeof v === 'object' &&
        v !== null &&
        'order' in v &&
        typeof (v as { order: unknown }).order === 'number',
    );
  } catch {
    return false;
  }
}
