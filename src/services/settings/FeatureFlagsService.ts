/**
 * Feature Flags Service (Singleton)
 *
 * Local dev toggles: `feature_*` rows in the `app_settings` EAV table.
 * Remote setup flags: in-memory cache from GET /api/v1/config/setup/
 * Remote overrides (testing): `remote_override_*` rows in the `app_settings` table.
 *
 * Resolution for isRemoteFlagActive(name): override → remote cache → false
 */

import { databaseService, makeQuerySubscribable, TABLES, type Subscribable } from '../database';
import { readEavRow, readEavRows, upsertEavRow, deleteEavRow } from './eav';
import { FEATURE_FLAG_PREFIX as KEY_PREFIX, FeatureFlagKeys, REMOTE_OVERRIDE_PREFIX } from './keys';
import { logger } from '../../utils/logger';
import { ObservableManager } from '../../utils/observable';
import type { Observer } from '../../utils/observable';
import {
  AnkaraEnvironment,
  isAnkaraEnvironmentAllowed,
  setAnkaraEnvironment as applyAnkaraEnvironment,
  setCustomRequestHeader as applyCustomRequestHeader,
} from '../../config/ankaraConfig';
import DeviceInfo from 'react-native-device-info';
import { connectivityService } from '../connectivity/ConnectivityService';
import { getAnkaraConfigClient } from './AnkaraConfigClient';
import type { RemoteSetupConfig } from './remoteConfig.types';

const LOG_TAG = 'FeatureFlagsService';

const SETUP_RETRY_DELAY_MS = 60_000;

class FeatureFlagsService {
  private static instance: FeatureFlagsService;

  private remoteSetup: RemoteSetupConfig | null = null;
  private remoteSetupFetched = false;
  private remoteSetupInFlight: Promise<void> | null = null;
  private retryWhenOnline: ((isConnected: boolean) => void) | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteOverrides = new Map<string, boolean>();
  private lastReadFlags: Record<string, boolean> | null = null;

  private readonly remoteSetupObservable = new ObservableManager<void>(LOG_TAG);

  private constructor() {}

  public static getInstance(): FeatureFlagsService {
    if (!FeatureFlagsService.instance) {
      FeatureFlagsService.instance = new FeatureFlagsService();
    }
    return FeatureFlagsService.instance;
  }

  private prefixedKey(key: string): string {
    return `${KEY_PREFIX}${key}`;
  }

  private remoteOverrideKey(name: string): string {
    return `${REMOTE_OVERRIDE_PREFIX}${name}`;
  }

  // ============================================
  // LOCAL DEV FLAGS
  // ============================================

  async getFlag(key: string, defaultValue = false): Promise<boolean> {
    if (!databaseService.isReady()) {
      return defaultValue;
    }

    try {
      const value = await readEavRow(TABLES.appSettings, null, this.prefixedKey(key));
      return value === null ? defaultValue : value === 'true';
    } catch (error) {
      logger.error(LOG_TAG, `Failed to get flag: ${key}`, error);
      return defaultValue;
    }
  }

  async setFlag(key: string, value: boolean): Promise<void> {
    try {
      await upsertEavRow(TABLES.appSettings, null, this.prefixedKey(key), String(value));
      logger.log(LOG_TAG, `Set flag ${key} = ${value}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set flag: ${key}`, error);
      throw error;
    }
  }

  /** The stored row of a local flag, or null when it was never set. */
  async getStoredFlag(key: string): Promise<string | null> {
    return readEavRow(TABLES.appSettings, null, this.prefixedKey(key));
  }

  getLastReadFlags(): Record<string, boolean> | null {
    return this.lastReadFlags;
  }

  /**
   * Observe all feature flags reactively.
   * Returns a Record<string, boolean> of all flags (without the prefix).
   */
  observeFlags(): Subscribable<Record<string, boolean>> {
    return makeQuerySubscribable([TABLES.appSettings], () => this.readFlags());
  }

  private async readFlags(): Promise<Record<string, boolean>> {
    try {
      const records = await readEavRows(TABLES.appSettings);
      const flags: Record<string, boolean> = {};
      for (const record of records) {
        if (!record.propName.startsWith(KEY_PREFIX)) continue;
        flags[record.propName.slice(KEY_PREFIX.length)] = record.propValue === 'true';
      }
      this.lastReadFlags = flags;
      return flags;
    } catch (error) {
      // Self-catch so a read failure emits {} instead of leaving subscribers
      // stuck loading (the emitter has no error channel — see M8).
      logger.error(LOG_TAG, 'Failed to read feature flags', error);
      return {};
    }
  }

  // ============================================
  // REMOTE SETUP FLAGS
  // ============================================

  isRemoteSetupFetched(): boolean {
    return this.remoteSetupFetched;
  }

  /** Whether a config is in memory - `isRemoteSetupFetched` is true after a failed attempt too. */
  hasRemoteSetup(): boolean {
    return this.remoteSetup !== null;
  }

  subscribeRemoteSetup(observer: Observer<void>): () => void {
    return this.remoteSetupObservable.subscribe(observer);
  }

  private notifyRemoteSetupListeners(): void {
    this.remoteSetupObservable.notify();
  }

  /** The build number is read here, not passed: the server answers 400 without it. */
  async fetchRemoteSetup(): Promise<void> {
    const fetch = this.fetchRemoteSetupOnce().finally(() => {
      if (this.remoteSetupInFlight === fetch) this.remoteSetupInFlight = null;
    });
    this.remoteSetupInFlight = fetch;
    return fetch;
  }

  /**
   * The config, fetched only if none is in memory.
   *
   * The setup config is the only source of the Lightning hosts, and a fetch
   * that failed at startup used to stay failed until the next cold start. A
   * request already in flight is shared rather than duplicated.
   */
  ensureRemoteSetup(): Promise<void> {
    if (this.remoteSetup !== null) return Promise.resolve();
    return this.remoteSetupInFlight ?? this.fetchRemoteSetup();
  }

  private async fetchRemoteSetupOnce(): Promise<void> {
    const buildNumber = DeviceInfo.getBuildNumber();
    await this.loadRemoteOverrides();

    try {
      const config = await getAnkaraConfigClient().getSetup(buildNumber);
      this.remoteSetup = config;
      this.stopRetrying();
      logger.info(LOG_TAG, `Remote setup fetched (${config.flags.length} flags)`);
    } catch (error) {
      logger.error(
        LOG_TAG,
        this.remoteSetup
          ? 'Failed to refresh remote setup; keeping the last good config'
          : 'Failed to fetch remote setup',
        error,
      );
      this.retryWhenConnectivityReturns();
      this.scheduleRetry();
    } finally {
      this.remoteSetupFetched = true;
      this.notifyRemoteSetupListeners();
    }
  }

  /** One listener however many fetches fail; the first success removes it. */
  private retryWhenConnectivityReturns(): void {
    if (this.retryWhenOnline) return;
    this.retryWhenOnline = (isConnected: boolean) => {
      if (!isConnected) return;
      this.stopRetrying();
      void this.ensureRemoteSetup();
    };
    connectivityService.on('connectivityChanged', this.retryWhenOnline);
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.fetchRemoteSetup();
    }, SETUP_RETRY_DELAY_MS);
  }

  private stopRetrying(): void {
    if (this.retryWhenOnline) {
      connectivityService.off('connectivityChanged', this.retryWhenOnline);
      this.retryWhenOnline = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  isRemoteFlagActive(name: string): boolean {
    if (this.remoteOverrides.has(name)) {
      return this.remoteOverrides.get(name)!;
    }
    const flag = this.remoteSetup?.flags.find(f => f.name === name);
    return flag?.active_at_start ?? false;
  }

  isLnAddressEnabled(): boolean {
    return this.isRemoteFlagActive('ln_address');
  }

  /**
   * Service host from the setup config's `base_urls`, or undefined when the
   * config has not loaded, omits the block, or omits this key.
   *
   * Deliberately returns undefined rather than a fallback: a host is not a
   * boolean flag, and guessing one sends money to the wrong place. Callers
   * decide what an absent host means for their flow.
   */
  getRemoteBaseUrl(key: string): string | undefined {
    const value = this.remoteSetup?.base_urls?.[key];
    if (typeof value !== 'string' || value.length === 0) return undefined;
    // Clients append `/path` to a base; a trailing slash would double the separator.
    return value.replace(/\/+$/, '');
  }

  getRawRemoteFlag(name: string): boolean {
    const flag = this.remoteSetup?.flags.find(f => f.name === name);
    return flag?.active_at_start ?? false;
  }

  async getStringFlag(key: string, defaultValue: string): Promise<string> {
    if (!databaseService.isReady()) {
      return defaultValue;
    }
    try {
      const value = await readEavRow(TABLES.appSettings, null, this.prefixedKey(key));
      return value === null ? defaultValue : value;
    } catch (error) {
      logger.error(LOG_TAG, `Failed to get string flag: ${key}`, error);
      return defaultValue;
    }
  }

  async setStringFlag(key: string, value: string): Promise<void> {
    try {
      await upsertEavRow(TABLES.appSettings, null, this.prefixedKey(key), value);
      logger.log(LOG_TAG, `Set string flag ${key} = ${value}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set string flag: ${key}`, error);
      throw error;
    }
  }

  async getAnkaraEnvironment(): Promise<AnkaraEnvironment> {
    const stored = await this.getStringFlag(FeatureFlagKeys.ankaraEnvironment, '');
    if (
      stored === AnkaraEnvironment.PROD ||
      stored === AnkaraEnvironment.STAGING ||
      stored === AnkaraEnvironment.LOCAL
    ) {
      // The screen offers only allowed environments, but a row can still arrive
      // through a database import.
      if (isAnkaraEnvironmentAllowed(stored)) return stored;
      logger.warn(LOG_TAG, `Ignoring stored Ankara environment "${stored}" in this build`);
      return AnkaraEnvironment.PROD;
    }
    // Migration: fall back to legacy boolean flag for existing users
    const legacyStaging = await this.getFlag('useAnkaraStaging', false);
    return legacyStaging ? AnkaraEnvironment.STAGING : AnkaraEnvironment.PROD;
  }

  async setAnkaraEnvironment(env: AnkaraEnvironment): Promise<void> {
    await this.setStringFlag(FeatureFlagKeys.ankaraEnvironment, env);
    applyAnkaraEnvironment(env);
    // The config in memory belongs to the previous environment - including the
    // swap hosts read out of `base_urls` - so it is re-fetched, not re-pointed.
    await this.fetchRemoteSetup();
  }

  async getCustomRequestHeader(): Promise<string | null> {
    if (!databaseService.isReady()) {
      return null;
    }
    try {
      return await readEavRow(
        TABLES.appSettings,
        null,
        this.prefixedKey(FeatureFlagKeys.customRequestHeader),
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to get custom request header', error);
      return null;
    }
  }

  /** The value is a secret, so unlike setStringFlag it is never logged; empty clears it. */
  async setCustomRequestHeader(value: string): Promise<void> {
    const key = this.prefixedKey(FeatureFlagKeys.customRequestHeader);
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      await deleteEavRow(TABLES.appSettings, null, key);
      applyCustomRequestHeader(null);
      logger.log(LOG_TAG, 'Cleared custom request header');
      return;
    }
    await upsertEavRow(TABLES.appSettings, null, key, trimmed);
    applyCustomRequestHeader(trimmed);
    logger.log(LOG_TAG, 'Set custom request header');
  }

  /**
   * Must be called once, right after databaseService.initialize(), before any
   * Ankara HTTP client is first constructed. Reads persisted local flags that
   * affect how other services are initialised (Ankara environment, custom
   * request header).
   */
  async preload(): Promise<void> {
    const env = await this.getAnkaraEnvironment();
    applyAnkaraEnvironment(env);
    applyCustomRequestHeader(await this.getCustomRequestHeader());
    await this.readFlags();
    logger.log(LOG_TAG, `Preloaded — ankaraEnvironment=${env}`);
  }

  async setRemoteFlagOverride(name: string, value: boolean | null): Promise<void> {
    const key = this.remoteOverrideKey(name);

    if (!databaseService.isReady()) {
      if (value === null) {
        this.remoteOverrides.delete(name);
      } else {
        this.remoteOverrides.set(name, value);
      }
      this.notifyRemoteSetupListeners();
      return;
    }

    try {
      if (value === null) {
        await deleteEavRow(TABLES.appSettings, null, key);
        this.remoteOverrides.delete(name);
      } else {
        await upsertEavRow(TABLES.appSettings, null, key, String(value));
        this.remoteOverrides.set(name, value);
      }

      logger.log(LOG_TAG, `Remote override ${name} = ${value ?? 'cleared'}`);
      this.notifyRemoteSetupListeners();
    } catch (error) {
      logger.error(LOG_TAG, `Failed to set remote override: ${name}`, error);
      throw error;
    }
  }

  async getRemoteFlagOverride(name: string): Promise<boolean | null> {
    if (this.remoteOverrides.has(name)) {
      return this.remoteOverrides.get(name)!;
    }
    return null;
  }

  private async loadRemoteOverrides(): Promise<void> {
    if (!databaseService.isReady()) {
      return;
    }

    try {
      const records = await readEavRows(TABLES.appSettings);
      this.remoteOverrides.clear();
      for (const record of records) {
        if (!record.propName.startsWith(REMOTE_OVERRIDE_PREFIX)) continue;
        const name = record.propName.slice(REMOTE_OVERRIDE_PREFIX.length);
        this.remoteOverrides.set(name, record.propValue === 'true');
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to load remote overrides', error);
    }
  }
}

export const featureFlagsService = FeatureFlagsService.getInstance();
