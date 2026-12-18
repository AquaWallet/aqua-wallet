jest.mock('../../src/services/storage', () => ({
  secureStorage: { get: jest.fn(), save: jest.fn(), delete: jest.fn() },
  SecureStorageKeys: jest.requireActual('../../src/services/storage').SecureStorageKeys,
}));

jest.mock('../../src/services/account/AccountService', () => ({
  accountService: { signOut: jest.fn() },
}));

jest.mock('../../src/plugins/PluginRegistry', () => ({
  pluginRegistry: {
    // databaseService.initialize() applies plugin DDL through the registry.
    getAllPluginCreateStatements: () => [],
  },
}));

import * as Keychain from 'react-native-keychain';
import { secureStorage as coreSecureStorage } from '../../src/services/storage/SecureStorageService';
import { databaseService, TABLES } from '../../src/services/database';
import { purgeWalletData } from '../../src/services/wallet/walletDataPurge';
import { swapOrderStorage, type SwapOrderInput } from '../../src/services/swap/SwapOrderStorage';
import {
  OrderType,
  ServiceFeeType,
  ServiceType,
  SwapOrderStatus,
  SwapType,
} from '../../src/services/swap/types';
import { transactionMetadataStorage } from '../../src/services/transactions/TransactionMetadataStorage';
import { TransactionMetadataType } from '../../src/services/transactions/types';
import { walletSettingsService } from '../../src/services/settings/WalletSettingsService';
import { WalletSettingKeys } from '../../src/services/settings/keys';
import { DEFAULT_WALLET_SETTINGS } from '../../src/services/settings/types';
import { DisplayUnit } from '../../src/services/utils/units/types';
import { AssetId } from '../../src/services/wallet/types';
import { secureStorage } from '../../src/services/storage';
import { accountService } from '../../src/services/account/AccountService';
import { tbcSession } from '../../src/services/giftCards/providers/tbc/TbcSession';
import {
  savedGiftCardStorage,
} from '../../src/services/giftCards/SavedGiftCardStorage';

const makeSwapOrder = (over: Partial<SwapOrderInput> = {}): SwapOrderInput => ({
  orderId: 'ord-1',
  walletId: 'wA',
  fromAsset: 'lbtc',
  toAsset: 'btc',
  depositAddress: 'dep',
  settleAddress: 'set',
  depositAmount: '1000',
  serviceFeeType: ServiceFeeType.FLAT,
  serviceFeeValue: '10',
  status: SwapOrderStatus.WAITING,
  serviceType: ServiceType.SIDESWAP,
  swapType: SwapType.ATOMIC_SWAP,
  orderType: OrderType.FIXED,
  ...over,
});

/** One Boltz order (owns keychain keys) plus one non-Boltz order, a note and a setting. */
const seedWallet = async (walletId: string, boltzOrderId: string): Promise<void> => {
  await swapOrderStorage.save(
    makeSwapOrder({ orderId: boltzOrderId, walletId, serviceType: ServiceType.BOLTZ }),
  );
  await swapOrderStorage.save(makeSwapOrder({ orderId: `${walletId}-sideswap`, walletId }));
  await transactionMetadataStorage.save({
    txHash: `${walletId}-tx`,
    walletId,
    assetId: AssetId.LBTC,
    network: 'liquid',
    txType: TransactionMetadataType.SEND,
    note: 'private note',
  });
  await walletSettingsService.setValue(walletId, WalletSettingKeys.displayUnit, DisplayUnit.Sats);
  await savedGiftCardStorage.save({
    walletId,
    provider: 'tbc',
    cardId: `${walletId}-card`,
  });
};

const countRows = async (table: string, walletId: string): Promise<number> =>
  (await databaseService.query(`SELECT id FROM ${table} WHERE wallet_id = ?`, [walletId])).length;

const deletedKeys = (): string[] =>
  jest.mocked(secureStorage.delete).mock.calls.map(([key]) => key);

describe('purgeWalletData (real SQL via node:sqlite mock)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
    walletSettingsService.clearCache();
    jest.mocked(secureStorage.delete).mockReset();
    jest.mocked(accountService.signOut).mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('purges plugin credentials centrally before removing their wallet index', async () => {
    await seedWallet('wA', 'boltz-a');
    const plugin = coreSecureStorage.forPlugin('sms4sats');
    await plugin.save('wA', 'orphan', 'token-a');
    await plugin.save('wB', 'order', 'token-b');
    const stopTracking = jest.fn(async () => {
      expect(await plugin.get('wA', 'orphan')).toBeNull();
      expect(await countRows(TABLES.swapOrders, 'wA')).toBe(2);
    });
    await purgeWalletData('wA', stopTracking);
    expect(stopTracking).toHaveBeenCalledTimes(1);
    expect(await plugin.get('wA', 'orphan')).toBeNull();
    expect(await plugin.get('wB', 'order')).toBe('token-b');
    expect(await countRows(TABLES.swapOrders, 'wA')).toBe(0);
  });

  it('retains the wallet index when plugin cleanup fails and completes on retry', async () => {
    await seedWallet('wA', 'boltz-a');
    const plugin = coreSecureStorage.forPlugin('sms4sats');
    await plugin.save('wA', 'order', 'token-a');
    jest.mocked(Keychain.resetGenericPassword).mockRejectedValueOnce(new Error('device locked'));
    const stopTracking = jest.fn(async () => {});
    await expect(purgeWalletData('wA', stopTracking)).rejects.toThrow(
      'Plugin secure storage cleanup failed',
    );
    expect(stopTracking).not.toHaveBeenCalled();
    expect(await countRows(TABLES.swapOrders, 'wA')).toBe(2);
    expect(await plugin.get('wA', 'order')).toBe('token-a');
    await purgeWalletData('wA');
    expect(await countRows(TABLES.swapOrders, 'wA')).toBe(0);
    expect(await plugin.get('wA', 'order')).toBeNull();
  });

  it('removes every wallet-scoped row for the deleted wallet and leaves the other wallet intact', async () => {
    await seedWallet('wA', 'boltz-a');
    await seedWallet('wB', 'boltz-b');

    await purgeWalletData('wA');

    expect(await countRows(TABLES.swapOrders, 'wA')).toBe(0);
    expect(await countRows(TABLES.transactionMetadata, 'wA')).toBe(0);
    expect(await countRows(TABLES.walletSettings, 'wA')).toBe(0);
    expect(await countRows(TABLES.savedGiftCards, 'wA')).toBe(0);

    expect(await countRows(TABLES.swapOrders, 'wB')).toBe(2);
    expect(await countRows(TABLES.transactionMetadata, 'wB')).toBe(1);
    expect(await countRows(TABLES.walletSettings, 'wB')).toBe(1);
    expect(await countRows(TABLES.savedGiftCards, 'wB')).toBe(1);

    expect(accountService.signOut).toHaveBeenCalledWith('wA');
  });

  it('leaves no cached settings behind, so re-restoring the same seed starts from defaults', async () => {
    await seedWallet('wA', 'boltz-a');
    // walletId is the BIP32 fingerprint, so the same seed comes back as the same id and
    // would otherwise be handed the deleted wallet's cached settings.
    expect((await walletSettingsService.getSettings('wA')).displayUnit).toBe(DisplayUnit.Sats);

    await purgeWalletData('wA');

    expect((await walletSettingsService.getSettings('wA')).displayUnit).toBe(
      DEFAULT_WALLET_SETTINGS.displayUnit,
    );
  });

  it('deletes both key shapes for the wallet own Lightning swaps and no other keys', async () => {
    await seedWallet('wA', 'boltz-a');
    await seedWallet('wB', 'boltz-b');

    await purgeWalletData('wA');

    // Both kinds, because the stored row cannot say which one was written.
    expect(deletedKeys().sort()).toEqual([
      'boltzNormalPreImage_boltz-a',
      'boltzNormalPrivateKey_boltz-a',
      'boltzReversePreImage_boltz-a',
      'boltzReversePrivateKey_boltz-a',
      'giftcard_tbc_tokens_wA',
    ]);
  });

  it("clears the wallet's TBC gift-card tokens, for that walletId only", async () => {
    await seedWallet('wA', 'boltz-a');
    await seedWallet('wB', 'boltz-b');

    await purgeWalletData('wA');

    expect(deletedKeys().filter(key => key.startsWith('giftcard_tbc_tokens_'))).toEqual([
      'giftcard_tbc_tokens_wA',
    ]);
  });

  it('purges everything else when gift-card token cleanup fails', async () => {
    await seedWallet('wA', 'boltz-a');
    jest.spyOn(tbcSession, 'clearTokens').mockRejectedValue(new Error('keychain unavailable'));

    await expect(purgeWalletData('wA')).resolves.toBeUndefined();

    expect(await countRows(TABLES.swapOrders, 'wA')).toBe(0);
    expect(await countRows(TABLES.transactionMetadata, 'wA')).toBe(0);
    expect(await countRows(TABLES.walletSettings, 'wA')).toBe(0);
    expect(accountService.signOut).toHaveBeenCalledWith('wA');
  });

  it('deletes the keys only once their orders are gone', async () => {
    await seedWallet('wA', 'boltz-a');

    let ordersLeftAtFirstKeyDelete = -1;
    jest.mocked(secureStorage.delete).mockImplementation(async () => {
      if (ordersLeftAtFirstKeyDelete === -1) {
        ordersLeftAtFirstKeyDelete = await countRows(TABLES.swapOrders, 'wA');
      }
    });

    await purgeWalletData('wA');

    // A surviving order whose keys are gone is unclaimable and retried forever.
    expect(ordersLeftAtFirstKeyDelete).toBe(0);
  });

  it('leaves every table untouched when the delete fails, and keeps the Boltz keys', async () => {
    await seedWallet('wA', 'boltz-a');
    // Failing the real write pins that all tables go in one transaction.
    jest.spyOn(databaseService, 'mutate').mockRejectedValueOnce(new Error('database unavailable'));

    await purgeWalletData('wA');

    expect(deletedKeys().filter(key => key.startsWith('boltz'))).toEqual([]);
    expect(await countRows(TABLES.swapOrders, 'wA')).toBe(2);
    expect(await countRows(TABLES.transactionMetadata, 'wA')).toBe(1);
    expect(await countRows(TABLES.walletSettings, 'wA')).toBe(1);
    expect(accountService.signOut).toHaveBeenCalledWith('wA');
  });

  it('purges a table it was never told about, as long as it has a wallet_id column', async () => {
    await databaseService.mutate(['late_arrival'], async tx => {
      tx.execute(`CREATE TABLE late_arrival (id INTEGER PRIMARY KEY, wallet_id TEXT NOT NULL)`);
      tx.execute(`INSERT INTO late_arrival (wallet_id) VALUES ('wA'), ('wA'), ('wB')`);
    });

    try {
      await purgeWalletData('wA');

      expect(await countRows('late_arrival', 'wA')).toBe(0);
      expect(await countRows('late_arrival', 'wB')).toBe(1);
    } finally {
      // recreateDatabase() drops only core tables.
      await databaseService.mutate(['late_arrival'], async tx => {
        tx.execute('DROP TABLE late_arrival');
      });
    }
  });

  it('leaves global rows alone — app_settings has no wallet_id to scope by', async () => {
    await databaseService.mutate([TABLES.appSettings], async tx => {
      tx.execute(
        `INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES ('language', 'en')`,
      );
    });

    await purgeWalletData('wA');

    const rows = await databaseService.query(`SELECT prop_value FROM ${TABLES.appSettings}`);
    expect(rows).toHaveLength(1);
  });
});
