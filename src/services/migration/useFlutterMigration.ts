import { useEffect, useState } from 'react';
import { flutterMigrationService } from './FlutterMigrationService';
import type { SecureNoticeKind } from './FlutterMigrationService';
import type { FlutterMigrationState, FlutterPrefValue } from './types';

const acknowledgeSecureFailureNotice = (): void =>
  flutterMigrationService.acknowledgeSecureFailureNotice();
const acknowledgeBiometricNotice = (): Promise<void> =>
  flutterMigrationService.acknowledgeBiometricNotice();
const resetAndRun = (): Promise<void> => flutterMigrationService.resetAndRun();
const inspectSecureKeys = () => flutterMigrationService.inspectSecureKeys();
const inspectPreferences = () => flutterMigrationService.inspectPreferences();
const inspectDatabaseExport = () => flutterMigrationService.inspectDatabaseExport();
const verifyWalletFingerprints = () => flutterMigrationService.verifyWalletFingerprints();
const seedSecureEntriesForTesting = (entries: Record<string, string>): Promise<void> =>
  flutterMigrationService.seedSecureEntriesForTesting(entries);
const seedPreferencesForTesting = (prefs: Record<string, FlutterPrefValue>): Promise<void> =>
  flutterMigrationService.seedPreferencesForTesting(prefs);
const seedDatabaseExportForTesting = (json: string): Promise<void> =>
  flutterMigrationService.seedDatabaseExportForTesting(json);

export function useFlutterMigration() {
  const [state, setState] = useState<FlutterMigrationState | null>(
    flutterMigrationService.getState(),
  );
  const [secureFailureKind, setSecureFailureKind] = useState<SecureNoticeKind | null>(
    flutterMigrationService.secureFailureKind(),
  );
  const [secureNoticeKind, setSecureNoticeKind] = useState<SecureNoticeKind | null>(
    flutterMigrationService.secureNoticeKind(),
  );
  const [biometricNoticeDue, setBiometricNoticeDue] = useState(
    flutterMigrationService.biometricNoticeDue(),
  );

  useEffect(() => {
    const sync = (next: FlutterMigrationState | null): void => {
      setState(next);
      setSecureFailureKind(flutterMigrationService.secureFailureKind());
      setSecureNoticeKind(flutterMigrationService.secureNoticeKind());
      setBiometricNoticeDue(flutterMigrationService.biometricNoticeDue());
    };
    const unsubscribe = flutterMigrationService.subscribe(sync);
    sync(flutterMigrationService.getState());
    return unsubscribe;
  }, []);

  return {
    state,
    secureFailureKind,
    secureNoticeKind,
    acknowledgeSecureFailureNotice,
    biometricNoticeDue,
    acknowledgeBiometricNotice,
    resetAndRun,
    inspectSecureKeys,
    inspectPreferences,
    inspectDatabaseExport,
    verifyWalletFingerprints,
    seedSecureEntriesForTesting,
    seedPreferencesForTesting,
    seedDatabaseExportForTesting,
  };
}
