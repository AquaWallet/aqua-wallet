import { useState, useEffect, useCallback } from 'react';
import { appSettingsService } from '../AppSettingsService';
import type { AppSettingKey } from '../keys';
import { databaseService } from '../../database';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../types';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useAppSettings';

/**
 * React Hook for working with global app settings.
 *
 * Exposes the typed settings (spread) and their setter. Settings live in the
 * `app_settings` store and are served by an `observeAll()` subscription (one
 * table read per change). Feature flags are owned separately by
 * `FeatureFlagsService` / `useFeatureFlags`.
 */
export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let sub: { unsubscribe(): void } | undefined;

    const load = async () => {
      try {
        // Idempotent: resolves immediately if already ready, awaits the in-flight
        // init if one is running, or starts it. Avoids a one-shot isReady() check
        // racing appService's init sequence (mounts like I18nSync happen before
        // the database has finished initializing).
        await databaseService.initialize();
        if (!isMounted) return;

        sub = appSettingsService.observeAll().subscribe(next => {
          if (!isMounted) return;
          setSettings(next);
          setIsLoading(false);
        });
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to load settings:', error);
        if (!isMounted) return;
        setSettings(DEFAULT_APP_SETTINGS);
        setIsLoading(false);
      }
    };

    load();

    return () => {
      isMounted = false;
      sub?.unsubscribe();
    };
  }, []);

  return {
    ...settings,
    isLoading,

    setValue: useCallback(
      async (key: AppSettingKey, value: string) => await appSettingsService.setValue(key, value),
      [],
    ),

    clearCustomElectrumUrls: useCallback(
      async () => await appSettingsService.clearCustomElectrumUrls(),
      [],
    ),

    // Drop the in-memory cache so the next read re-queries the DB. Needed after a
    // write that bypasses this service (e.g. a bulk database import).
    clearCache: useCallback(() => appSettingsService.clearCache(), []),
  };
}
