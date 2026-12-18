import { databaseService } from '../database';
import { secureStorage } from '../storage/SecureStorageService';
import { SecureStorageKeys } from '../storage/StorageKeys';
import { PIN_CONFIG } from '../storage/types';
import type { StoredWallet } from '../storage/types';
import { mnemonicService } from '../mnemonic/MnemonicService';
import type { BiometricRestoreOutcome } from '../pin/PinAuthService';
import { swapOrderStorage } from '../swap/SwapOrderStorage';
import { lnSwapKeyStorage } from '../swap/lightning/LnSwapKeyStorage';
import { LnSwapKind } from '../swap/lightning/LnSwapTypes';
import { transactionMetadataStorage } from '../transactions/TransactionMetadataStorage';
import { errorForLog, logger } from '../../utils/logger';
import { perfTracker } from '../../utils/perfTracker';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';
import { EXPORT_TOO_LARGE_CODE, getNativeFlutterStorage } from './NativeFlutterStorage';
import type { INativeFlutterStorage } from './NativeFlutterStorage';
import {
  emptyMigrationState,
  isDomainResolved,
  readMigrationState,
  resetMigrationState,
  writeMigrationState,
} from './migrationState';
import {
  FLUTTER_SECURE_KEYS,
  findLegacyMnemonic,
  mapSecureEntries,
  normalizeWhitespace,
} from './mappers/secureStorageMapper';
import { mapPreferences } from './mappers/preferencesMapper';
import { DatabaseExportUnreadableError, parseDatabaseExport } from './mappers/databaseExport';
import { lightningSwapsNeedingSecrets, mapDatabaseExport } from './mappers/databaseMapper';
import { classifySecureKey, describeSecureKey } from './inspection/secureKeyDetails';
import type { SecureKeyDetail } from './inspection/secureKeyDetails';
import { describePreferences } from './inspection/preferenceDetails';
import type { PreferenceDetail } from './inspection/preferenceDetails';
import { describeDatabaseExport } from './inspection/databaseDetails';
import type { DatabaseExportDetails } from './inspection/databaseDetails';
import { writeDatabasePlan } from './writers/databaseWriter';
import { writeSecurePlan } from './writers/secureStorageWriter';
import { readStoredSettings, writeSettingsPlan } from './writers/settingsWriter';
import type {
  DatabaseMigrationPlan,
  DomainState,
  DomainStatus,
  ExistingPin,
  FlutterDatabaseExport,
  FlutterMigrationState,
  FlutterPrefEntry,
  FlutterPrefValue,
  FlutterStorageDetection,
  MigrationDomain,
  PreferencesMapperContext,
  SecureMapperContext,
  SecureMigrationPlan,
  SettingsMigrationPlan,
} from './types';

const LOG_TAG = 'FlutterMigration';
const PERF_LABEL = 'flutter-migration';
const MAX_ATTEMPTS = 3;
const LEGACY_CIPHER = 'legacyCipherEntries';
const PIN_CONFLICT = 'pinConflict';
const BIOMETRIC_WITHOUT_PIN = 'biometricWithoutPin';
const STATE_UNAVAILABLE = 'migrationStateUnavailable';
/** The early exit waits for these only, so a later build that implements another domain still runs it. */
const IMPLEMENTED_DOMAINS: readonly MigrationDomain[] = ['secure', 'preferences', 'database'];

const BIOMETRIC_WARNINGS: Record<Exclude<BiometricRestoreOutcome, 'restored'>, string> = {
  kept: 'biometricKept',
  noPin: 'biometricNoPin',
  unavailable: 'biometricUnavailable',
};

// Once Flutter no longer runs, the export cannot change: a failure of the file itself is final.
const isFinalExportFailure = (error: unknown): boolean => {
  if (error instanceof DatabaseExportUnreadableError) return true;
  const code =
    typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return code === EXPORT_TOO_LARGE_CODE;
};

export interface MigrateOptions {
  onProgress?: (migrating: boolean) => void;
  /**
   * Try Again only: removes aqua-neo's passcode. Called when that passcode guards no wallet and
   * is not Flutter's while Flutter is locked, so Flutter's passcode can come over instead.
   */
  dropOrphanPin?: () => Promise<void>;
}

export interface FingerprintCheck {
  walletId: string;
  matches: boolean;
}

export type SecureNoticeKind = 'retryable' | 'unreadable';

export type SecureStoreRefusal = 'absent' | 'staleKeychain' | 'legacyCipher';

export interface SecureKeyInspection {
  /** Set when the store was left closed, so an empty list never reads as an empty store. */
  notOpened: SecureStoreRefusal | 'unlinked' | null;
  details: SecureKeyDetail[];
}

/**
 * The one gate in front of readSecureEntries, for the migration and the diagnostics screen alike.
 * Opening an absent store creates it (Android creates the master key), stale iOS keychain items
 * belong to an earlier install, and opening a legacy-cipher store writes Tink keysets into
 * Flutter's file.
 */
export function secureStoreRefusal(detection: FlutterStorageDetection): SecureStoreRefusal | null {
  if (!detection.secureStore) return 'absent';
  if (!detection.flutterRanOnThisInstall) return 'staleKeychain';
  if (detection.legacyCipherMarkers) return 'legacyCipher';
  return null;
}

interface RunContext {
  native: INativeFlutterStorage;
  state: FlutterMigrationState;
  onProgress: MigrateOptions['onProgress'];
  /** Read once per run, by the first domain that starts. */
  detection: FlutterStorageDetection | null;
  progressShown: boolean;
}

const resolved = (status: DomainStatus, previous: DomainState): DomainState => ({
  ...previous,
  status,
  at: Date.now(),
});

// Settings and history belong to the migrated wallets, and a pending Lightning swap needs keys that
// move with them, so every later domain waits for the wallets to move; behind a failed wallet move
// it neither starts nor counts an attempt until Try Again succeeds, which then runs it in the same
// run. That also keeps Flutter's history out of an aqua-neo held behind someone else's passcode.
const isDue = (domain: MigrationDomain, state: FlutterMigrationState): boolean =>
  !isDomainResolved(state[domain]) &&
  (domain === 'secure' || state.secure.status === 'done' || state.secure.status === 'notNeeded');

const isStoredWallet = (value: unknown): value is StoredWallet =>
  typeof value === 'object' && value !== null && typeof (value as StoredWallet).id === 'string';

function parseExistingWalletList(json: string | null): StoredWallet[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter(isStoredWallet) : [];
  } catch {
    logger.warn(LOG_TAG, 'Existing stored_wallets_list is unreadable; treating it as empty');
    return [];
  }
}

// An attempt killed before its state was saved leaves Flutter's PIN behind; only a different PIN
// is aqua-neo's own.
function classifyExistingPin(
  aquaNeoPin: string | null,
  flutterPin: string | undefined,
): ExistingPin {
  if (aquaNeoPin === null) return 'none';
  return aquaNeoPin === flutterPin ? 'fromFlutter' : 'own';
}

class FlutterMigrationService implements IObservable<FlutterMigrationState | null> {
  private readonly observable = new ObservableManager<FlutterMigrationState | null>(LOG_TAG);
  private state: FlutterMigrationState | null = null;
  private failureNoticeShown = false;
  private inFlight: Promise<void> | null = null;

  subscribe(observer: Observer<FlutterMigrationState | null>): () => void {
    return this.observable.subscribe(observer);
  }

  getState(): FlutterMigrationState | null {
    return this.snapshot();
  }

  /** Never rejects, and a second call while a run is in flight joins that run. */
  migrateIfNeeded(options: MigrateOptions = {}): Promise<void> {
    if (!this.inFlight) {
      this.inFlight = this.run(options)
        .catch(error => {
          logger.error(LOG_TAG, 'Migration run failed outside a domain', error);
        })
        .finally(() => {
          this.inFlight = null;
        });
    }
    return this.inFlight;
  }

  async resetAndRun(): Promise<void> {
    if (this.inFlight) await this.inFlight;
    await resetMigrationState();
    this.forget();
    await this.migrateIfNeeded();
  }

  /**
   * Try Again on the Welcome sheet: one attempt past the cap. It is persisted as the last attempt
   * allowed, so if it dies too, the next launch stops at the cap and shows the sheet again instead
   * of crashing on its own up to MAX_ATTEMPTS more times.
   */
  async retrySecure(options: MigrateOptions = {}): Promise<void> {
    if (this.inFlight) await this.inFlight;
    // The retry answers the notice; it may show again only once the retry has failed.
    this.failureNoticeShown = true;
    try {
      // With the database down at launch nothing was read; Try Again opens it first.
      if (!databaseService.isReady()) await databaseService.initialize();
      const state = await readMigrationState();
      state.secure = { status: 'pending', attempts: MAX_ATTEMPTS - 1 };
      await this.persist(state);
      await this.migrateIfNeeded(options);
    } finally {
      if (this.state?.secure.status !== 'done') {
        this.failureNoticeShown = false;
        this.observable.notify(this.snapshot());
      }
    }
  }

  /** 'unreadable' when a retry cannot help (a legacy-cipher store), 'retryable' for any other failure. */
  secureFailureKind(): SecureNoticeKind | null {
    const secure = this.state?.secure;
    if (!secure) return null;
    const failed =
      secure.status === 'failed' || (secure.status === 'pending' && secure.attempts > 0);
    if (!failed) return null;
    return secure.warnings?.includes(LEGACY_CIPHER) ? 'unreadable' : 'retryable';
  }

  /** The failure kind while its sheet is due: null once the sheet was dismissed, or while Try Again runs. */
  secureNoticeKind(): SecureNoticeKind | null {
    return this.failureNoticeShown ? null : this.secureFailureKind();
  }

  acknowledgeSecureFailureNotice(): void {
    this.failureNoticeShown = true;
    this.observable.notify(this.snapshot());
  }

  /** Flutter locked a wallet that came over with biometrics alone, and Home's notice is unanswered. */
  biometricNoticeDue(): boolean {
    const state = this.state;
    if (!state || state.biometricNoticeAnsweredAt !== undefined) return false;
    return (
      (state.preferences.warnings ?? []).includes(BIOMETRIC_WITHOUT_PIN) &&
      (state.secure.walletIds ?? []).length > 0
    );
  }

  /** Hides the notice at once and keeps the answer in the migration state. Never rejects. */
  acknowledgeBiometricNotice(): Promise<void> {
    const state = this.state;
    if (!state) return Promise.resolve();
    // In place: a run in flight persists this same object.
    state.biometricNoticeAnsweredAt = Date.now();
    this.observable.notify(this.snapshot());
    return this.persist(state);
  }

  /** Diagnostics only: describes every Flutter entry against aqua-neo without exposing a secret. */
  async inspectSecureKeys(): Promise<SecureKeyInspection> {
    const native = getNativeFlutterStorage();
    if (!native) return { notOpened: 'unlinked', details: [] };
    const notOpened = secureStoreRefusal(await native.detect());
    if (notOpened) return { notOpened, details: [] };
    const entries = await native.readSecureEntries();
    const aquaNeoWallets = parseExistingWalletList(
      await secureStorage.get(SecureStorageKeys.storedWalletsList),
    ).map(wallet => ({ id: wallet.id, name: wallet.name }));
    const details: SecureKeyDetail[] = [];
    for (const [flutterKey, flutterValue] of Object.entries(entries)) {
      const aquaNeoKey = await this.aquaNeoKeyFor(flutterKey, flutterValue);
      const aquaNeoValue =
        aquaNeoKey === null ? null : await secureStorage.get(aquaNeoKey).catch(() => null);
      details.push(
        describeSecureKey({ flutterKey, flutterValue, aquaNeoKey, aquaNeoValue, aquaNeoWallets }),
      );
    }
    return { notOpened: null, details };
  }

  /** Diagnostics only: every Flutter preference, where it went and how aqua-neo's copy compares. */
  async inspectPreferences(): Promise<PreferenceDetail[]> {
    const native = getNativeFlutterStorage();
    if (!native) return [];
    if (!(await native.detect()).preferences) return [];
    const prefs = await native.readPreferences();
    const state = this.state ?? (await readMigrationState());
    const { plan, platformLocale } = await this.planPreferences(native, prefs, state);
    const stored = await readStoredSettings(plan);
    const biometricEnabled = await secureStorage
      .get(SecureStorageKeys.biometricEnabled)
      .catch(() => null);
    return describePreferences({ prefs, plan, stored, biometricEnabled, platformLocale });
  }

  /** Diagnostics only: every Flutter order, what the migration makes of it and whether aqua-neo holds it. */
  async inspectDatabaseExport(): Promise<DatabaseExportDetails | null> {
    const native = getNativeFlutterStorage();
    if (!native) return null;
    if (!(await native.detect()).databaseExport) return null;
    const json = await native.readDatabaseExport();
    if (typeof json !== 'string') return null;
    const source = parseDatabaseExport(json);
    const { plan } = await this.planDatabase(
      source,
      this.state ?? (await readMigrationState()),
      true,
    );

    const ordersInAquaNeo = await swapOrderStorage.getExistingOrderIds(
      plan.rows.map(row => row.id),
    );
    const hashesByWallet = new Map<string, string[]>();
    for (const record of plan.transactions) {
      const hashes = hashesByWallet.get(record.walletId);
      if (hashes) hashes.push(record.txHash);
      else hashesByWallet.set(record.walletId, [record.txHash]);
    }
    let transactionsInAquaNeo = 0;
    for (const [walletId, hashes] of hashesByWallet) {
      transactionsInAquaNeo += (await transactionMetadataStorage.getByTxHashes(hashes, walletId))
        .size;
    }
    return describeDatabaseExport({ source, plan, ordersInAquaNeo, transactionsInAquaNeo });
  }

  private async aquaNeoKeyFor(flutterKey: string, flutterValue: string): Promise<string | null> {
    switch (classifySecureKey(flutterKey)) {
      case 'legacyMnemonic':
        try {
          const id = await mnemonicService.generateWalletId(normalizeWhitespace(flutterValue));
          return SecureStorageKeys.walletMnemonic(id);
        } catch {
          return null;
        }
      case 'boltzV0':
      case 'notMigrated':
        return null;
      default:
        return flutterKey;
    }
  }

  /** Diagnostics only: ~1 s of PBKDF2 per wallet, which is why the migration itself never does this. */
  async verifyWalletFingerprints(): Promise<FingerprintCheck[]> {
    const wallets = parseExistingWalletList(
      await secureStorage.get(SecureStorageKeys.storedWalletsList),
    );
    const checks: FingerprintCheck[] = [];
    for (const wallet of wallets) {
      let matches = false;
      try {
        const mnemonic = await secureStorage.get(SecureStorageKeys.walletMnemonic(wallet.id));
        matches =
          mnemonic !== null && (await mnemonicService.generateWalletId(mnemonic)) === wallet.id;
      } catch {
        // A phrase the derivation rejects is reported as a mismatch, not as a failed check.
      }
      checks.push({ walletId: wallet.id, matches });
    }
    return checks;
  }

  async seedSecureEntriesForTesting(entries: Record<string, string>): Promise<void> {
    const native = getNativeFlutterStorage();
    if (!native) throw new Error('AquaFlutterStorage not linked');
    await native.seedSecureEntriesForTesting(entries);
  }

  async seedPreferencesForTesting(prefs: Record<string, FlutterPrefValue>): Promise<void> {
    const native = getNativeFlutterStorage();
    if (!native) throw new Error('AquaFlutterStorage not linked');
    await native.seedPreferencesForTesting(prefs);
  }

  async seedDatabaseExportForTesting(json: string): Promise<void> {
    const native = getNativeFlutterStorage();
    if (!native) throw new Error('AquaFlutterStorage not linked');
    parseDatabaseExport(json);
    await native.seedDatabaseExportForTesting(json);
  }

  /** Test hook: forgets the in-memory snapshot so the next run re-reads the persisted state. */
  resetForTests(): void {
    this.forget();
  }

  private forget(): void {
    this.state = null;
    this.failureNoticeShown = false;
  }

  private snapshot(): FlutterMigrationState | null {
    return this.state ? { ...this.state } : null;
  }

  /**
   * No state row means no attempt can be counted, so nothing is read or written. The store is
   * still looked for: a Flutter user then sees the Welcome sheet that says not to uninstall,
   * instead of a bare Create/Restore, and Try Again opens the database first.
   */
  private async noticeWithoutState(): Promise<void> {
    const native = getNativeFlutterStorage();
    if (!native) return;
    const state = emptyMigrationState();
    state.secure = { status: 'pending', attempts: 1, lastError: STATE_UNAVAILABLE };
    try {
      const detection = await native.detect();
      state.detection = detection;
      const refusal = secureStoreRefusal(detection);
      if (refusal === 'absent' || refusal === 'staleKeychain') return;
      if (refusal === 'legacyCipher') state.secure.warnings = [LEGACY_CIPHER];
    } catch (error) {
      logger.error(LOG_TAG, 'Flutter storage detection failed', error);
    }
    this.state = state;
    this.observable.notify(this.snapshot());
  }

  private report(onProgress: MigrateOptions['onProgress'], migrating: boolean): void {
    try {
      onProgress?.(migrating);
    } catch (error) {
      logger.error(LOG_TAG, 'Progress callback failed', error);
    }
  }

  private async run({ onProgress, dropOrphanPin }: MigrateOptions): Promise<void> {
    let state: FlutterMigrationState;
    try {
      if (!databaseService.isReady()) throw new Error('Database not ready');
      state = await readMigrationState();
    } catch (error) {
      logger.warn(LOG_TAG, 'Migration state unavailable; migration skipped this launch', error);
      await this.noticeWithoutState();
      return;
    }
    this.state = state;
    logger.info(LOG_TAG, `Saved state ${JSON.stringify(state)}`);
    if (!IMPLEMENTED_DOMAINS.some(domain => isDue(domain, state))) {
      this.observable.notify(this.snapshot());
      return;
    }

    const native = getNativeFlutterStorage();
    if (!native) {
      for (const domain of IMPLEMENTED_DOMAINS) {
        if (!isDomainResolved(state[domain]))
          state[domain] = resolved('unsupported', state[domain]);
      }
      await this.persist(state);
      return;
    }

    const run: RunContext = { native, state, onProgress, detection: null, progressShown: false };
    try {
      await this.runDomain(run, 'secure', () => this.runSecureDomain(native, state, dropOrphanPin));
      await this.runDomain(run, 'preferences', () => this.runPreferencesDomain(native, state));
      await this.runDomain(run, 'database', () => this.runDatabaseDomain(native, state));
    } finally {
      if (run.progressShown) {
        this.report(onProgress, false);
        perfTracker.measure(PERF_LABEL, 'end');
      }
    }
  }

  private async runDomain(
    run: RunContext,
    domain: MigrationDomain,
    migrate: () => Promise<void>,
  ): Promise<void> {
    const { state } = run;
    if (!isDue(domain, state)) return;
    if (!(await this.beginAttempt(domain, state))) return;
    if (!(await this.detectOnce(run, domain))) return;
    // Detection found none of this domain's data on the device.
    if (isDomainResolved(state[domain])) return;

    if (!run.progressShown) {
      run.progressShown = true;
      this.report(run.onProgress, true);
    }
    try {
      await migrate();
    } finally {
      await this.persist(state);
    }
  }

  // A run that died mid-way (a native crash) never reached a catch block, so the cap is checked
  // here, before anything can crash again; the attempt itself is counted before the first native call.
  private async beginAttempt(
    domain: MigrationDomain,
    state: FlutterMigrationState,
  ): Promise<boolean> {
    if (state[domain].attempts >= MAX_ATTEMPTS) {
      logger.warn(
        LOG_TAG,
        `${domain} domain stopped: attempt cap of ${MAX_ATTEMPTS} reached by interrupted runs`,
      );
      state[domain] = { ...resolved('failed', state[domain]), lastError: 'attemptCapReached' };
      await this.persist(state);
      return false;
    }
    state[domain].attempts += 1;
    await this.persist(state);
    return true;
  }

  private async detectOnce(
    run: RunContext,
    domain: MigrationDomain,
  ): Promise<FlutterStorageDetection | null> {
    if (run.detection) return run.detection;
    const { state } = run;
    perfTracker.mark(PERF_LABEL);
    let detection: FlutterStorageDetection;
    try {
      detection = await run.native.detect();
    } catch (error) {
      this.recordFailure(domain, state[domain], error);
      await this.persist(state);
      return null;
    }
    run.detection = detection;
    state.detection = detection;
    state.detectedAt = Date.now();
    perfTracker.measure(PERF_LABEL, 'detect');
    logger.info(
      LOG_TAG,
      `Detected secureStore=${detection.secureStore} preferences=${detection.preferences} export=${
        detection.databaseExport
      } isar=${detection.isarDatabase} ranHere=${detection.flutterRanOnThisInstall} refusal=${
        secureStoreRefusal(detection) ?? 'none'
      }`,
    );
    this.resolveAbsentDomains(state, detection);
    await this.persist(state);
    return detection;
  }

  /** A domain whose Flutter data is not on this install is done before it starts. */
  private resolveAbsentDomains(
    state: FlutterMigrationState,
    detection: FlutterStorageDetection,
  ): void {
    const notNeeded = (domain: MigrationDomain, warnings?: string[]): void => {
      if (isDomainResolved(state[domain])) return;
      state[domain] = {
        ...resolved('notNeeded', state[domain]),
        ...(warnings ? { warnings } : {}),
      };
    };
    const refusal = secureStoreRefusal(detection);
    if (refusal === 'absent') {
      notNeeded('secure');
    } else if (refusal === 'staleKeychain' && !isDomainResolved(state.secure)) {
      logger.warn(
        LOG_TAG,
        'Flutter keychain items without Flutter preferences: stale, left in place',
      );
      notNeeded('secure', ['staleKeychain']);
    }
    if (!detection.preferences || !detection.flutterRanOnThisInstall) notNeeded('preferences');
    // Flutter no longer runs to write an export, and this build reads no other copy of the history.
    if (!detection.databaseExport) {
      notNeeded('database', detection.isarDatabase ? ['exportMissing'] : undefined);
    }
  }

  private async runSecureDomain(
    native: INativeFlutterStorage,
    state: FlutterMigrationState,
    dropOrphanPin: MigrateOptions['dropOrphanPin'],
  ): Promise<void> {
    // Entries the pre-EncryptedSharedPreferences cipher wrote make the store's getAll() throw as a
    // whole, and opening a store that has no Tink keysets would write keysets into Flutter's file;
    // the domain fails at once, without a read, and the restore sheet shows. Absent and stale
    // stores never get here: resolveAbsentDomains settled them through the same gate.
    if (state.detection && secureStoreRefusal(state.detection) === 'legacyCipher') {
      state.secure.warnings = [...(state.secure.warnings ?? []), LEGACY_CIPHER];
      this.recordFailure('secure', state.secure, new Error(LEGACY_CIPHER), true);
      return;
    }

    let entries: Record<string, string>;
    try {
      entries = await native.readSecureEntries();
    } catch (error) {
      this.recordFailure('secure', state.secure, error);
      return;
    }
    perfTracker.measure(PERF_LABEL, 'readSecureEntries');
    logger.info(LOG_TAG, `Read Flutter secure entries [${Object.keys(entries).sort().join(',')}]`);

    let plan: SecureMigrationPlan | null = null;
    try {
      if (dropOrphanPin && (await this.holdsOrphanForeignPin(entries))) {
        logger.warn(LOG_TAG, "Removing a passcode that guards no wallet to bring Flutter's");
        await dropOrphanPin();
      }
      const context = await this.buildContext(entries);
      plan = mapSecureEntries(entries, context);
      logger.info(
        LOG_TAG,
        `aqua-neo before import: wallets=[${context.existingWallets
          .map(wallet => wallet.id)
          .join(',')}] current=${context.existingCurrentWalletId ?? 'none'} pin=${
          context.existingPin
        }; mapped: accepted=[${plan.walletIds.join(',')}] index=[${Object.keys(plan.index).join(
          ',',
        )}] warnings=[${plan.warnings.join(',')}]`,
      );
      if (await this.wouldLandUnderForeignPin(entries, plan)) {
        state.secure.warnings = [...plan.warnings, PIN_CONFLICT];
        this.recordFailure('secure', state.secure, new Error(PIN_CONFLICT), true);
        return;
      }
      const result = await writeSecurePlan(plan);
      perfTracker.measure(PERF_LABEL, 'writeSecurePlan');

      const warnings = [...plan.warnings, ...result.conflicts.map(key => `secretKept:${key}`)];
      state.secure = {
        status: 'done',
        attempts: state.secure.attempts,
        at: Date.now(),
        counts: { ...plan.counts },
        warnings,
        walletIds: plan.walletIds,
      };
      logger.info(
        LOG_TAG,
        `Secure domain done: wallets=${plan.counts.wallets} written=${result.written.length} kept=${
          result.skipped.length + result.conflicts.length
        } warnings=[${warnings.join(',')}]`,
      );
    } catch (error) {
      if (plan) state.secure.warnings = [...plan.warnings];
      this.recordFailure('secure', state.secure, error);
    }
  }

  private async runPreferencesDomain(
    native: INativeFlutterStorage,
    state: FlutterMigrationState,
  ): Promise<void> {
    let prefs: Record<string, FlutterPrefEntry>;
    try {
      prefs = await native.readPreferences();
    } catch (error) {
      this.recordFailure('preferences', state.preferences, error);
      return;
    }
    perfTracker.measure(PERF_LABEL, 'readPreferences');
    logger.info(LOG_TAG, `Read ${Object.keys(prefs).length} Flutter preferences`);

    try {
      const { plan } = await this.planPreferences(native, prefs, state);
      const result = await writeSettingsPlan(plan);
      perfTracker.measure(PERF_LABEL, 'writeSettingsPlan');

      const warnings = [
        ...plan.warnings,
        ...result.kept.map(key => `settingKept:${key}`),
        ...(result.biometric !== null && result.biometric !== 'restored'
          ? [BIOMETRIC_WARNINGS[result.biometric]]
          : []),
      ];
      state.preferences = {
        status: 'done',
        attempts: state.preferences.attempts,
        at: Date.now(),
        counts: {
          ...plan.counts,
          biometric: result.biometric === 'restored' ? 1 : 0,
          written: result.written,
          kept: result.kept.length,
        },
        warnings,
      };
      logger.info(
        LOG_TAG,
        `Preferences domain done: written=${result.written} skipped=${result.skipped} kept=${result.kept.length} warnings=${warnings.length}`,
      );
    } catch (error) {
      this.recordFailure('preferences', state.preferences, error);
    }
  }

  private async planPreferences(
    native: INativeFlutterStorage,
    prefs: Record<string, FlutterPrefEntry>,
    state: FlutterMigrationState,
  ): Promise<{ plan: SettingsMigrationPlan; platformLocale: string | null }> {
    let platformLocale: string | null = null;
    try {
      platformLocale = await native.readPlatformLocale();
    } catch (error) {
      logger.warn(LOG_TAG, 'Platform locale unavailable; no language fallback', error);
    }
    return {
      plan: mapPreferences(prefs, this.preferencesContext(state, platformLocale)),
      platformLocale,
    };
  }

  private preferencesContext(
    state: FlutterMigrationState,
    platformLocale: string | null,
  ): PreferencesMapperContext {
    return {
      walletIds: state.secure.walletIds ?? [],
      pinMigrated: state.secure.counts?.pin === 1,
      platformLocale,
    };
  }

  private async runDatabaseDomain(
    native: INativeFlutterStorage,
    state: FlutterMigrationState,
  ): Promise<void> {
    let json: string | null;
    try {
      json = await native.readDatabaseExport();
    } catch (error) {
      this.recordFailure('database', state.database, error, isFinalExportFailure(error));
      return;
    }
    perfTracker.measure(PERF_LABEL, 'readDatabaseExport');
    if (typeof json !== 'string') {
      state.database = { ...resolved('notNeeded', state.database), warnings: ['exportMissing'] };
      return;
    }
    logger.info(LOG_TAG, `Read ${json.length} characters of Flutter database export`);

    try {
      // True when this run is the last attempt the cap allows: beginAttempt has already counted it.
      const lastAttempt = state.database.attempts >= MAX_ATTEMPTS;
      const { plan, warnings: readWarnings } = await this.planDatabase(
        parseDatabaseExport(json),
        state,
        lastAttempt,
      );
      const result = await writeDatabasePlan(plan);
      perfTracker.measure(PERF_LABEL, 'writeDatabasePlan');

      const warnings = [
        ...plan.warnings,
        ...readWarnings,
        ...result.ordersKept.map(id => `orderKept:${id}`),
      ];
      state.database = {
        status: 'done',
        attempts: state.database.attempts,
        at: Date.now(),
        counts: {
          ...plan.counts,
          ordersWritten: result.ordersWritten,
          ordersKept: result.ordersKept.length,
          transactionsWritten: result.transactionsWritten,
          transactionsFilled: result.transactionsFilled,
          transactionsUnchanged: result.transactionsUnchanged,
        },
        warnings,
      };
      logger.info(
        LOG_TAG,
        `Database domain done: orders=${result.ordersWritten} kept=${result.ordersKept.length} transactions=${result.transactionsWritten} filled=${result.transactionsFilled} skipped=${plan.counts.ordersSkipped} warnings=${warnings.length}`,
      );
    } catch (error) {
      this.recordFailure('database', state.database, error, isFinalExportFailure(error));
    }
  }

  /**
   * A keychain read error fails the attempt, to be retried next launch, unless `lenient`: on the
   * last attempt one entry that never reads must not cost the whole history, so a swap whose
   * secrets cannot be read is skipped and named, and an unreadable current wallet id counts as none.
   */
  private async planDatabase(
    source: FlutterDatabaseExport,
    state: FlutterMigrationState,
    lenient: boolean,
  ): Promise<{ plan: DatabaseMigrationPlan; warnings: string[] }> {
    const warnings: string[] = [];
    const walletIds = state.secure.walletIds ?? [];
    let current: string | null = null;
    try {
      current = await secureStorage.get(SecureStorageKeys.currentWalletId);
    } catch (error) {
      if (!lenient) throw error;
    }
    const boltzIdsWithSecrets = new Set<string>();
    for (const { boltzId, kind } of lightningSwapsNeedingSecrets(source)) {
      try {
        if (await this.hasSwapSecrets(boltzId, kind)) boltzIdsWithSecrets.add(boltzId);
      } catch (error) {
        if (!lenient) throw error;
        warnings.push(`boltzSecretsUnreadable:${boltzId}`);
      }
    }
    const plan = mapDatabaseExport(source, {
      fallbackWalletId:
        current !== null && walletIds.includes(current) ? current : walletIds[0] ?? null,
      boltzIdsWithSecrets,
      importedAt: Date.now(),
    });
    return { plan, warnings };
  }

  // The reads a claim or refund makes: a keychain error still throws and fails the attempt, rather
  // than dropping a swap holding money, and a value that does not parse counts as missing.
  private async hasSwapSecrets(boltzId: string, kind: LnSwapKind): Promise<boolean> {
    return (
      (await lnSwapKeyStorage.getKeypair(boltzId, kind)) !== null &&
      (await lnSwapKeyStorage.getPreimage(boltzId, kind)) !== null
    );
  }

  /**
   * Flutter's secrets never land under a passcode Flutter did not have: whoever holds the phone
   * could interrupt the migration, set their own passcode in aqua-neo and have a later run add
   * the wallets behind it. Nothing new to write, or no passcode in Flutter, is no conflict.
   */
  private async wouldLandUnderForeignPin(
    entries: Record<string, string>,
    plan: SecureMigrationPlan,
  ): Promise<boolean> {
    if (!(await this.holdsForeignPin(entries))) return false;
    if (plan.counts.wallets > 0) return true;
    for (const key of Object.keys(plan.secrets)) {
      // get(), not has(): a read error must fail the attempt as retryable, not read as "absent".
      if ((await secureStorage.get(key)) === null) return true;
    }
    return false;
  }

  /**
   * Flutter holds a passcode and aqua-neo holds a different one. Flutter's biometric lock without
   * a passcode is one of its preferences, which this domain does not read.
   */
  private async holdsForeignPin(entries: Record<string, string>): Promise<boolean> {
    const flutterPin = entries[FLUTTER_SECURE_KEYS.pin];
    if (flutterPin === undefined) return false;
    const aquaNeoPin = await secureStorage.get(SecureStorageKeys.pin);
    return aquaNeoPin !== null && aquaNeoPin !== flutterPin;
  }

  /**
   * A foreign passcode with no wallet behind it, as deleting the last wallet leaves one, that
   * Flutter's own valid passcode can replace; a malformed one would leave the wallets with none.
   * The list is read strictly: a read error throws, and an unreadable list counts as holding
   * wallets.
   */
  private async holdsOrphanForeignPin(entries: Record<string, string>): Promise<boolean> {
    if (!PIN_CONFIG.PIN_REGEX.test(entries[FLUTTER_SECURE_KEYS.pin] ?? '')) return false;
    if (!(await this.holdsForeignPin(entries))) return false;
    const listJson = await secureStorage.get(SecureStorageKeys.storedWalletsList);
    if (listJson === null) return true;
    try {
      const parsed: unknown = JSON.parse(listJson);
      return Array.isArray(parsed) && parsed.length === 0;
    } catch {
      return false;
    }
  }

  private async buildContext(entries: Record<string, string>): Promise<SecureMapperContext> {
    const [listJson, currentWalletId, pin] = await Promise.all([
      secureStorage.get(SecureStorageKeys.storedWalletsList),
      secureStorage.get(SecureStorageKeys.currentWalletId),
      secureStorage.get(SecureStorageKeys.pin),
    ]);
    const legacyPhrase = findLegacyMnemonic(entries);
    let legacyWalletId: string | undefined;
    if (legacyPhrase) {
      try {
        legacyWalletId = await mnemonicService.generateWalletId(legacyPhrase);
      } catch (error) {
        // The mapper keeps the phrase under its own key when no id arrives; a derivation
        // failure must never fail the whole domain.
        logger.warn(
          LOG_TAG,
          'Legacy mnemonic id derivation failed; keeping the phrase unlisted',
          error,
        );
      }
    }
    return {
      existingWallets: parseExistingWalletList(listJson),
      existingCurrentWalletId: currentWalletId,
      existingPin: classifyExistingPin(pin, entries[FLUTTER_SECURE_KEYS.pin]),
      legacyWalletId,
      now: () => new Date(),
    };
  }

  private recordFailure(
    domain: MigrationDomain,
    target: DomainState,
    error: unknown,
    terminal = false,
  ): void {
    const message = error instanceof Error ? error.message : String(error);
    target.status = terminal || target.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
    target.lastError = message;
    target.at = Date.now();
    logger.error(
      LOG_TAG,
      `${domain} domain attempt ${target.attempts} failed (${target.status}): ${errorForLog(
        error,
      )}`,
    );
  }

  private async persist(state: FlutterMigrationState): Promise<void> {
    try {
      await writeMigrationState(state);
    } catch (error) {
      logger.error(LOG_TAG, 'Could not persist migration state', error);
    }
    this.state = state;
    this.observable.notify(this.snapshot());
  }
}

export const flutterMigrationService = new FlutterMigrationService();
