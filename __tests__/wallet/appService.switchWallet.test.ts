const mockBtcBalance = 50_000;

// The native bridge throws at import without the AquaGdk module; GDK itself is the fake below.
jest.mock('../../src/services/gdk/NativeGdk', () => {
  const results = new Map<string, unknown>();
  let sessionCount = 0;
  const pending = (result: unknown): string => {
    const handlerId = `handler-${results.size}`;
    results.set(handlerId, result);
    return handlerId;
  };
  return {
    __esModule: true,
    gdkEventEmitter: { addListener: () => ({ remove: () => {} }) },
    default: {
      initGdk: async () => {},
      getNetworks: async () => '{}',
      createSession: async () => `session-${++sessionCount}`,
      connect: jest.fn(async () => {}),
      loginUser: async () => pending({ wallet_hash_id: 'hash' }),
      authHandlerGetStatus: async (handlerId: string) =>
        JSON.stringify({ status: 'done', result: results.get(handlerId) }),
      destroyAuthHandler: async () => {},
      getSubaccounts: async () =>
        pending({ subaccounts: [{ pointer: 1, type: 'p2wpkh', name: '' }] }),
      getBalance: async () => pending({ btc: mockBtcBalance }),
      getTransactions: async () => pending({ transactions: [] }),
      destroySession: async () => {},
    },
  };
});

// appService imports the swap barrel, whose hooks import the navigator and with it every screen.
jest.mock('../../src/navigation', () => ({}));

import { appService, type AppUpdate } from '../../src/services/appService';
import NativeGdk from '../../src/services/gdk/NativeGdk';
import { secureStorage } from '../../src/services/storage/SecureStorageService';
import { SecureStorageKeys } from '../../src/services/storage/StorageKeys';
import type { StoredWallet } from '../../src/services/storage/types';
import { AssetId, WalletEvent } from '../../src/services/wallet/types';
import { walletService } from '../../src/services/wallet/WalletService';
import { withRealDatabase } from '../kit/helpers';
import { VALID_BIP39_MNEMONICS } from '../kit/vectors/mnemonics';

const [OLD_SEED, NEXT_SEED] = VALID_BIP39_MNEMONICS;
const createdAt = '2026-01-01T00:00:00.000Z';
const OLD: StoredWallet = { id: 'aaaa1111', name: 'Old', createdAt };
const NEXT: StoredWallet = { id: 'bbbb2222', name: 'Next', createdAt };

async function startOnOldWallet(): Promise<void> {
  await secureStorage.saveMultiple({
    [SecureStorageKeys.storedWalletsList]: JSON.stringify([OLD, NEXT]),
    [SecureStorageKeys.currentWalletId]: OLD.id,
    [SecureStorageKeys.walletMnemonic(OLD.id)]: OLD_SEED.value,
    [SecureStorageKeys.walletMnemonic(NEXT.id)]: NEXT_SEED.value,
  });
  await appService.initialize();
  await walletService.refresh();
}

withRealDatabase();

// A cold start arms polling intervals and the setup retry. Left real, they hold the worker open.
beforeEach(() => jest.useFakeTimers());

afterEach(() => {
  walletService.destroy();
  appService.reset();
  jest.useRealTimers();
});

describe('a wallet that GDK cannot connect', () => {
  it.each([
    {
      when: 'it is switched to',
      act: () => appService.switchWallet(NEXT.id),
      walletsLeft: [OLD, NEXT],
    },
    {
      when: 'the current wallet is deleted',
      act: () => appService.deleteWallet(OLD.id),
      walletsLeft: [NEXT],
    },
  ])(
    'still becomes the current wallet in storage, on screen and in the wallet service when $when',
    async ({ act, walletsLeft }) => {
      await startOnOldWallet();
      expect(walletService.getBalance(AssetId.BTC)?.spendable).toBe(mockBtcBalance);
      const shownBalances: (number | undefined)[] = [];
      walletService.on(WalletEvent.BALANCE_UPDATED, () =>
        shownBalances.push(walletService.getBalance(AssetId.BTC)?.spendable),
      );
      const screenUpdates: AppUpdate[] = [];
      appService.subscribe(update => screenUpdates.push(update));

      jest.mocked(NativeGdk).connect.mockRejectedValueOnce(new Error('no route'));
      await act();

      expect(await secureStorage.get(SecureStorageKeys.currentWalletId)).toBe(NEXT.id);
      expect(screenUpdates.at(-1)?.currentWallet).toEqual(NEXT);
      expect(screenUpdates.at(-1)?.wallets).toEqual(walletsLeft);
      expect(shownBalances[0]).toBe(0);
    },
  );
});
