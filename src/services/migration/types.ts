import type { StoredWallet } from '../storage/types';
import type { AppSettingKey, FeatureFlagKey, WalletSettingKey } from '../settings/keys';
import type { ImportedSwapOrder } from '../swap/SwapOrderStorage';
import type { ImportedTransactionMetadata } from '../transactions/types';

export interface FlutterStorageDetection {
  /** Android: `FlutterSecureStorage.xml` exists; iOS: at least one item under the Flutter service. */
  secureStore: boolean;
  /** Android: `FlutterSharedPreferences.xml` exists; iOS: at least one `flutter.` key in UserDefaults. */
  preferences: boolean;
  databaseExport: boolean;
  isarDatabase: boolean;
  /** Android only: entries written by the pre-EncryptedSharedPreferences cipher, which aqua-neo cannot read. */
  legacyCipherMarkers: boolean;
  /**
   * iOS: `flutter.isFirstRun == false` is present, so the keychain items belong to this install
   * lineage and not to a Flutter app that was deleted earlier. Android: any Flutter file exists.
   */
  flutterRanOnThisInstall: boolean;
  /** Android only: the EncryptedSharedPreferences master key alias exists in the Keystore. */
  androidMasterKeyPresent?: boolean;
}

export type MigrationDomain = 'secure' | 'preferences' | 'database';

export type DomainStatus = 'pending' | 'done' | 'notNeeded' | 'failed' | 'unsupported';

export interface DomainState {
  status: DomainStatus;
  attempts: number;
  /** Epoch ms of the last status change. */
  at?: number;
  counts?: Record<string, number>;
  /** `code` or `code:id`; never a value. */
  warnings?: string[];
  /** An error message made of codes and key names; never a value. */
  lastError?: string;
  /** Secure domain only: ids of the wallets that came from Flutter, in Flutter's order. */
  walletIds?: string[];
}

export interface FlutterMigrationState {
  version: 1;
  detectedAt?: number;
  detection?: FlutterStorageDetection;
  secure: DomainState;
  preferences: DomainState;
  database: DomainState;
  /** When the user answered Home's notice that Flutter's biometric lock without a passcode was dropped. */
  biometricNoticeAnsweredAt?: number;
}

export interface SecureCounts {
  /** Flutter list entries appended to aqua-neo's list. */
  wallets: number;
  /** `wallet_mnemonic_*` keys written: listed, orphan and legacy. */
  mnemonics: number;
  orphanMnemonics: number;
  legacyMnemonic: number;
  pin: number;
  jan3Tokens: number;
  boltzSecrets: number;
  /** Entries recognised but not migrated (v0 Boltz, malformed values). */
  skipped: number;
  /** Entries with no counterpart in aqua-neo (`salt`, `biometrics_enabled`, unknown keys). */
  ignored: number;
}

/** aqua-neo's `pin` before the run: none, the same PIN Flutter holds (an earlier attempt wrote it), or its own. */
export type ExistingPin = 'none' | 'fromFlutter' | 'own';

export interface SecureMapperContext {
  existingWallets: StoredWallet[];
  existingCurrentWalletId: string | null;
  existingPin: ExistingPin;
  /** Fingerprint of the legacy `mnemonic` phrase, derived by the caller; absent when there is none. */
  legacyWalletId?: string;
  now: () => Date;
}

export interface SecureMigrationPlan {
  /** Written first, each verified by strict read-back; a key aqua-neo already holds is never overwritten. */
  secrets: Record<string, string>;
  /** Written last, only after every secret verified: the reconciled wallet list and the current wallet id. */
  index: Record<string, string>;
  /** Flutter wallets now present in the list (appended or already there), in Flutter's order. */
  walletIds: string[];
  counts: SecureCounts;
  warnings: string[];
}

/** A preference as Dart stored it; the native readers type it the same way on both platforms. */
export type FlutterPrefValue =
  | { type: 'bool'; value: boolean }
  | { type: 'int'; value: number }
  | { type: 'double'; value: number }
  | { type: 'string'; value: string }
  | { type: 'stringList'; value: string[] };

/** What the reader returns per key: a typed value, or a marker for an encoding it could not decode. */
export type FlutterPrefEntry = FlutterPrefValue | { type: 'unreadable' };

export interface PreferencesMapperContext {
  /** Wallets that came from Flutter (the secure domain's `walletIds`); per-wallet settings go only to these. */
  walletIds: readonly string[];
  /**
   * Whether aqua-neo is protected by Flutter's passcode, written by this run or by an earlier
   * attempt: biometrics follow only a migrated passcode.
   */
  pinMigrated: boolean;
  /** Platform locale tag (`es-ES`); the language when Flutter never stored one. */
  platformLocale: string | null;
}

interface PlannedWriteBase {
  /** The value as the settings service stores it. */
  value: string;
  /** Flutter keys the value came from, or `PLATFORM_LOCALE_SOURCE`. */
  from: string[];
  /** Writes sharing a group are taken from Flutter together or kept from aqua-neo together. */
  group?: string;
}

export type PlannedSettingWrite =
  | (PlannedWriteBase & { scope: 'app'; key: AppSettingKey })
  | (PlannedWriteBase & { scope: 'wallet'; key: WalletSettingKey })
  | (PlannedWriteBase & { scope: 'flag'; key: FeatureFlagKey });

/** `noEffect`: a known key whose value is aqua-neo's default already, or that another key overrides. */
export type PreferenceOutcome = 'migrated' | 'noEffect' | 'invalid' | 'dropped' | 'unknown';

export interface PreferenceCounts {
  /** Planned app-level writes. */
  app: number;
  /** Planned per-wallet keys; each lands in every wallet of `wallets`. */
  wallet: number;
  wallets: number;
  flags: number;
  /** 1 when the plan restores the biometric flag. */
  biometric: number;
  /** Flutter keys aqua-neo has no counterpart for, by design. */
  dropped: number;
  /** Flutter keys this build does not know. */
  unknown: number;
  /** Known keys whose value could not be used. */
  invalid: number;
}

export interface SettingsMigrationPlan {
  writes: PlannedSettingWrite[];
  walletIds: string[];
  restoreBiometric: boolean;
  /** What became of every Flutter key, for the report and the diagnostics screen. */
  outcomes: Record<string, PreferenceOutcome>;
  counts: PreferenceCounts;
  warnings: string[];
}

export type FlutterCollection = 'transactions' | 'swapOrders' | 'boltzSwaps' | 'pegOrders';

/** `aqua_db_export.json`: the rows of Flutter's own Isar `exportJson()`, one list per collection. */
export interface FlutterDatabaseExport {
  version: 1;
  /** Epoch ms. */
  exportedAt: number;
  collections: Record<FlutterCollection, unknown[]>;
}

export interface DatabaseMapperContext {
  /** Where a row Flutter stored without a wallet goes: aqua-neo's current wallet if it came from Flutter, else the first. */
  fallbackWalletId: string | null;
  /** Lightning swap ids whose keypair and preimage aqua-neo's keychain holds. */
  boltzIdsWithSecrets: ReadonlySet<string>;
  /** When this import runs (epoch ms): the date of a failed Lightning send whose lockup Flutter never recorded. */
  importedAt: number;
}

export type OrderCollection = Exclude<FlutterCollection, 'transactions'>;

export type OrderSkipReason =
  | 'duplicateOrder'
  | 'noWallet'
  | 'orderMalformed'
  | 'orderServiceUnknown'
  | 'orderAssetUnknown'
  | 'boltzMalformed'
  | 'boltzV0'
  | 'boltzChain'
  | 'boltzNotLiquid'
  | 'boltzNeverFunded'
  | 'boltzNoSecrets'
  | 'pegMalformed';

/** One Flutter order row; `id` is the provider's order id, or `#<isar id>` for a row without one. */
export interface OrderRowOutcome {
  collection: OrderCollection;
  id: string;
  outcome: 'planned' | OrderSkipReason;
  /** aqua-neo's status for a planned row. */
  status?: string;
}

/**
 * "Per row" counters count each Flutter row that has a usable hash and wallet, before rows with the
 * same wallet and hash are merged and before records with nothing to keep are dropped, so they can
 * include rows that end up folded into another row or not planned.
 */
export interface DatabaseCounts {
  /** Transaction records planned: one per wallet and hash, after merging and dropping. */
  transactions: number;
  /** SideShift and Changelly orders planned. */
  crossChainSwaps: number;
  /** Lightning swaps planned. */
  lightningSwaps: number;
  /** Peg orders planned. */
  pegs: number;
  /** Order rows not planned, for any reason; each also has a `rows` entry and a warning. */
  ordersSkipped: number;
  /** Transaction rows with no usable hash: missing, empty or not 64 hex characters. */
  txNoHash: number;
  /**
   * Rows with a usable hash but no usable wallet: an id that is not 8 hex characters, or none
   * stored and no fallback wallet.
   */
  txNoWallet: number;
  /** Entries of the transactions list that are not objects. */
  txMalformed: number;
  /** Rows folded into an earlier row with the same wallet and hash. */
  txMerged: number;
  /** Records dropped after merging because no note, address, rate or blinding data was left. */
  txNothingToKeep: number;
  /**
   * Per row: blinding data that is not comma-separated hex, so not kept; the row may still be
   * planned.
   */
  txBlindingMalformed: number;
  /** Per row: Flutter still showed the send as pending (a ghost row); imported like the others. */
  txFlutterPending: number;
  /**
   * Rows Flutter stored without a wallet, counted where one opens a record under the fallback
   * wallet (a row merged into that record is not counted) and before records with nothing to
   * keep are dropped.
   */
  txWalletAssumed: number;
  /** Per row: a rate whose currency aqua-neo cannot show yet; kept unless the record has one. */
  txRateCurrencyUnknown: number;
  /**
   * Per row: a finite rate above zero whose currency is missing, empty or not three capital
   * letters; that row's rate is not kept.
   */
  txRateCurrencyMissing: number;
  /** Rows merged into a record that already held a different note; the record keeps its note. */
  txNoteConflict: number;
}

export interface DatabaseMigrationPlan {
  /** Lightning swaps, pegs, then cross-chain orders. */
  swapOrders: ImportedSwapOrder[];
  transactions: ImportedTransactionMetadata[];
  rows: OrderRowOutcome[];
  counts: DatabaseCounts;
  warnings: string[];
}
