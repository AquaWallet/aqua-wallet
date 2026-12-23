import { makeQuerySubscribable, TABLES, databaseService, type Subscribable } from '../database';
import { readEavRows, upsertEavRow, upsertEavRows, deleteEavRow, type EavRecord } from './eav';
import { WalletSettingKeys, type WalletSettingKey } from './keys';
import { INTERNAL_WALLET_PROPS } from './internalWalletProps';
import {
  DEFAULT_WALLET_SETTINGS,
  isValidThemeMode,
  isValidThemeSkin,
  isValidDisplayUnit,
  isValidBalanceVisibility,
  isValidBlockExplorerId,
  isValidCurrencyCode,
  isValidExchangeRateSource,
  type WalletSettings as WalletSettingsType,
} from './types';
import { currentRegionCode } from '../region/types';
import { logger } from '../../utils/logger';
import { ObservableManager, type IObservable, type Observer } from '../../utils/observable';

const LOG_TAG = 'WalletSettingsService';

type WalletSettingApplier = (raw: string, settings: WalletSettingsType) => void;

/**
 * Declarative map: setting key → how to apply its stored string. Adding a
 * setting means one entry here — the `transformRecords` loop never changes.
 */
const WALLET_SETTING_APPLIERS: Partial<Record<WalletSettingKey, WalletSettingApplier>> = {
  [WalletSettingKeys.themeMode]: (raw, s) => {
    if (isValidThemeMode(raw)) s.themeMode = raw;
    else logger.warn(LOG_TAG, `Invalid themeMode: ${raw}, using default`);
  },
  [WalletSettingKeys.themeSkin]: (raw, s) => {
    if (isValidThemeSkin(raw)) s.themeSkin = raw;
    else logger.warn(LOG_TAG, `Invalid themeSkin: ${raw}, using default`);
  },
  [WalletSettingKeys.displayUnit]: (raw, s) => {
    if (isValidDisplayUnit(raw)) s.displayUnit = raw;
    else logger.warn(LOG_TAG, `Invalid displayUnit: ${raw}, using default`);
  },
  [WalletSettingKeys.balanceVisibility]: (raw, s) => {
    if (isValidBalanceVisibility(raw)) s.balanceVisibility = raw;
    else logger.warn(LOG_TAG, `Invalid balanceVisibility: ${raw}, using default`);
  },
  [WalletSettingKeys.blockExplorer]: (raw, s) => {
    if (isValidBlockExplorerId(raw)) s.blockExplorer = raw;
    else logger.warn(LOG_TAG, `Invalid blockExplorer: ${raw}, using default`);
  },
  [WalletSettingKeys.region]: (raw, s) => {
    s.region = currentRegionCode(raw);
  },
  [WalletSettingKeys.referenceCurrency]: (raw, s) => {
    if (isValidCurrencyCode(raw)) s.referenceCurrency = raw;
    else logger.warn(LOG_TAG, `Invalid currency: ${raw}, using default`);
  },
  [WalletSettingKeys.priceSource]: (raw, s) => {
    if (isValidExchangeRateSource(raw)) s.priceSource = raw;
    else logger.warn(LOG_TAG, `Invalid price source: ${raw}, using default`);
  },
  [WalletSettingKeys.isBackedUp]: (raw, s) => {
    s.isBackedUp = raw === 'true';
  },
  [WalletSettingKeys.hasReceivedFunds]: (raw, s) => {
    s.hasReceivedFunds = raw === 'true';
  },
  [WalletSettingKeys.backupReminderSnoozedUntil]: (raw, s) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) s.backupReminderSnoozedUntil = parsed;
  },
  // '' clears it in the same write as the snooze when a second skip resets the count.
  [WalletSettingKeys.backupReminderFirstSkipAt]: (raw, s) => {
    const parsed = Number(raw);
    if (raw !== '' && Number.isFinite(parsed)) s.backupReminderFirstSkipAt = parsed;
  },
};

/**
 * Wallet-scoped settings backed by EAV rows, cached per wallet and mirrored
 * synchronously in `currentSettings` for the active wallet via a live DB
 * subscription.
 *
 * - `setCurrentWallet` guards overlapping calls with a `switchToken`: a call
 *   resuming after its await with a stale token discards its result instead
 *   of clobbering `currentSettings` or leaking a subscription from an
 *   abandoned wallet switch.
 */
class WalletSettingsService implements IObservable<WalletSettingsType> {
  private static instance: WalletSettingsService;
  private cache: Map<string, WalletSettingsType> = new Map();

  // Current wallet state for sync access (similar to ExchangeRateService pattern)
  private currentSettings: WalletSettingsType = { ...DEFAULT_WALLET_SETTINGS };
  private settingsSubscription: { unsubscribe(): void } | null = null;
  // Shared value-stream observer (see utils/observable.ts). Seeds new subscribers
  // with the current settings so hooks render correctly on first subscribe.
  private readonly observable = new ObservableManager<WalletSettingsType>(
    LOG_TAG,
    () => this.currentSettings,
  );
  // Bumped on each setCurrentWallet; a call that resumes after its await with a
  // stale token bails out (guards against overlapping wallet switches).
  private switchToken = 0;

  private constructor() {}

  public static getInstance(): WalletSettingsService {
    if (!WalletSettingsService.instance) {
      WalletSettingsService.instance = new WalletSettingsService();
    }
    return WalletSettingsService.instance;
  }

  private scope(walletId: string) {
    return { column: 'wallet_id', value: walletId };
  }

  private transformRecords(records: EavRecord[]): WalletSettingsType {
    const settings: WalletSettingsType = { ...DEFAULT_WALLET_SETTINGS };

    for (const record of records) {
      if (INTERNAL_WALLET_PROPS.has(record.propName)) continue;
      const applier = WALLET_SETTING_APPLIERS[record.propName as WalletSettingKey];
      if (applier) applier(record.propValue, settings);
      else logger.warn(LOG_TAG, `Unknown wallet setting propName: ${record.propName}`);
    }

    return settings;
  }

  private async query(walletId: string): Promise<WalletSettingsType> {
    if (!databaseService.isReady()) {
      logger.warn(LOG_TAG, 'Database not ready, returning defaults');
      return { ...DEFAULT_WALLET_SETTINGS };
    }
    try {
      return await this.read(walletId);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to get settings for ${walletId}`, error);
      return { ...DEFAULT_WALLET_SETTINGS };
    }
  }

  private async read(walletId: string): Promise<WalletSettingsType> {
    const records = await readEavRows(TABLES.walletSettings, this.scope(walletId));
    const settings = this.transformRecords(records);
    this.cache.set(walletId, settings);
    return settings;
  }

  async getSettings(walletId: string): Promise<WalletSettingsType> {
    const cached = this.cache.get(walletId);
    return cached ?? this.query(walletId);
  }

  /** For a write derived from stored state: a failed read throws instead of returning defaults. */
  async getSettingsOrThrow(walletId: string): Promise<WalletSettingsType> {
    const cached = this.cache.get(walletId);
    return cached ?? this.read(walletId);
  }

  observeSettings(walletId: string): Subscribable<WalletSettingsType> {
    return makeQuerySubscribable([TABLES.walletSettings], () => this.query(walletId));
  }

  async setValue(walletId: string, key: WalletSettingKey, value: string): Promise<void> {
    const stringValue = String(value);
    try {
      await upsertEavRow(TABLES.walletSettings, this.scope(walletId), key, stringValue);
      this.cache.delete(walletId);
      logger.log(LOG_TAG, `Successfully set ${key} = ${stringValue}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set ${key} for ${walletId}`, error);
      throw error;
    }
  }

  async markHasReceivedFunds(walletId: string): Promise<void> {
    const { hasReceivedFunds } = await this.getSettings(walletId);
    if (hasReceivedFunds) return;
    await this.setValue(walletId, WalletSettingKeys.hasReceivedFunds, 'true');
  }

  /** The rows stored for this wallet's settings; a setting still at its default has none. */
  async getStoredValues(walletId: string): Promise<Partial<Record<WalletSettingKey, string>>> {
    const known = new Set<string>(Object.values(WalletSettingKeys));
    const values: Partial<Record<WalletSettingKey, string>> = {};
    for (const { propName, propValue } of await readEavRows(
      TABLES.walletSettings,
      this.scope(walletId),
    )) {
      if (known.has(propName)) values[propName as WalletSettingKey] = propValue;
    }
    return values;
  }

  /** Several settings of one wallet in one transaction, so observers see a single change. */
  async setValues(
    walletId: string,
    entries: ReadonlyArray<{ key: WalletSettingKey; value: string }>,
  ): Promise<void> {
    if (entries.length === 0) return;
    try {
      await upsertEavRows(
        TABLES.walletSettings,
        this.scope(walletId),
        entries.map(({ key, value }) => ({ propName: key, propValue: value })),
      );
      this.cache.delete(walletId);
      logger.log(LOG_TAG, `Set ${entries.map(({ key }) => key).join(', ')} for ${walletId}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set settings for ${walletId}`, error);
      throw error;
    }
  }

  /** Delete a single setting value (resets it to its default). */
  async deleteValue(walletId: string, key: WalletSettingKey): Promise<void> {
    try {
      await deleteEavRow(TABLES.walletSettings, this.scope(walletId), key);
      this.cache.delete(walletId);
      logger.log(LOG_TAG, `Deleted setting: ${key} for wallet ${walletId}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to delete ${key} for ${walletId}`, error);
      throw error;
    }
  }

  /**
   * Set reference currency and price source atomically (one transaction, one
   * change notification) so observers see a single coherent emission.
   */
  async setReferenceCurrency(walletId: string, currency: string, source: string): Promise<void> {
    try {
      await upsertEavRows(TABLES.walletSettings, this.scope(walletId), [
        { propName: WalletSettingKeys.referenceCurrency, propValue: currency },
        { propName: WalletSettingKeys.priceSource, propValue: source },
      ]);
      this.cache.delete(walletId);
      logger.log(LOG_TAG, `Set currency=${currency}, source=${source} for ${walletId}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set reference currency for ${walletId}`, error);
      throw error;
    }
  }

  clearCache(walletId?: string): void {
    if (walletId) {
      this.cache.delete(walletId);
    } else {
      this.cache.clear();
    }
  }

  // ============================================
  // CURRENT WALLET SYNC ACCESS
  // ============================================

  async setCurrentWallet(walletId: string): Promise<void> {
    const token = ++this.switchToken;

    if (this.settingsSubscription) {
      this.settingsSubscription.unsubscribe();
      this.settingsSubscription = null;
    }

    const settings = await this.getSettings(walletId);
    // A newer setCurrentWallet started while we awaited — abandon this one so we
    // don't leak a subscription or overwrite currentSettings with a stale wallet.
    if (token !== this.switchToken) return;

    this.currentSettings = settings;
    // Notify subscribers immediately so hooks have correct settings before any
    // React re-render triggered by appService.notifyListeners().
    this.observable.notify(this.currentSettings);

    this.settingsSubscription = this.observeSettings(walletId).subscribe(settings => {
      this.currentSettings = settings;
      this.observable.notify(this.currentSettings);
    });

    logger.log(
      LOG_TAG,
      `Set current wallet: ${walletId}, displayUnit=${this.currentSettings.displayUnit}`,
    );
  }

  subscribe(observer: Observer<WalletSettingsType>): () => void {
    return this.observable.subscribe(observer);
  }

  getCurrentSettings(): WalletSettingsType {
    return this.currentSettings;
  }
}

export const walletSettingsService = WalletSettingsService.getInstance();
