import { NativeModules } from 'react-native';
import { logger } from '../../utils/logger';
import type { FlutterPrefEntry, FlutterPrefValue, FlutterStorageDetection } from './types';

const LOG_TAG = 'NativeFlutterStorage';

/** `readDatabaseExport`'s rejection code for a file over the cap: reading it again cannot help. */
export const EXPORT_TOO_LARGE_CODE = 'E_FLUTTER_EXPORT_TOO_LARGE';

export interface INativeFlutterStorage {
  /**
   * Looks without opening: which files and keychain items exist, the store's plain key names for
   * the legacy-cipher check, the master-key alias. Never creates a master key or keysets.
   */
  detect(): Promise<FlutterStorageDetection>;
  /** Every Flutter secure entry, storage prefix stripped, values exactly as Dart wrote them. */
  readSecureEntries(): Promise<Record<string, string>>;
  /**
   * Every `flutter.` preference, prefix stripped, typed as Dart stored it. Nothing is written,
   * except that loading may restore Android's own backup of an interrupted write, as Flutter's
   * next start would have.
   */
  readPreferences(): Promise<Record<string, FlutterPrefEntry>>;
  /**
   * Android's default locale or iOS's first preferred language, e.g. `es-ES`. The tag may carry
   * script or extension subtags too (`zh-Hans-CN`, `en-US-u-fw-mon`), so callers must read the
   * language from the first subtag only.
   */
  readPlatformLocale(): Promise<string>;
  /**
   * `aqua_db_export.json` (Android `app_flutter/`, iOS `Documents/`) as text, or null when there
   * is none. Rejects with `EXPORT_TOO_LARGE_CODE` over 16 MiB. Never reads the `.tmp` sibling.
   */
  readDatabaseExport(): Promise<string | null>;
  /**
   * Debug builds only; rejects when a Flutter secure store already exists. On iOS it first sets
   * `flutter.isFirstRun = false` when absent, also when it then rejects, so items already there
   * pass the stale-keychain gate and `detect()` reports `preferences: true`.
   */
  seedSecureEntriesForTesting(entries: Record<string, string>): Promise<boolean>;
  /** Debug builds only; rejects when Flutter preferences already exist. Lists are encoded as the plugin does. */
  seedPreferencesForTesting(prefs: Record<string, FlutterPrefValue>): Promise<boolean>;
  /** Debug builds only; rejects when an export or its `.tmp` already exists. */
  seedDatabaseExportForTesting(json: string): Promise<boolean>;
}

let missingModuleReported = false;

export function getNativeFlutterStorage(): INativeFlutterStorage | null {
  const module = NativeModules.AquaFlutterStorage as INativeFlutterStorage | undefined;
  if (!module) {
    if (!missingModuleReported) {
      missingModuleReported = true;
      logger.error(LOG_TAG, 'AquaFlutterStorage not linked; Flutter data cannot be migrated');
    }
    return null;
  }
  return module;
}
