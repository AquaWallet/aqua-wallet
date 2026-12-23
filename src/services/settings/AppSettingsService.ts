/**
 * AppSettings Service (Singleton)
 *
 * Manages global application settings, stored in the `app_settings` EAV table.
 * Transforms EAV rows → typed AppSettings, caches the result, and exposes a
 * reactive `observeAll()` backed by the table-change emitter.
 *
 * Feature flags (`feature_*` / `remote_override_*`) and the Flutter migration
 * state (`flutterMigration`) live in the same table but are owned by other
 * services; the typed transform ignores those rows.
 */

import { makeQuerySubscribable, TABLES, databaseService, type Subscribable } from '../database';
import { deleteEavRow, readEavRows, upsertEavRow, upsertEavRows } from './eav';
import {
  AppSettingKeys,
  FEATURE_FLAG_PREFIX,
  FLUTTER_MIGRATION_STATE_KEY,
  MARKETPLACE_TILES_PREFIX,
  REMOTE_OVERRIDE_PREFIX,
  type AppSettingKey,
} from './keys';
import {
  DEFAULT_APP_SETTINGS,
  isValidLanguageCode,
  isValidAutoLockDuration,
  isValidAssetPreferences,
  type AppSettings as AppSettingsType,
} from './types';
import { logger } from '../../utils/logger';
import type { EavRecord } from './eav';

const LOG_TAG = 'AppSettingsService';

const isForeignRow = (propName: string): boolean =>
  propName.startsWith(FEATURE_FLAG_PREFIX) ||
  propName.startsWith(REMOTE_OVERRIDE_PREFIX) ||
  propName.startsWith(MARKETPLACE_TILES_PREFIX) ||
  propName === FLUTTER_MIGRATION_STATE_KEY;

/** Applies one stored EAV string onto the typed settings object. */
type AppSettingApplier = (raw: string, settings: AppSettingsType) => void;

/**
 * Declarative map: setting key → how to apply its stored string. Adding a
 * setting means one entry here — the `transformRecords` loop never changes.
 */
const APP_SETTING_APPLIERS: Partial<Record<AppSettingKey, AppSettingApplier>> = {
  [AppSettingKeys.language]: (raw, s) => {
    if (isValidLanguageCode(raw)) s.languageCode = raw;
    else logger.warn(LOG_TAG, `Invalid language code: ${raw}, using default`);
  },
  [AppSettingKeys.autoLockDuration]: (raw, s) => {
    const duration = Number(raw);
    if (!isNaN(duration) && isValidAutoLockDuration(duration)) s.autoLockDuration = duration;
    else logger.warn(LOG_TAG, `Invalid autoLockDuration: ${raw}, using default`);
  },
  [AppSettingKeys.assetPreferences]: (raw, s) => {
    if (isValidAssetPreferences(raw)) s.assetPreferences = JSON.parse(raw);
    else logger.warn(LOG_TAG, `Invalid assetPreferences: ${raw}, using default`);
  },
  [AppSettingKeys.lightningWarningDisplayed]: (raw, s) => {
    s.lightningWarningDisplayed = raw === 'true';
  },
  [AppSettingKeys.altUsdtWarningDisplayed]: (raw, s) => {
    s.altUsdtWarningDisplayed = raw === 'true';
  },
  [AppSettingKeys.jan3CardExpanded]: (raw, s) => {
    s.jan3CardExpanded = raw === 'true';
  },
  [AppSettingKeys.directPegInEnabled]: (raw, s) => {
    s.directPegInEnabled = raw === 'true';
  },
  [AppSettingKeys.customElectrumServerEnabled]: (raw, s) => {
    s.customElectrumServerEnabled = raw === 'true';
  },
  [AppSettingKeys.customElectrumServerBtcUrl]: (raw, s) => {
    s.customElectrumServerBtcUrl = raw;
  },
  [AppSettingKeys.customElectrumServerLiquidUrl]: (raw, s) => {
    s.customElectrumServerLiquidUrl = raw;
  },
};

class AppSettingsService {
  private static instance: AppSettingsService;
  private cache: AppSettingsType | null = null;

  private constructor() {}

  public static getInstance(): AppSettingsService {
    if (!AppSettingsService.instance) {
      AppSettingsService.instance = new AppSettingsService();
    }
    return AppSettingsService.instance;
  }

  /** Transform EAV records into a typed AppSettings object. */
  private transformRecords(records: EavRecord[]): AppSettingsType {
    const settings: AppSettingsType = { ...DEFAULT_APP_SETTINGS };

    for (const record of records) {
      const applier = APP_SETTING_APPLIERS[record.propName as AppSettingKey];
      if (applier) {
        applier(record.propValue, settings);
      } else if (!isForeignRow(record.propName)) {
        logger.warn(LOG_TAG, `Unknown app setting propName: ${record.propName}`);
      }
    }

    return settings;
  }

  /**
   * Read `app_settings` once, derive the typed settings, and refresh the cache.
   */
  private async queryAll(): Promise<AppSettingsType> {
    if (!databaseService.isReady()) {
      logger.warn(LOG_TAG, 'Database not ready, returning defaults');
      return { ...DEFAULT_APP_SETTINGS };
    }
    try {
      const records = await readEavRows(TABLES.appSettings);
      const settings = this.transformRecords(records);
      this.cache = settings;
      return settings;
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to get settings', error);
      return { ...DEFAULT_APP_SETTINGS };
    }
  }

  async setValue(key: AppSettingKey, value: string): Promise<void> {
    const stringValue = String(value);
    try {
      await upsertEavRow(TABLES.appSettings, null, key, stringValue);
      this.cache = null; // invalidate; observers will repopulate via queryAll()
      logger.log(LOG_TAG, `Successfully set ${key} = ${stringValue}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set ${key}`, error);
      throw error;
    }
  }

  /** The rows stored for typed settings; a setting still at its default has none. */
  async getStoredValues(): Promise<Partial<Record<AppSettingKey, string>>> {
    const known = new Set<string>(Object.values(AppSettingKeys));
    const values: Partial<Record<AppSettingKey, string>> = {};
    for (const { propName, propValue } of await readEavRows(TABLES.appSettings)) {
      if (known.has(propName)) values[propName as AppSettingKey] = propValue;
    }
    return values;
  }

  /** Several settings in one transaction, so observers see a single change. */
  async setValues(entries: ReadonlyArray<{ key: AppSettingKey; value: string }>): Promise<void> {
    if (entries.length === 0) return;
    try {
      await upsertEavRows(
        TABLES.appSettings,
        null,
        entries.map(({ key, value }) => ({ propName: key, propValue: value })),
      );
      this.cache = null;
      logger.log(LOG_TAG, `Set ${entries.map(({ key }) => key).join(', ')}`);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to set settings', error);
      throw error;
    }
  }

  async getSettings(): Promise<AppSettingsType> {
    return this.cache ?? (await this.queryAll());
  }

  /**
   * Synchronous settings access using the cached value. Returns cached settings
   * if available, otherwise DEFAULT_APP_SETTINGS. Used by code paths that cannot
   * be async (e.g. plugin format callbacks).
   */
  getSettingsSync(): AppSettingsType {
    return this.cache ?? { ...DEFAULT_APP_SETTINGS };
  }

  /**
   * Observe app settings reactively; re-emits on every write to the
   * `app_settings` table.
   */
  observeAll(): Subscribable<AppSettingsType> {
    return makeQuerySubscribable([TABLES.appSettings], () => this.queryAll());
  }

  clearCache(): void {
    this.cache = null;
  }

  /** Removes the stored row, so the setting reads as its default again. */
  async clearValue(key: AppSettingKey): Promise<void> {
    await deleteEavRow(TABLES.appSettings, null, key);
    this.cache = null;
  }

  /**
   * Clear persisted custom Electrum URLs.
   */
  async clearCustomElectrumUrls(): Promise<void> {
    await this.setValue(AppSettingKeys.customElectrumServerBtcUrl, '');
    await this.setValue(AppSettingKeys.customElectrumServerLiquidUrl, '');
  }
}

export const appSettingsService = AppSettingsService.getInstance();
