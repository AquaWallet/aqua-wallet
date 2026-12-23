/** SavedGiftCardStorage (real SQL via node:sqlite mock). */

import { databaseService, TABLES } from '../../src/services/database';
import {
  savedGiftCardStorage,
  type SavedGiftCardKey,
} from '../../src/services/giftCards/SavedGiftCardStorage';

const makeInput = (over: Partial<SavedGiftCardKey> = {}): SavedGiftCardKey => ({
  walletId: 'wA',
  provider: 'usebitcoin',
  cardId: 'GiftCard_cea606f25016',
  ...over,
});

const countRows = async (walletId: string): Promise<number> =>
  (
    await databaseService.query(`SELECT id FROM ${TABLES.savedGiftCards} WHERE wallet_id = ?`, [
      walletId,
    ])
  ).length;

describe('SavedGiftCardStorage (real SQL via node:sqlite mock)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
  });

  it('scopes cards per wallet', async () => {
    await savedGiftCardStorage.save(makeInput({ walletId: 'wA' }));
    await savedGiftCardStorage.save(makeInput({ walletId: 'wB' }));

    expect(await savedGiftCardStorage.listForWallet('wA', 'usebitcoin')).toHaveLength(1);
    expect(await savedGiftCardStorage.listForWallet('wB', 'usebitcoin')).toHaveLength(1);
    // Same card id, different wallets — the unique key includes wallet_id.
    expect(await countRows('wA')).toBe(1);
  });
});
