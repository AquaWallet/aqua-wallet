import type { INativeFlutterStorage } from '../../src/services/migration/NativeFlutterStorage';
import type { SecureNoticeKind } from '../../src/services/migration/FlutterMigrationService';
import type {
  FlutterMigrationState,
  FlutterPrefEntry,
  FlutterStorageDetection,
} from '../../src/services/migration/types';

// babel-plugin-jest-hoist only lets a jest.mock factory see variables whose names start with `mock`.
const mockKeychain = new Map<string, string>();
const mockFailingSaves = new Set<string>();
const mockCorruptReads = new Set<string>();
const mockThrowingReads = new Set<string>();

jest.mock('../../src/services/storage/SecureStorageService', () => ({
  secureStorage: {
    get: jest.fn(async (key: string) => {
      if (mockThrowingReads.has(key)) throw new Error(`Failed to read key: ${key}`);
      if (!mockKeychain.has(key)) return null;
      return mockCorruptReads.has(key) ? 'corrupt' : mockKeychain.get(key);
    }),
    save: jest.fn(async (key: string, value: string) => {
      if (mockFailingSaves.has(key)) throw new Error(`Failed to save key: ${key}`);
      mockKeychain.set(key, value);
    }),
    delete: jest.fn(async (key: string) => {
      mockKeychain.delete(key);
    }),
    // Like the real one, a read error answers false.
    has: jest.fn(async (key: string) => !mockThrowingReads.has(key) && mockKeychain.has(key)),
  },
}));

let mockNative: Partial<INativeFlutterStorage> | null = null;
jest.mock('../../src/services/migration/NativeFlutterStorage', () => ({
  ...jest.requireActual('../../src/services/migration/NativeFlutterStorage'),
  getNativeFlutterStorage: () => mockNative,
}));

const mockRestoreBiometricFlag = jest.fn();
jest.mock('../../src/services/pin/PinAuthService', () => ({
  pinAuthService: { restoreBiometricFlag: () => mockRestoreBiometricFlag() },
}));

// FeatureFlagsService reaches the native NetInfo stack through the connectivity service.
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => true },
}));

import { databaseService } from '../../src/services/database';
import { secureStorage } from '../../src/services/storage/SecureStorageService';
import { flutterMigrationService } from '../../src/services/migration/FlutterMigrationService';
import * as migrationState from '../../src/services/migration/migrationState';
import {
  emptyMigrationState,
  readMigrationState,
  writeMigrationState,
} from '../../src/services/migration/migrationState';
import { formatMigrationReport } from '../../src/services/migration/MigrationReport';
import { appSettingsService } from '../../src/services/settings/AppSettingsService';
import { walletSettingsService } from '../../src/services/settings/WalletSettingsService';
import { WalletSettingKeys } from '../../src/services/settings/keys';
import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';
import { swapOrderStorage } from '../../src/services/swap/SwapOrderStorage';
import { transactionMetadataStorage } from '../../src/services/transactions/TransactionMetadataStorage';
import { AssetLiquidId } from '../../src/services/wallet/types';
import { logger } from '../../src/utils/logger';

const M1 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const M2 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const M3 =
  'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote';
const ID1 = '73c5da0a';
const ID2 = 'b8688df1';
const LN_ID = 'Swap0001';

const flutterPresent: FlutterStorageDetection = {
  secureStore: true,
  preferences: true,
  databaseExport: false,
  isarDatabase: true,
  legacyCipherMarkers: false,
  flutterRanOnThisInstall: true,
};

const nothing: FlutterStorageDetection = {
  secureStore: false,
  preferences: false,
  databaseExport: false,
  isarDatabase: false,
  legacyCipherMarkers: false,
  flutterRanOnThisInstall: false,
};

const twoWallets = (): Record<string, string> => ({
  stored_wallets_list: JSON.stringify([
    { id: ID1, name: 'Main', createdAt: '2026-09-23T10:18:22.123456' },
    { id: ID2, name: 'Savings', createdAt: '2026-09-23T10:20:00.000000' },
  ]),
  [`wallet_mnemonic_${ID1}`]: M1,
  [`wallet_mnemonic_${ID2}`]: M2,
  current_wallet_id: ID2,
  pin: '246813',
  pin_failed_attempts: '2',
  [`boltzNormalPrivateKey_${LN_ID}`]: JSON.stringify({ publicKey: '02', secretKey: '01' }),
});

/** The settings flutter_m07 carries, plus a biometric flag the emulator could not set. */
const m07Prefs = (): Record<string, FlutterPrefEntry> => ({
  theme: { type: 'string', value: 'dark' },
  language_code: { type: 'string', value: 'es' },
  exchange_rate: { type: 'string', value: 'EUR' },
  price_source: { type: 'string', value: 'KRAKEN' },
  display_units: { type: 'string', value: 'Sats' },
  block_explorer: { type: 'string', value: 'mempool.space' },
  region: { type: 'string', value: JSON.stringify({ Name: 'Mexico', ISO: 'MX' }) },
  balance_hidden: { type: 'bool', value: true },
  direct_peg_in: { type: 'bool', value: true },
  auto_lock_after: { type: 'int', value: 45 },
  biometric: { type: 'bool', value: true },
  user_assets: { type: 'stringList', value: [AssetLiquidId.LBTC, AssetLiquidId.MEX] },
  isFirstRun: { type: 'bool', value: false },
});

const T0_US = Date.parse('2026-09-24T08:36:30.173Z') * 1000;
const txHash = (n: number): string => n.toString(16).padStart(64, '0');
const withExport: FlutterStorageDetection = { ...flutterPresent, databaseExport: true };

/** Flutter's entries plus the preimage that makes its Lightning swap claimable or refundable. */
const withSwapSecrets = (): Record<string, string> => ({
  ...twoWallets(),
  [`boltzNormalPreImage_${LN_ID}`]: JSON.stringify({ value: '', sha256: 'aa', hash160: 'bb' }),
});

const txRow = (over: Record<string, unknown>): Record<string, unknown> => ({
  isGhost: false,
  note: null,
  type: null,
  assetId: null,
  receiveAddress: null,
  exchangeRateAtExecution: null,
  currencyAtExecution: null,
  blindingData: null,
  ...over,
});

const flutterExport = (collections: Record<string, unknown[]>): string =>
  JSON.stringify({ version: 1, exportedAt: '2026-09-24T09:51:49.509996Z', collections });

const boltzRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  boltzId: LN_ID,
  version: 'v2',
  kind: 'submarine',
  network: 'liquid',
  lastKnownStatus: 'invoicePending',
  walletId: ID2,
  hashlock: 'c'.repeat(40),
  receiverPubkey: `02${'d'.repeat(64)}`,
  senderPubkey: `03${'e'.repeat(64)}`,
  blindingKey: 'b'.repeat(64),
  locktime: 4122230,
  outAmount: 1022,
  scriptAddress: 'lq1p-lockup',
  fundingAddrs: 'lq1p-lockup',
  invoice: null,
  boltzUrl: 'https://indra.test/v2',
  onchainSubmarineTxId: txHash(9),
  claimTxId: null,
  refundTxId: null,
  outAddress: null,
  createdAt: T0_US,
  ...over,
});

/** A pending submarine swap, a SideShift order, a peg-in never refreshed, and three transaction rows. */
const historyExport = (): string =>
  flutterExport({
    transactions: [
      txRow({ id: 1, txhash: txHash(1), walletId: ID1, note: 'rent' }),
      txRow({
        id: 7,
        txhash: txHash(9),
        walletId: ID2,
        type: 'boltzSwap',
        assetId: 'lightning',
        receiveAddress: 'lnbc-typed',
      }),
      txRow({
        id: 8,
        txhash: txHash(9),
        walletId: ID2,
        type: 'boltzSwap',
        assetId: 'lightning',
        note: 'coffee',
        exchangeRateAtExecution: 83046.97,
        currencyAtExecution: 'EUR',
      }),
    ],
    swapOrders: [
      {
        orderId: 'shift-1',
        walletId: ID2,
        serviceType: 'sideshift',
        fromAsset: AssetLiquidId.USDt,
        toAsset: 'trx-usdt',
        depositAddress: 'lq1-deposit',
        depositAmount: '31.5',
        settleAddress: 'T-settle',
        settleAmount: '29',
        status: 'waiting',
        type: 'fixed',
        serviceFeeType: 'percentageFee',
        serviceFeeValue: '0.9',
        serviceFeeCurrency: 'sats',
        createdAt: T0_US,
        updatedAt: null,
        expiresAt: T0_US + 900_000_000,
      },
    ],
    boltzSwaps: [boltzRow()],
    pegOrders: [
      {
        orderId: 'peg-1',
        walletId: ID1,
        isPegIn: true,
        amount: 0,
        txhash: null,
        depositAddress: 'bc1p-peg',
        receiveAddress: 'VJL-receive',
        createdAt: T0_US,
        statusJson: JSON.stringify({
          addr: 'bc1p-peg',
          addr_recv: 'VJL-receive',
          created_at: T0_US / 1000,
          expires_at: 0,
          list: [],
          order_id: 'peg-1',
          peg_in: true,
        }),
      },
    ],
  });

const fake = (
  detection: FlutterStorageDetection,
  entries: Record<string, string>,
  prefs: Record<string, FlutterPrefEntry> = {},
  exportJson: string | null = null,
) => ({
  detect: jest.fn(async () => detection),
  readSecureEntries: jest.fn(async () => entries),
  readPreferences: jest.fn(async () => prefs),
  readPlatformLocale: jest.fn(async () => 'en-US'),
  readDatabaseExport: jest.fn(async () => exportJson),
  seedSecureEntriesForTesting: jest.fn(async () => true),
  seedPreferencesForTesting: jest.fn(async () => true),
  seedDatabaseExportForTesting: jest.fn(async () => true),
});

/** Records every logger call from now on; the returned text shows an Error by its message. */
const captureLogs = (): (() => string) => {
  const calls: unknown[][] = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    jest.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    });
  }
  return () =>
    JSON.stringify(calls, (_key, value: unknown) =>
      value instanceof Error ? value.message : value,
    );
};

describe('flutterMigrationService', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
    mockKeychain.clear();
    mockFailingSaves.clear();
    mockCorruptReads.clear();
    mockThrowingReads.clear();
    mockNative = null;
    appSettingsService.clearCache();
    walletSettingsService.clearCache();
    mockRestoreBiometricFlag.mockImplementation(async () => {
      mockKeychain.set('biometric_enabled', 'true');
      return 'restored';
    });
    flutterMigrationService.resetForTests();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fresh install: one detect, every domain notNeeded, no reads, no progress UI', async () => {
    const native = fake(nothing, {});
    mockNative = native;
    const onProgress = jest.fn();

    await flutterMigrationService.migrateIfNeeded({ onProgress });

    const state = await readMigrationState();
    expect(state.secure.status).toBe('notNeeded');
    expect(state.preferences.status).toBe('notNeeded');
    expect(state.database.status).toBe('notNeeded');
    expect(native.detect).toHaveBeenCalledTimes(1);
    expect(native.readSecureEntries).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
    expect(mockKeychain.size).toBe(0);
  });

  it('persists the attempt before detection so a crash mid-run still counts', async () => {
    let attemptsSeenByDetect = -1;
    mockNative = {
      detect: jest.fn(async () => {
        attemptsSeenByDetect = (await readMigrationState()).secure.attempts;
        return nothing;
      }),
    };

    await flutterMigrationService.migrateIfNeeded();

    expect(attemptsSeenByDetect).toBe(1);
  });

  it('stops before detection once the attempt cap is reached, so a crash loop ends', async () => {
    const crashed = emptyMigrationState();
    crashed.secure = { status: 'pending', attempts: 3, lastError: 'Failed to read key: pin' };
    await writeMigrationState(crashed);
    const native = fake(flutterPresent, twoWallets());
    mockNative = native;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    await flutterMigrationService.migrateIfNeeded();

    expect(native.detect).not.toHaveBeenCalled();
    expect((await readMigrationState()).secure).toMatchObject({
      status: 'failed',
      attempts: 3,
      lastError: 'attemptCapReached',
    });
    expect(flutterMigrationService.secureNoticeKind()).toBe('retryable');
    expect(warn).toHaveBeenCalledWith('FlutterMigration', expect.stringContaining('attempt cap'));
  });

  it('re-checks a missing native module on the next launch instead of giving up', async () => {
    await flutterMigrationService.migrateIfNeeded();
    expect((await readMigrationState()).secure.status).toBe('unsupported');

    flutterMigrationService.resetForTests();
    mockNative = fake(flutterPresent, twoWallets());
    await flutterMigrationService.migrateIfNeeded();

    expect((await readMigrationState()).secure.status).toBe('done');
  });

  it('migrates the secure domain, shows progress, and never runs again', async () => {
    mockNative = fake(flutterPresent, twoWallets());
    const onProgress = jest.fn();

    await flutterMigrationService.migrateIfNeeded({ onProgress });

    expect(onProgress.mock.calls).toEqual([[true], [false]]);
    expect(mockKeychain.get(`wallet_mnemonic_${ID1}`)).toBe(M1);
    expect(mockKeychain.get(`wallet_mnemonic_${ID2}`)).toBe(M2);
    expect(mockKeychain.get('current_wallet_id')).toBe(ID2);
    expect(mockKeychain.get('pin')).toBe('246813');
    expect(mockKeychain.get(`boltzNormalPrivateKey_${LN_ID}`)).toBeDefined();
    expect(
      JSON.parse(mockKeychain.get('stored_wallets_list') ?? '[]').map((w: { id: string }) => w.id),
    ).toEqual([ID1, ID2]);

    const state = await readMigrationState();
    expect(state.secure).toMatchObject({ status: 'done', attempts: 1, walletIds: [ID1, ID2] });
    expect(state.secure.counts).toMatchObject({ wallets: 2, pin: 1, boltzSecrets: 1 });
    expect(state.preferences.status).toBe('done');
    // The fixture detection has Flutter's Isar file but no export: nothing this build can read.
    expect(state.database).toMatchObject({ status: 'notNeeded', warnings: ['exportMissing'] });
    expect(flutterMigrationService.getState()).toEqual(state);

    const second = fake(flutterPresent, twoWallets());
    mockNative = second;
    await flutterMigrationService.migrateIfNeeded({ onProgress });
    expect(second.detect).not.toHaveBeenCalled();
  });

  it('leaves stale iOS keychain items alone', async () => {
    const native = fake(
      { ...flutterPresent, preferences: false, flutterRanOnThisInstall: false },
      twoWallets(),
    );
    mockNative = native;

    await flutterMigrationService.migrateIfNeeded();

    const state = await readMigrationState();
    expect(state.secure).toMatchObject({ status: 'notNeeded', warnings: ['staleKeychain'] });
    expect(native.readSecureEntries).not.toHaveBeenCalled();
    expect(mockKeychain.size).toBe(0);
  });

  it('keeps a legacy phrase the id derivation rejects, without failing the domain', async () => {
    mockNative = fake(flutterPresent, { mnemonic: 'abandon abandon' });

    await flutterMigrationService.migrateIfNeeded();

    expect(mockKeychain.get('mnemonic')).toBe('abandon abandon');
    const state = await readMigrationState();
    expect(state.secure).toMatchObject({ status: 'done', attempts: 1 });
    expect(state.secure.warnings).toContain('legacyMnemonicNoId');
  });

  it('fails at once, without a read, when the store holds legacy-cipher entries', async () => {
    const native = fake({ ...flutterPresent, legacyCipherMarkers: true }, twoWallets());
    mockNative = native;

    await flutterMigrationService.migrateIfNeeded();

    expect(native.readSecureEntries).not.toHaveBeenCalled();
    const state = await readMigrationState();
    expect(state.secure).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: 'legacyCipherEntries',
    });
    expect(state.secure.warnings).toContain('legacyCipherEntries');
    expect(mockKeychain.size).toBe(0);
    expect(flutterMigrationService.secureNoticeKind()).toBe('unreadable');
    flutterMigrationService.acknowledgeSecureFailureNotice();
    expect(flutterMigrationService.secureNoticeKind()).toBeNull();
    // The sheet keeps its text while it slides out.
    expect(flutterMigrationService.secureFailureKind()).toBe('unreadable');
  });

  it('read-back mismatch: the key is deleted, the index is never written, the domain retries', async () => {
    mockNative = fake(flutterPresent, twoWallets());
    mockCorruptReads.add(`wallet_mnemonic_${ID2}`);

    await flutterMigrationService.migrateIfNeeded();

    expect(mockKeychain.has(`wallet_mnemonic_${ID2}`)).toBe(false);
    expect(mockKeychain.has('stored_wallets_list')).toBe(false);
    expect(mockKeychain.has('current_wallet_id')).toBe(false);
    const state = await readMigrationState();
    expect(state.secure).toMatchObject({ status: 'pending', attempts: 1 });
    expect(state.secure.lastError).toContain(`wallet_mnemonic_${ID2}`);
    expect(state.secure.lastError).not.toContain('legal');
  });

  it('kills mid-way and finishes on the next run without duplicates', async () => {
    mockNative = fake(flutterPresent, twoWallets());
    mockFailingSaves.add(`wallet_mnemonic_${ID2}`);
    await flutterMigrationService.migrateIfNeeded();
    expect(mockKeychain.get(`wallet_mnemonic_${ID1}`)).toBe(M1);
    expect(mockKeychain.has('stored_wallets_list')).toBe(false);
    expect((await readMigrationState()).secure.status).toBe('pending');

    mockFailingSaves.clear();
    (secureStorage.save as jest.Mock).mockClear();
    flutterMigrationService.resetForTests();
    mockNative = fake(flutterPresent, twoWallets());
    await flutterMigrationService.migrateIfNeeded();

    const savedKeys = (secureStorage.save as jest.Mock).mock.calls.map(([key]) => key as string);
    expect(savedKeys).not.toContain(`wallet_mnemonic_${ID1}`);
    expect(JSON.parse(mockKeychain.get('stored_wallets_list') ?? '[]')).toHaveLength(2);
    expect((await readMigrationState()).secure).toMatchObject({ status: 'done', attempts: 2 });
  });

  describe('with no database at launch', () => {
    beforeEach(() => {
      jest.spyOn(databaseService, 'isReady').mockReturnValue(false);
    });

    it.each<[string, FlutterStorageDetection, SecureNoticeKind | null]>([
      ['nothing from Flutter', nothing, null],
      ["Flutter's store", flutterPresent, 'retryable'],
      ['a legacy-cipher store', { ...flutterPresent, legacyCipherMarkers: true }, 'unreadable'],
    ])('finds %s without reading or writing, and offers %s', async (_, detection, kind) => {
      const native = fake(detection, twoWallets());
      mockNative = native;

      await flutterMigrationService.migrateIfNeeded();

      expect(flutterMigrationService.secureNoticeKind()).toBe(kind);
      expect(native.readSecureEntries).not.toHaveBeenCalled();
      expect(mockKeychain.size).toBe(0);
      expect((await readMigrationState()).secure).toEqual({ status: 'pending', attempts: 0 });
    });

    it('Try Again opens the database first, then moves the wallets', async () => {
      mockNative = fake(flutterPresent, twoWallets());
      await flutterMigrationService.migrateIfNeeded();
      const initialize = jest.spyOn(databaseService, 'initialize').mockImplementation(async () => {
        jest.spyOn(databaseService, 'isReady').mockReturnValue(true);
      });

      await flutterMigrationService.retrySecure();

      expect(initialize).toHaveBeenCalledTimes(1);
      expect(mockKeychain.get(`wallet_mnemonic_${ID1}`)).toBe(M1);
      expect((await readMigrationState()).secure).toMatchObject({ status: 'done', attempts: 3 });
      expect(flutterMigrationService.secureNoticeKind()).toBeNull();
    });
  });

  it('offers Try Again after a failed attempt that the next launch would also retry', async () => {
    mockNative = {
      detect: jest.fn(async () => {
        throw new Error('keystore busy');
      }),
    };
    await flutterMigrationService.migrateIfNeeded();
    expect(flutterMigrationService.secureNoticeKind()).toBe('retryable');
    flutterMigrationService.acknowledgeSecureFailureNotice();
    expect(flutterMigrationService.secureNoticeKind()).toBeNull();
  });

  it('gives up after three failed attempts and shows the failure notice once', async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      flutterMigrationService.resetForTests();
      mockNative = {
        detect: jest.fn(async () => {
          throw new Error('keystore busy');
        }),
      };
      await flutterMigrationService.migrateIfNeeded();
      const state = await readMigrationState();
      expect(state.secure.attempts).toBe(attempt);
      expect(state.secure.status).toBe(attempt < 3 ? 'pending' : 'failed');
    }
    expect(flutterMigrationService.secureNoticeKind()).toBe('retryable');
    flutterMigrationService.acknowledgeSecureFailureNotice();
    expect(flutterMigrationService.secureNoticeKind()).toBeNull();

    const native = fake(flutterPresent, twoWallets());
    mockNative = native;
    await flutterMigrationService.migrateIfNeeded();
    expect(native.detect).not.toHaveBeenCalled();
  });

  it('a mismatch on the first secret leaves no later secret saved', async () => {
    mockNative = fake(flutterPresent, twoWallets());
    mockCorruptReads.add(`wallet_mnemonic_${ID1}`);

    await flutterMigrationService.migrateIfNeeded();

    expect(mockKeychain.size).toBe(0);
    expect((await readMigrationState()).secure.status).toBe('pending');
  });

  it('keeps an existing key with a different value and says so', async () => {
    mockKeychain.set(
      `boltzNormalPrivateKey_${LN_ID}`,
      JSON.stringify({ publicKey: '03', secretKey: '02' }),
    );
    mockNative = fake(flutterPresent, twoWallets());

    await flutterMigrationService.migrateIfNeeded();

    expect(JSON.parse(mockKeychain.get(`boltzNormalPrivateKey_${LN_ID}`) ?? '{}').secretKey).toBe(
      '02',
    );
    const state = await readMigrationState();
    expect(state.secure.status).toBe('done');
    expect(state.secure.warnings).toContain(`secretKept:boltzNormalPrivateKey_${LN_ID}`);
  });

  describe('a passcode Flutter never had', () => {
    const ownWallet = { id: 'cafe0001', name: 'Mine', createdAt: '' };

    it('moves no Flutter wallet under it and fails the domain', async () => {
      mockKeychain.set('pin', '111111');
      mockKeychain.set('stored_wallets_list', JSON.stringify([ownWallet]));
      mockNative = fake(flutterPresent, twoWallets());

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.secure).toMatchObject({ status: 'failed', lastError: 'pinConflict' });
      expect(state.secure.warnings).toContain('pinConflict');
      expect(mockKeychain.has(`wallet_mnemonic_${ID1}`)).toBe(false);
      expect(mockKeychain.has(`boltzNormalPrivateKey_${LN_ID}`)).toBe(false);
      expect(mockKeychain.get('pin')).toBe('111111');
      expect(mockKeychain.get('stored_wallets_list')).toBe(JSON.stringify([ownWallet]));
    });

    it('blocks an interrupted run whose seeds landed but whose wallet list did not', async () => {
      mockKeychain.set(`wallet_mnemonic_${ID1}`, M1);
      mockKeychain.set(`wallet_mnemonic_${ID2}`, M2);
      mockKeychain.set('pin', '111111');
      const { [`boltzNormalPrivateKey_${LN_ID}`]: _boltz, ...flutter } = twoWallets();
      mockNative = fake(flutterPresent, flutter);

      await flutterMigrationService.migrateIfNeeded();

      expect((await readMigrationState()).secure.lastError).toBe('pinConflict');
      expect(mockKeychain.has('stored_wallets_list')).toBe(false);
    });

    it('blocks a run that would add only a secret, not a listed wallet', async () => {
      for (const [key, value] of Object.entries(twoWallets())) {
        if (!key.startsWith('pin')) mockKeychain.set(key, value);
      }
      mockKeychain.set('pin', '111111');
      mockNative = fake(flutterPresent, { ...twoWallets(), wallet_mnemonic_deadbeef: M1 });

      await flutterMigrationService.migrateIfNeeded();

      expect((await readMigrationState()).secure.lastError).toBe('pinConflict');
      expect(mockKeychain.has('wallet_mnemonic_deadbeef')).toBe(false);
    });

    it('fails a read error during the check as retryable, not as a conflict', async () => {
      for (const [key, value] of Object.entries(twoWallets())) {
        if (!key.startsWith('pin')) mockKeychain.set(key, value);
      }
      mockKeychain.set('pin', '111111');
      mockThrowingReads.add(`boltzNormalPrivateKey_${LN_ID}`);
      mockNative = fake(flutterPresent, twoWallets());

      await flutterMigrationService.migrateIfNeeded();

      const { secure } = await readMigrationState();
      expect(secure.status).toBe('pending');
      expect(secure.lastError).not.toBe('pinConflict');
    });

    describe('Try Again with a passcode left behind', () => {
      const failed = async (): Promise<void> => {
        const state = emptyMigrationState();
        state.secure = { status: 'failed', attempts: 3, lastError: 'attemptCapReached' };
        await writeMigrationState(state);
      };
      const dropOrphanPin = jest.fn(async () => {
        mockKeychain.delete('pin');
      });

      it("drops a passcode that guards no wallet and brings Flutter's", async () => {
        await failed();
        mockKeychain.set('stored_wallets_list', '[]');
        mockKeychain.set('pin', '111111');
        mockNative = fake(flutterPresent, twoWallets());

        await flutterMigrationService.retrySecure({ dropOrphanPin });

        expect(dropOrphanPin).toHaveBeenCalledTimes(1);
        expect((await readMigrationState()).secure.status).toBe('done');
        expect(mockKeychain.get('pin')).toBe('246813');
      });

      it.each([
        [
          'a listed wallet',
          () => mockKeychain.set('stored_wallets_list', JSON.stringify([ownWallet])),
        ],
        ['an unreadable list', () => mockKeychain.set('stored_wallets_list', '{oops')],
        ['a list read error', () => mockThrowingReads.add('stored_wallets_list')],
      ] as const)('keeps the passcode in front of %s', async (_case, arrange) => {
        await failed();
        mockKeychain.set('stored_wallets_list', '[]');
        mockKeychain.set('pin', '111111');
        arrange();
        mockNative = fake(flutterPresent, twoWallets());

        await flutterMigrationService.retrySecure({ dropOrphanPin });

        expect(dropOrphanPin).not.toHaveBeenCalled();
        expect(mockKeychain.get('pin')).toBe('111111');
        expect(mockKeychain.has(`wallet_mnemonic_${ID1}`)).toBe(false);
      });

      it('keeps the passcode when a malformed Flutter passcode could not replace it', async () => {
        await failed();
        mockKeychain.set('stored_wallets_list', '[]');
        mockKeychain.set('pin', '111111');
        mockNative = fake(flutterPresent, { ...twoWallets(), pin: '12ab' });

        await flutterMigrationService.retrySecure({ dropOrphanPin });

        expect(dropOrphanPin).not.toHaveBeenCalled();
        expect(mockKeychain.get('pin')).toBe('111111');
        expect((await readMigrationState()).secure.lastError).toBe('pinConflict');
        expect(mockKeychain.has(`wallet_mnemonic_${ID1}`)).toBe(false);
      });

      it('keeps the passcode when Flutter had no lock', async () => {
        await failed();
        mockKeychain.set('stored_wallets_list', '[]');
        mockKeychain.set('pin', '111111');
        const { pin: _flutterPin, ...noPin } = twoWallets();
        mockNative = fake(flutterPresent, noPin);

        await flutterMigrationService.retrySecure({ dropOrphanPin });

        expect(dropOrphanPin).not.toHaveBeenCalled();
        expect(mockKeychain.get('pin')).toBe('111111');
        expect((await readMigrationState()).secure.status).toBe('done');
      });
    });

    it('moves the wallets when the passcode is the one Flutter had, or Flutter had none', async () => {
      mockKeychain.set('pin', '246813');
      mockNative = fake(flutterPresent, twoWallets());
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).secure.status).toBe('done');

      await databaseService.recreateDatabase();
      mockKeychain.clear();
      flutterMigrationService.resetForTests();
      mockKeychain.set('pin', '111111');
      const { pin: _flutterPin, ...noPin } = twoWallets();
      mockNative = fake(flutterPresent, noPin);
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).secure.status).toBe('done');
      expect(mockKeychain.get(`wallet_mnemonic_${ID1}`)).toBe(M1);
    });

    it('finishes when every Flutter secret is already here', async () => {
      const flutter = twoWallets();
      for (const [key, value] of Object.entries(flutter)) {
        if (!key.startsWith('pin')) mockKeychain.set(key, value);
      }
      mockKeychain.set('pin', '111111');
      mockNative = fake(flutterPresent, flutter);

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.secure.status).toBe('done');
      expect(state.secure.warnings).toContain('pinKept');
      expect(mockKeychain.get('pin')).toBe('111111');
    });
  });

  it('aborts before writing when the existence check cannot read', async () => {
    mockNative = fake(flutterPresent, twoWallets());
    mockThrowingReads.add(`wallet_mnemonic_${ID2}`);

    await flutterMigrationService.migrateIfNeeded();

    expect(mockKeychain.has('stored_wallets_list')).toBe(false);
    expect(mockKeychain.has('pin')).toBe(false);
    expect((await readMigrationState()).secure.status).toBe('pending');
  });

  it('writes every secret before the index, current id then list', async () => {
    mockNative = fake(flutterPresent, twoWallets());

    await flutterMigrationService.migrateIfNeeded();

    const savedKeys = (secureStorage.save as jest.Mock).mock.calls.map(([key]) => key as string);
    const firstIndexWrite = savedKeys.indexOf('current_wallet_id');
    expect(firstIndexWrite).toBeGreaterThan(0);
    expect(savedKeys.slice(firstIndexWrite)).toEqual(['current_wallet_id', 'stored_wallets_list']);
  });

  it('never passes a mnemonic word or the PIN to the logger', async () => {
    const logs = captureLogs();
    mockNative = fake(flutterPresent, { ...twoWallets(), mnemonic: 'abandon abandon' });
    mockCorruptReads.add(`wallet_mnemonic_${ID1}`);

    await flutterMigrationService.migrateIfNeeded();

    const text = logs();
    for (const secret of ['legal', 'winner', 'sausage', '246813']) {
      expect(text).not.toContain(secret);
    }
  });

  it('formats a report from the state without values', async () => {
    mockNative = fake(flutterPresent, twoWallets());
    await flutterMigrationService.migrateIfNeeded();

    const report = formatMigrationReport(flutterMigrationService.getState());

    expect(report).toContain('secure: done (attempts 1)');
    expect(report).toContain(`wallets ${ID1} ${ID2}`);
    expect(report).not.toContain('legal');
    expect(formatMigrationReport(null)).toContain('no state');
  });

  it('resetAndRun clears the state and runs again', async () => {
    mockNative = fake(nothing, {});
    await flutterMigrationService.migrateIfNeeded();
    const native = fake(flutterPresent, twoWallets());
    mockNative = native;

    await flutterMigrationService.resetAndRun();

    expect(native.detect).toHaveBeenCalledTimes(1);
    expect((await readMigrationState()).secure.status).toBe('done');
  });

  describe('Try Again', () => {
    const capReached = async (): Promise<void> => {
      const state = emptyMigrationState();
      state.secure = { status: 'failed', attempts: 3, lastError: 'attemptCapReached' };
      await writeMigrationState(state);
    };

    it('runs once more past the cap and moves the wallets', async () => {
      await capReached();
      mockNative = fake(flutterPresent, twoWallets());
      const onProgress = jest.fn();

      await flutterMigrationService.retrySecure({ onProgress });

      expect(onProgress.mock.calls).toEqual([[true], [false]]);
      expect(mockKeychain.get(`wallet_mnemonic_${ID2}`)).toBe(M2);
      expect((await readMigrationState()).secure.status).toBe('done');
      expect(flutterMigrationService.secureNoticeKind()).toBeNull();
    });

    it('stops the next launch at the cap when the retry itself dies mid-run', async () => {
      await capReached();
      let leftOnDisk: FlutterMigrationState | null = null;
      mockNative = {
        detect: jest.fn(async () => {
          leftOnDisk = await readMigrationState();
          throw new Error('the process dies here');
        }),
      };
      await flutterMigrationService.retrySecure();

      // What a real crash inside detect() would leave behind.
      await writeMigrationState(leftOnDisk!);
      flutterMigrationService.resetForTests();
      const nextLaunch = fake(flutterPresent, twoWallets());
      mockNative = nextLaunch;
      await flutterMigrationService.migrateIfNeeded();

      expect(nextLaunch.detect).not.toHaveBeenCalled();
      expect((await readMigrationState()).secure).toMatchObject({
        status: 'failed',
        lastError: 'attemptCapReached',
      });
      expect(flutterMigrationService.secureNoticeKind()).toBe('retryable');
    });

    it('hides the notice while it runs and brings it back when the retry fails', async () => {
      await capReached();
      await flutterMigrationService.migrateIfNeeded();
      flutterMigrationService.acknowledgeSecureFailureNotice();
      const seen: Array<SecureNoticeKind | null> = [];
      const unsubscribe = flutterMigrationService.subscribe(() => {
        seen.push(flutterMigrationService.secureNoticeKind());
      });
      mockNative = {
        detect: jest.fn(async () => {
          throw new Error('keystore busy');
        }),
      };

      await flutterMigrationService.retrySecure();
      unsubscribe();

      expect((await readMigrationState()).secure.status).toBe('failed');
      expect(seen.length).toBeGreaterThan(1);
      expect(seen.slice(0, -1).every(kind => kind === null)).toBe(true);
      expect(seen[seen.length - 1]).toBe('retryable');
    });

    it('brings the notice back when the retry cannot even read its state', async () => {
      await capReached();
      await flutterMigrationService.migrateIfNeeded();
      jest.spyOn(migrationState, 'readMigrationState').mockRejectedValueOnce(new Error('db gone'));

      await expect(flutterMigrationService.retrySecure()).rejects.toThrow('db gone');

      expect(flutterMigrationService.secureNoticeKind()).toBe('retryable');
    });
  });

  it('inspectSecureKeys describes each key against aqua-neo, never values', async () => {
    mockNative = fake(flutterPresent, { ...twoWallets(), mnemonic: M1 });
    await flutterMigrationService.migrateIfNeeded();

    const { notOpened, details: rows } = await flutterMigrationService.inspectSecureKeys();
    expect(notOpened).toBeNull();
    const byKey = Object.fromEntries(rows.map(row => [row.flutterKey, row]));

    expect(byKey.stored_wallets_list).toMatchObject({
      kind: 'walletList',
      comparison: 'identical',
      facts: ['2 wallets', `1. Main ${ID1}`, `2. Savings ${ID2}`],
    });
    expect(byKey.current_wallet_id).toMatchObject({
      comparison: 'identical',
      facts: [`Flutter: ${ID2} Savings`, `aqua-neo: ${ID2} Savings`],
    });
    expect(byKey[`wallet_mnemonic_${ID1}`]).toMatchObject({
      comparison: 'identical',
      facts: ['12 words'],
    });
    expect(byKey.pin).toMatchObject({
      comparison: 'notApplicable',
      facts: ['6 digits', 'aqua-neo: passcode set'],
    });
    expect(byKey[`boltzNormalPrivateKey_${LN_ID}`]).toMatchObject({
      kind: 'boltzKeypair',
      comparison: 'identical',
    });
    expect(byKey.mnemonic).toMatchObject({
      kind: 'legacyMnemonic',
      aquaNeoKey: `wallet_mnemonic_${ID1}`,
      comparison: 'identical',
      facts: ['12 words', `derived id ${ID1}`],
    });
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain('abandon');
    expect(serialized).not.toContain('246813');
  });

  it.each([
    ['absent', nothing],
    ['staleKeychain', { ...flutterPresent, flutterRanOnThisInstall: false }],
    ['legacyCipher', { ...flutterPresent, legacyCipherMarkers: true }],
  ] as const)(
    'inspectSecureKeys leaves a store closed that the migration refuses: %s',
    async (reason, detection) => {
      const native = fake(detection, twoWallets());
      mockNative = native;

      await expect(flutterMigrationService.inspectSecureKeys()).resolves.toEqual({
        notOpened: reason,
        details: [],
      });
      expect(native.readSecureEntries).not.toHaveBeenCalled();
    },
  );

  it('verifyWalletFingerprints derives each listed wallet id and compares', async () => {
    mockKeychain.set(
      'stored_wallets_list',
      JSON.stringify([
        { id: ID1, name: 'A', createdAt: '' },
        { id: 'deadbeef', name: 'B', createdAt: '' },
      ]),
    );
    mockKeychain.set(`wallet_mnemonic_${ID1}`, M1);
    mockKeychain.set('wallet_mnemonic_deadbeef', M2);

    await expect(flutterMigrationService.verifyWalletFingerprints()).resolves.toEqual([
      { walletId: ID1, matches: true },
      { walletId: 'deadbeef', matches: false },
    ]);
  });

  describe('settings', () => {
    it('moves the settings right after the wallets, into every wallet from Flutter, and never again', async () => {
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());
      const onProgress = jest.fn();

      await flutterMigrationService.migrateIfNeeded({ onProgress });

      expect(onProgress.mock.calls).toEqual([[true], [false]]);
      const state = await readMigrationState();
      expect(state.preferences).toMatchObject({ status: 'done', attempts: 1 });
      expect(state.preferences.counts).toMatchObject({ wallets: 2, biometric: 1, kept: 0 });
      expect(await appSettingsService.getSettings()).toMatchObject({
        languageCode: 'es',
        autoLockDuration: 1800,
        directPegInEnabled: true,
      });
      for (const id of [ID1, ID2]) {
        expect(await walletSettingsService.getSettings(id)).toMatchObject({
          themeMode: 'dark',
          displayUnit: 'Sats',
          referenceCurrency: 'EUR',
          priceSource: 'KRAKEN',
          blockExplorer: 'mempool',
          region: 'MX',
          balanceVisibility: 'hidden',
        });
      }
      expect(mockRestoreBiometricFlag).toHaveBeenCalledTimes(1);

      flutterMigrationService.resetForTests();
      const second = fake(flutterPresent, twoWallets(), m07Prefs());
      mockNative = second;
      await flutterMigrationService.migrateIfNeeded();
      expect(second.detect).not.toHaveBeenCalled();
    });

    it('waits for the wallets: no settings attempt while they retry, then both finish', async () => {
      const first = fake(flutterPresent, twoWallets(), m07Prefs());
      mockNative = first;
      mockFailingSaves.add(`wallet_mnemonic_${ID2}`);
      await flutterMigrationService.migrateIfNeeded();

      let state = await readMigrationState();
      expect(state.secure.status).toBe('pending');
      expect(state.preferences).toMatchObject({ status: 'pending', attempts: 0 });
      expect(first.readPreferences).not.toHaveBeenCalled();

      mockFailingSaves.clear();
      flutterMigrationService.resetForTests();
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());
      await flutterMigrationService.migrateIfNeeded();

      state = await readMigrationState();
      expect(state.secure.status).toBe('done');
      expect(state.preferences).toMatchObject({ status: 'done', attempts: 1 });
    });

    it('never starts the settings while the wallets have failed, and Try Again moves both', async () => {
      const failed = emptyMigrationState();
      failed.secure = { status: 'failed', attempts: 3, lastError: 'attemptCapReached' };
      await writeMigrationState(failed);
      const native = fake(flutterPresent, twoWallets(), m07Prefs());
      mockNative = native;

      await flutterMigrationService.migrateIfNeeded();
      expect(native.detect).not.toHaveBeenCalled();
      expect((await readMigrationState()).preferences).toMatchObject({
        status: 'pending',
        attempts: 0,
      });

      await flutterMigrationService.retrySecure();
      const state = await readMigrationState();
      expect(state.secure.status).toBe('done');
      expect(state.preferences.status).toBe('done');
      expect((await appSettingsService.getSettings()).languageCode).toBe('es');
    });

    it('a relaunch after a kill that followed the PIN save counts the PIN as migrated and restores biometrics', async () => {
      mockKeychain.set('pin', '246813');
      mockKeychain.set(`wallet_mnemonic_${ID1}`, M1);
      const killed = emptyMigrationState();
      killed.secure = { status: 'pending', attempts: 1 };
      await writeMigrationState(killed);
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.secure).toMatchObject({ status: 'done', counts: { pin: 1 } });
      expect(state.secure.warnings).not.toContain('pinKept');
      expect(mockKeychain.get(SecureStorageKeys.pinFailedAttempts)).toBe('2');
      expect(state.preferences.status).toBe('done');
      expect(state.preferences.warnings).not.toContain('biometricWithoutPin');
      expect(flutterMigrationService.biometricNoticeDue()).toBe(false);
      expect(mockRestoreBiometricFlag).toHaveBeenCalledTimes(1);
    });

    it("asks once to set a passcode when Flutter's biometric lock had none, across relaunches", async () => {
      const { pin: _flutterPin, ...noPin } = twoWallets();
      mockNative = fake(flutterPresent, noPin, m07Prefs());
      await flutterMigrationService.migrateIfNeeded();
      expect(flutterMigrationService.biometricNoticeDue()).toBe(true);

      flutterMigrationService.resetForTests();
      await flutterMigrationService.migrateIfNeeded();
      expect(flutterMigrationService.biometricNoticeDue()).toBe(true);

      const answering = flutterMigrationService.acknowledgeBiometricNotice();
      expect(flutterMigrationService.biometricNoticeDue()).toBe(false);
      await answering;
      const state = await readMigrationState();
      expect(state.biometricNoticeAnsweredAt).toEqual(expect.any(Number));
      expect(state.preferences.warnings).toContain('biometricWithoutPin');

      flutterMigrationService.resetForTests();
      await flutterMigrationService.migrateIfNeeded();
      expect(flutterMigrationService.biometricNoticeDue()).toBe(false);
    });

    it('does not ask when no Flutter wallet came over', async () => {
      mockNative = fake({ ...flutterPresent, secureStore: false }, {}, m07Prefs());
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).preferences.warnings).toContain('biometricWithoutPin');
      expect(flutterMigrationService.biometricNoticeDue()).toBe(false);
    });

    it('an install whose wallets moved in an earlier build gets only the settings and keeps what the user changed', async () => {
      const earlier = emptyMigrationState();
      earlier.secure = { status: 'done', attempts: 1, counts: { pin: 0 }, walletIds: [ID1] };
      await writeMigrationState(earlier);
      await walletSettingsService.setValue(ID1, WalletSettingKeys.themeMode, 'light');
      const native = fake(flutterPresent, {}, m07Prefs());
      mockNative = native;

      await flutterMigrationService.migrateIfNeeded();

      expect(native.readSecureEntries).not.toHaveBeenCalled();
      expect(await walletSettingsService.getSettings(ID1)).toMatchObject({
        themeMode: 'light',
        displayUnit: 'Sats',
      });
      const state = await readMigrationState();
      expect(state.preferences.warnings).toEqual(
        expect.arrayContaining([`settingKept:wallet:${ID1}:themeMode`, 'biometricWithoutPin']),
      );
      expect(state.preferences.counts).toMatchObject({ kept: 1, biometric: 0 });
      expect(mockRestoreBiometricFlag).not.toHaveBeenCalled();
    });

    it('takes a currency and its price source together or keeps both', async () => {
      const earlier = emptyMigrationState();
      earlier.secure = { status: 'done', attempts: 1, walletIds: [ID1] };
      await writeMigrationState(earlier);
      await walletSettingsService.setValue(ID1, WalletSettingKeys.priceSource, 'COINGECKO');
      mockNative = fake(flutterPresent, {}, m07Prefs());

      await flutterMigrationService.migrateIfNeeded();

      expect(await walletSettingsService.getSettings(ID1)).toMatchObject({
        referenceCurrency: 'USD',
        priceSource: 'COINGECKO',
      });
      expect((await readMigrationState()).preferences.warnings).toEqual(
        expect.arrayContaining([
          `settingKept:wallet:${ID1}:referenceCurrency`,
          `settingKept:wallet:${ID1}:priceSource`,
        ]),
      );
    });

    it('counts a settings attempt before reading, stops at the cap, and never touches the wallets', async () => {
      const crashed = emptyMigrationState();
      crashed.secure = { status: 'done', attempts: 1, walletIds: [ID1] };
      crashed.preferences = { status: 'pending', attempts: 3 };
      await writeMigrationState(crashed);
      const native = fake(flutterPresent, twoWallets(), m07Prefs());
      mockNative = native;

      await flutterMigrationService.migrateIfNeeded();

      expect(native.readPreferences).not.toHaveBeenCalled();
      const state = await readMigrationState();
      expect(state.preferences).toMatchObject({ status: 'failed', lastError: 'attemptCapReached' });
      expect(state.secure).toMatchObject({ status: 'done', attempts: 1 });
      expect(flutterMigrationService.secureNoticeKind()).toBeNull();
    });

    it('a failed settings read counts its attempt first and is retried next launch', async () => {
      let seenByRead: FlutterMigrationState | null = null;
      mockNative = {
        ...fake(flutterPresent, twoWallets()),
        readPreferences: jest.fn(async () => {
          seenByRead = await readMigrationState();
          throw new Error('prefs unreadable');
        }),
      };

      await flutterMigrationService.migrateIfNeeded();

      expect(seenByRead).toMatchObject({
        preferences: { status: 'pending', attempts: 1 },
        secure: { status: 'done', attempts: 1 },
      });
      expect((await readMigrationState()).preferences).toMatchObject({
        status: 'pending',
        attempts: 1,
        lastError: 'prefs unreadable',
      });

      flutterMigrationService.resetForTests();
      const nextLaunch = fake(flutterPresent, twoWallets(), m07Prefs());
      mockNative = nextLaunch;
      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.preferences).toMatchObject({ status: 'done', attempts: 2 });
      expect(state.secure).toMatchObject({ status: 'done', attempts: 1 });
      expect(nextLaunch.readSecureEntries).not.toHaveBeenCalled();
    });

    it('a failed settings write stays pending and finishes next launch', async () => {
      mockRestoreBiometricFlag.mockRejectedValueOnce(new Error('keychain busy'));
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());

      await flutterMigrationService.migrateIfNeeded();

      let state = await readMigrationState();
      expect(state.secure.status).toBe('done');
      expect(state.preferences).toMatchObject({
        status: 'pending',
        attempts: 1,
        lastError: 'keychain busy',
      });

      flutterMigrationService.resetForTests();
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());
      await flutterMigrationService.migrateIfNeeded();

      state = await readMigrationState();
      expect(state.preferences).toMatchObject({ status: 'done', attempts: 2 });
      expect(state.preferences.warnings?.filter(code => code.startsWith('settingKept:'))).toEqual(
        [],
      );
      expect(mockRestoreBiometricFlag).toHaveBeenCalledTimes(2);
    });

    it('a wallet created in aqua-neo gets no settings from Flutter', async () => {
      mockKeychain.set(
        'stored_wallets_list',
        JSON.stringify([{ id: 'deadbeef', name: 'Mine', createdAt: '' }]),
      );
      mockKeychain.set('wallet_mnemonic_deadbeef', M3);
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());

      await flutterMigrationService.migrateIfNeeded();

      expect(await walletSettingsService.getStoredValues('deadbeef')).toEqual({});
      for (const id of [ID1, ID2]) {
        expect(await walletSettingsService.getStoredValues(id)).toMatchObject({
          themeMode: 'dark',
        });
      }
      expect((await readMigrationState()).preferences.counts).toMatchObject({ wallets: 2 });
    });

    it('inspectPreferences reads the live values and compares them with what aqua-neo holds', async () => {
      mockNative = fake(flutterPresent, twoWallets(), m07Prefs());
      await flutterMigrationService.migrateIfNeeded();

      const rows = await flutterMigrationService.inspectPreferences();
      const byKey = Object.fromEntries(rows.map(row => [row.flutterKey, row]));

      expect(byKey.theme).toMatchObject({ group: 'wallet', comparison: 'identical' });
      expect(byKey.auto_lock_after).toMatchObject({
        comparison: 'identical',
        facts: ['becomes 1800'],
      });
      expect(byKey.biometric).toMatchObject({ group: 'biometric', comparison: 'identical' });
      expect(byKey.isFirstRun).toMatchObject({ group: 'notMigrated' });
    });
  });

  describe('history', () => {
    it('imports the history after the wallets and settings, into the wallets it belongs to, and never again', async () => {
      mockNative = fake(withExport, withSwapSecrets(), m07Prefs(), historyExport());
      const onProgress = jest.fn();

      await flutterMigrationService.migrateIfNeeded({ onProgress });

      expect(onProgress.mock.calls).toEqual([[true], [false]]);
      const state = await readMigrationState();
      expect(state.database).toMatchObject({ status: 'done', attempts: 1 });
      expect(state.database.counts).toMatchObject({
        lightningSwaps: 1,
        pegs: 1,
        crossChainSwaps: 1,
        transactions: 2,
        txMerged: 1,
        ordersWritten: 3,
        ordersKept: 0,
        transactionsWritten: 2,
        transactionsFilled: 0,
        transactionsUnchanged: 0,
      });
      expect(await swapOrderStorage.getByOrderId(LN_ID)).toMatchObject({
        walletId: ID2,
        status: 'processing',
        htlcLocktime: 4122230,
        lnApiUrl: 'https://indra.test/v2',
        onchainTxHash: txHash(9),
      });
      expect((await swapOrderStorage.getByOrderId('shift-1'))?.depositAmount).toBe('3150000000');
      expect((await swapOrderStorage.getByOrderId('peg-1'))?.createdAt.getTime()).toBe(
        T0_US / 1000,
      );
      expect(await transactionMetadataStorage.getByTxHash(txHash(9), ID2)).toMatchObject({
        note: 'coffee',
        receiveAddress: 'lnbc-typed',
        fiatRateAtExecution: '83046.97',
        currencyAtExecution: 'EUR',
      });

      flutterMigrationService.resetForTests();
      const second = fake(withExport, withSwapSecrets(), m07Prefs(), historyExport());
      mockNative = second;
      await flutterMigrationService.migrateIfNeeded();
      expect(second.detect).not.toHaveBeenCalled();
    });

    it('waits for the wallets: no history attempt while they retry', async () => {
      const first = fake(withExport, withSwapSecrets(), {}, historyExport());
      mockNative = first;
      mockFailingSaves.add(`wallet_mnemonic_${ID2}`);

      await flutterMigrationService.migrateIfNeeded();

      expect((await readMigrationState()).database).toMatchObject({
        status: 'pending',
        attempts: 0,
      });
      expect(first.readDatabaseExport).not.toHaveBeenCalled();
    });

    it('an install whose wallets and settings moved in an earlier build gets only the history', async () => {
      const earlier = emptyMigrationState();
      earlier.secure = { status: 'done', attempts: 1, walletIds: [ID1, ID2] };
      earlier.preferences = { status: 'done', attempts: 1 };
      await writeMigrationState(earlier);
      mockKeychain.set(`boltzNormalPrivateKey_${LN_ID}`, '{}');
      mockKeychain.set(`boltzNormalPreImage_${LN_ID}`, '{}');
      const native = fake(withExport, {}, {}, historyExport());
      mockNative = native;

      await flutterMigrationService.migrateIfNeeded();

      expect(native.readSecureEntries).not.toHaveBeenCalled();
      expect(native.readPreferences).not.toHaveBeenCalled();
      expect(secureStorage.get).not.toHaveBeenCalledWith(SecureStorageKeys.storedWalletsList);
      expect((await readMigrationState()).database).toMatchObject({ status: 'done', attempts: 1 });
      expect(await swapOrderStorage.getByOrderId(LN_ID)).not.toBeNull();
    });

    it('skips a pending Lightning swap whose secrets are not in the keychain', async () => {
      // twoWallets() carries the swap's keypair but not its preimage.
      mockNative = fake(withExport, twoWallets(), {}, historyExport());

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.database.status).toBe('done');
      expect(state.database.warnings).toContain(`boltzNoSecrets:${LN_ID}`);
      expect(await swapOrderStorage.getByOrderId(LN_ID)).toBeNull();
      expect(await swapOrderStorage.getByOrderId('shift-1')).not.toBeNull();
    });

    it('skips a pending Lightning swap whose keypair does not parse, as one without its secrets', async () => {
      mockNative = fake(
        withExport,
        { ...withSwapSecrets(), [`boltzNormalPrivateKey_${LN_ID}`]: 'not json' },
        {},
        historyExport(),
      );
      jest.spyOn(logger, 'error').mockImplementation(() => undefined);

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.database.status).toBe('done');
      expect(state.database.warnings).toContain(`boltzNoSecrets:${LN_ID}`);
      expect(await swapOrderStorage.getByOrderId(LN_ID)).toBeNull();
    });

    it('a keychain read error while checking a swap secret fails the attempt instead of dropping the swap', async () => {
      const earlier = emptyMigrationState();
      earlier.secure = { status: 'done', attempts: 1, walletIds: [ID1, ID2] };
      earlier.preferences = { status: 'notNeeded', attempts: 0 };
      await writeMigrationState(earlier);
      mockKeychain.set(`boltzNormalPrivateKey_${LN_ID}`, '{}');
      mockKeychain.set(`boltzNormalPreImage_${LN_ID}`, '{}');
      mockThrowingReads.add(`boltzNormalPreImage_${LN_ID}`);
      mockNative = fake(withExport, {}, {}, historyExport());

      await flutterMigrationService.migrateIfNeeded();

      expect((await readMigrationState()).database).toMatchObject({
        status: 'pending',
        attempts: 1,
        lastError: `Failed to read key: boltzNormalPreImage_${LN_ID}`,
      });
      expect(await swapOrderStorage.getAllOrders()).toEqual([]);
    });

    it('on the last attempt the cap allows, names a swap whose secrets cannot be read and saves the rest', async () => {
      const earlier = emptyMigrationState();
      earlier.secure = { status: 'done', attempts: 1, walletIds: [ID1, ID2] };
      earlier.preferences = { status: 'notNeeded', attempts: 0 };
      earlier.database = { status: 'pending', attempts: 2 };
      await writeMigrationState(earlier);
      mockKeychain.set(`boltzNormalPrivateKey_${LN_ID}`, '{}');
      mockKeychain.set(`boltzNormalPreImage_${LN_ID}`, '{}');
      mockThrowingReads.add(`boltzNormalPreImage_${LN_ID}`);
      mockNative = fake(withExport, {}, {}, historyExport());

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.database).toMatchObject({
        status: 'done',
        attempts: 3,
        counts: { ordersWritten: 2, transactionsWritten: 2 },
        warnings: [`boltzNoSecrets:${LN_ID}`, `boltzSecretsUnreadable:${LN_ID}`],
      });
      expect(await swapOrderStorage.getByOrderId(LN_ID)).toBeNull();
      expect(await swapOrderStorage.getByOrderId('shift-1')).not.toBeNull();
      expect(await swapOrderStorage.getByOrderId('peg-1')).not.toBeNull();
      expect((await transactionMetadataStorage.getByTxHash(txHash(9), ID2))?.note).toBe('coffee');
    });

    it('an unreadable current wallet id fails the attempt, and on the last one sends a row without a wallet to the first migrated wallet', async () => {
      const earlier = emptyMigrationState();
      earlier.secure = { status: 'done', attempts: 1, walletIds: [ID1, ID2] };
      earlier.preferences = { status: 'notNeeded', attempts: 0 };
      earlier.database = { status: 'pending', attempts: 1 };
      await writeMigrationState(earlier);
      mockKeychain.set(SecureStorageKeys.currentWalletId, ID2);
      mockThrowingReads.add(SecureStorageKeys.currentWalletId);
      const orphan = txRow({
        txhash: txHash(20),
        walletId: null,
        note: 'from before multi-wallet',
      });
      const exportJson = flutterExport({ transactions: [orphan] });

      mockNative = fake(withExport, {}, {}, exportJson);
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).database).toMatchObject({
        status: 'pending',
        attempts: 2,
        lastError: `Failed to read key: ${SecureStorageKeys.currentWalletId}`,
      });

      flutterMigrationService.resetForTests();
      mockNative = fake(withExport, {}, {}, exportJson);
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).database).toMatchObject({ status: 'done', attempts: 3 });
      expect(await transactionMetadataStorage.getByTxHash(txHash(20), ID1)).toMatchObject({
        note: 'from before multi-wallet',
      });
      expect(await transactionMetadataStorage.getByTxHash(txHash(20), ID2)).toBeNull();
    });

    it('an install without an export: notNeeded with exportMissing, never read, no overlay', async () => {
      const native = fake({ ...flutterPresent, secureStore: false, preferences: false }, {});
      mockNative = native;
      const onProgress = jest.fn();

      await flutterMigrationService.migrateIfNeeded({ onProgress });

      expect((await readMigrationState()).database).toMatchObject({
        status: 'notNeeded',
        warnings: ['exportMissing'],
      });
      expect(native.readDatabaseExport).not.toHaveBeenCalled();
      expect(onProgress).not.toHaveBeenCalled();
    });

    it('a truncated export fails for good on its first attempt, and the next launch leaves it alone', async () => {
      mockNative = fake(withExport, twoWallets(), {}, historyExport().slice(0, 200));

      await flutterMigrationService.migrateIfNeeded();

      expect((await readMigrationState()).database).toMatchObject({
        status: 'failed',
        attempts: 1,
        lastError: 'databaseExportUnreadable:notJson',
      });
      flutterMigrationService.resetForTests();
      const next = fake(withExport, twoWallets(), {}, historyExport());
      mockNative = next;
      await flutterMigrationService.migrateIfNeeded();
      expect(next.detect).not.toHaveBeenCalled();
    });

    it('an export over the size cap fails for good', async () => {
      mockNative = {
        ...fake(withExport, twoWallets()),
        readDatabaseExport: jest.fn(async () => {
          throw Object.assign(new Error('Export is 70000000 bytes'), {
            code: 'E_FLUTTER_EXPORT_TOO_LARGE',
          });
        }),
      };

      await flutterMigrationService.migrateIfNeeded();

      expect((await readMigrationState()).database).toMatchObject({
        status: 'failed',
        attempts: 1,
      });
    });

    it('a failed read counts its attempt and is retried next launch', async () => {
      mockNative = {
        ...fake(withExport, twoWallets()),
        readDatabaseExport: jest.fn(async () => {
          throw new Error('io error');
        }),
      };
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).database).toMatchObject({
        status: 'pending',
        attempts: 1,
        lastError: 'io error',
      });

      flutterMigrationService.resetForTests();
      mockNative = fake(withExport, twoWallets(), {}, historyExport());
      await flutterMigrationService.migrateIfNeeded();
      expect((await readMigrationState()).database).toMatchObject({ status: 'done', attempts: 2 });
    });

    it('a rerun keeps what aqua-neo holds and duplicates nothing', async () => {
      mockNative = fake(withExport, withSwapSecrets(), {}, historyExport());
      await flutterMigrationService.migrateIfNeeded();
      await transactionMetadataStorage.setNote(txHash(1), ID1, 'changed in aqua-neo');

      mockNative = fake(withExport, withSwapSecrets(), {}, historyExport());
      await flutterMigrationService.resetAndRun();

      const state = await readMigrationState();
      expect(state.database.status).toBe('done');
      expect(state.database.counts).toMatchObject({
        ordersWritten: 0,
        ordersKept: 3,
        transactionsWritten: 0,
        transactionsFilled: 0,
        transactionsUnchanged: 2,
      });
      expect((await transactionMetadataStorage.getByTxHash(txHash(1), ID1))?.note).toBe(
        'changed in aqua-neo',
      );
      expect(await swapOrderStorage.getAllOrders()).toHaveLength(3);
    });

    it('inspectDatabaseExport lists every order, what became of it and whether aqua-neo holds it', async () => {
      mockNative = fake(withExport, twoWallets(), {}, historyExport());
      await flutterMigrationService.migrateIfNeeded();

      const details = await flutterMigrationService.inspectDatabaseExport();

      expect(details?.rowsInFile).toEqual({
        transactions: 3,
        swapOrders: 1,
        boltzSwaps: 1,
        pegOrders: 1,
      });
      expect(details?.orders.map(order => [order.id, order.presence])).toEqual([
        [LN_ID, 'notMigrated'],
        ['peg-1', 'present'],
        ['shift-1', 'present'],
      ]);
      expect(details?.orders[0].facts).toEqual([
        'not migrated: its keys are not in aqua-neo, so it could not be claimed or refunded',
      ]);
      expect(details?.transactions).toEqual({ planned: 2, inAquaNeo: 2 });
    });

    it.each([
      ['the current wallet when it came from Flutter', ID2, ID2, ID1],
      ["the first migrated wallet when the current one is aqua-neo's own", 'deadbeef', ID1, ID2],
    ])(
      'sends a row Flutter stored without a wallet to %s',
      async (_rule, current, landsIn, notIn) => {
        const earlier = emptyMigrationState();
        earlier.secure = { status: 'done', attempts: 1, walletIds: [ID1, ID2] };
        earlier.preferences = { status: 'done', attempts: 1 };
        await writeMigrationState(earlier);
        mockKeychain.set(SecureStorageKeys.currentWalletId, current);
        const orphan = txRow({
          txhash: txHash(20),
          walletId: null,
          note: 'from before multi-wallet',
        });
        mockNative = fake(withExport, {}, {}, flutterExport({ transactions: [orphan] }));

        await flutterMigrationService.migrateIfNeeded();

        expect(await transactionMetadataStorage.getByTxHash(txHash(20), landsIn)).toMatchObject({
          note: 'from before multi-wallet',
        });
        expect(await transactionMetadataStorage.getByTxHash(txHash(20), notIn)).toBeNull();
      },
    );

    it.each([null, undefined])(
      'detection finds an export but the read returns %s: notNeeded with exportMissing',
      async missing => {
        mockNative = {
          ...fake(withExport, twoWallets()),
          readDatabaseExport: jest.fn(async () => missing as null),
        };

        await flutterMigrationService.migrateIfNeeded();

        expect((await readMigrationState()).database).toMatchObject({
          status: 'notNeeded',
          warnings: ['exportMissing'],
        });
      },
    );

    it('never passes a note, address, invoice, blinding data or transaction hash to the logger or into the saved state', async () => {
      const logs = captureLogs();
      const secrets = {
        note: 'note-marker-7f3a',
        address: 'address-marker-7f3a',
        invoice: 'invoice-marker-7f3a',
        blinding: '7f3a7f3a,7f3a7f3b',
        txHash: txHash(0x7f3a),
      };
      const row = txRow({
        txhash: secrets.txHash,
        walletId: ID1,
        note: secrets.note,
        receiveAddress: secrets.address,
        blindingData: secrets.blinding,
      });
      mockNative = fake(
        withExport,
        withSwapSecrets(),
        {},
        flutterExport({
          transactions: [row],
          boltzSwaps: [boltzRow({ invoice: secrets.invoice })],
        }),
      );

      await flutterMigrationService.migrateIfNeeded();

      const state = await readMigrationState();
      expect(state.database).toMatchObject({
        status: 'done',
        counts: { transactions: 1, lightningSwaps: 1 },
      });
      const text = logs();
      expect(text).toContain('Database domain done');
      const saved = JSON.stringify(state);
      for (const secret of Object.values(secrets)) {
        expect(text).not.toContain(secret);
        expect(saved).not.toContain(secret);
      }
    });

    describe('when the wallet move failed for good', () => {
      const restoredWallet = JSON.stringify([{ id: ID2, name: 'Restored', createdAt: '' }]);

      beforeEach(async () => {
        const failed = emptyMigrationState();
        failed.secure = { status: 'failed', attempts: 3, lastError: 'attemptCapReached' };
        await writeMigrationState(failed);
      });

      it('waits, with no attempt, no read and no error, even once aqua-neo holds a wallet', async () => {
        mockKeychain.set(SecureStorageKeys.storedWalletsList, restoredWallet);
        const native = fake(withExport, withSwapSecrets(), {}, historyExport());
        mockNative = native;
        const errors = jest.spyOn(logger, 'error').mockImplementation(() => undefined);

        await flutterMigrationService.migrateIfNeeded();

        expect((await readMigrationState()).database).toMatchObject({
          status: 'pending',
          attempts: 0,
        });
        expect(native.detect).not.toHaveBeenCalled();
        expect(native.readDatabaseExport).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
      });

      it('moves the history with the wallets when Try Again succeeds, the pending swap and a row without a wallet included', async () => {
        const orphan = txRow({ txhash: txHash(20), walletId: null, note: 'before multi-wallet' });
        const history = JSON.parse(historyExport()) as {
          collections: Record<string, unknown[]>;
        };
        const native = fake(
          withExport,
          withSwapSecrets(),
          {},
          flutterExport({
            ...history.collections,
            transactions: [...history.collections.transactions, orphan],
          }),
        );
        mockNative = native;

        await flutterMigrationService.retrySecure();

        expect(await readMigrationState()).toMatchObject({
          secure: { status: 'done' },
          database: { status: 'done', attempts: 1 },
        });
        expect(native.readDatabaseExport).toHaveBeenCalledTimes(1);
        expect(await swapOrderStorage.getByOrderId(LN_ID)).not.toBeNull();
        expect(await swapOrderStorage.getByOrderId('shift-1')).toMatchObject({ walletId: ID2 });
        expect(await transactionMetadataStorage.getByTxHash(txHash(20), ID2)).toMatchObject({
          note: 'before multi-wallet',
        });
      });
    });
  });
});
