/**
 * Swap-key index allocation Tests
 *
 * The native layer derives a swap key from (wallet mnemonic, index), so two
 * swaps drawing one index share one key. These run against the real SQL used in
 * production, not a mock of it.
 */

import { databaseService } from '../../src/services/database';
import { TABLES } from '../../src/services/database/schema';
import { allocateLnSwapKeyIndex } from '../../src/services/swap/lightning/lnSwapKeyIndex';
import { SWAP_KEY_NEXT_INDEX } from '../../src/services/settings/internalWalletProps';
import { swapOrderStorage, type SwapOrderInput } from '../../src/services/swap/SwapOrderStorage';
import {
  SwapOrderStatus,
  ServiceType,
  ServiceFeeType,
  OrderType,
  SwapType,
} from '../../src/services/swap/types';

const EPOCH_2020 = 1_577_836_800;
const nowIndex = () => Math.floor(Date.now() / 1000) - EPOCH_2020;

const order = (over: Partial<SwapOrderInput> = {}): SwapOrderInput => ({
  orderId: 'ord-1',
  walletId: 'wA',
  fromAsset: 'lbtc',
  toAsset: 'lightning',
  depositAddress: 'dep',
  settleAddress: 'set',
  depositAmount: '1000',
  serviceFeeType: ServiceFeeType.PERCENTAGE,
  serviceFeeValue: '0.1',
  status: SwapOrderStatus.WAITING,
  serviceType: ServiceType.BOLTZ,
  swapType: SwapType.LIGHTNING_SWAP,
  orderType: OrderType.FIXED,
  ...over,
});

const setCounter = (walletId: string, value: string) =>
  databaseService.mutate([TABLES.walletSettings], async tx => {
    tx.execute(
      `INSERT INTO ${TABLES.walletSettings} (wallet_id, prop_name, prop_value) VALUES (?, ?, ?)
       ON CONFLICT(wallet_id, prop_name) DO UPDATE SET prop_value = excluded.prop_value`,
      [walletId, SWAP_KEY_NEXT_INDEX, value],
    );
  });

describe('allocateLnSwapKeyIndex', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
  });

  it('never hands the same index to two swaps', async () => {
    const first = await allocateLnSwapKeyIndex('wA');
    const second = await allocateLnSwapKeyIndex('wA');
    const third = await allocateLnSwapKeyIndex('wA');

    expect(second).toBe(first + 1);
    expect(third).toBe(first + 2);
  });

  it('keeps wallets on their own counters', async () => {
    const first = await allocateLnSwapKeyIndex('wA');
    await allocateLnSwapKeyIndex('wA');

    const other = await allocateLnSwapKeyIndex('wB');
    const back = await allocateLnSwapKeyIndex('wA');

    expect(back).toBe(first + 2);
    const [row] = await databaseService.query(
      `SELECT prop_value FROM ${TABLES.walletSettings} WHERE wallet_id = ? AND prop_name = ?`,
      ['wB', SWAP_KEY_NEXT_INDEX],
    );
    expect(Number(row.prop_value)).toBe(other + 1);
  });

  it('starts above the clock floor on a fresh wallet, so a restore cannot reuse indices', async () => {
    const allocated = await allocateLnSwapKeyIndex('wFresh');
    expect(allocated).toBeGreaterThanOrEqual(nowIndex() - 5);
  });

  it('never goes back below an index an order already used', async () => {
    const high = nowIndex() + 10_000;
    await swapOrderStorage.save(order({ orderId: 'ord-high', lnSwapKeyIndex: high }));

    const allocated = await allocateLnSwapKeyIndex('wA');

    expect(allocated).toBe(high + 1);
  });

  it('recovers from a wiped counter using the orders that survived', async () => {
    const used = nowIndex() + 500;
    await swapOrderStorage.save(order({ orderId: 'ord-used', lnSwapKeyIndex: used }));
    // The settings scope is deleted on some purge paths while orders remain.
    await databaseService.mutate([TABLES.walletSettings], async tx => {
      tx.execute(`DELETE FROM ${TABLES.walletSettings} WHERE wallet_id = ?`, ['wA']);
    });

    expect(await allocateLnSwapKeyIndex('wA')).toBe(used + 1);
  });

  it('ignores a corrupt counter rather than deriving from NaN', async () => {
    await setCounter('wA', 'not-a-number');

    const allocated = await allocateLnSwapKeyIndex('wA');

    expect(Number.isFinite(allocated)).toBe(true);
    expect(allocated).toBeGreaterThanOrEqual(nowIndex() - 5);
  });

  it('refuses an index past the derivation ceiling instead of passing it to the native layer', async () => {
    await setCounter('wA', String(0x7fffffff));

    await expect(allocateLnSwapKeyIndex('wA')).rejects.toThrow('Refusing to allocate');
  });

  it('leaves the counter untouched when it refuses', async () => {
    await setCounter('wA', String(0x7fffffff));
    await expect(allocateLnSwapKeyIndex('wA')).rejects.toThrow();

    const [row] = await databaseService.query(
      `SELECT prop_value FROM ${TABLES.walletSettings} WHERE wallet_id = ? AND prop_name = ?`,
      ['wA', SWAP_KEY_NEXT_INDEX],
    );
    expect(String(row.prop_value)).toBe(String(0x7fffffff));
  });
});
