/**
 * Swap-key index allocation.
 *
 * The native layer derives a swap key as BIP85(wallet mnemonic) -> m/44/0/0/0/{index}
 * (see rust-boltz `KeyPair::generate`), so uniqueness has to come from the index.
 * Two swaps sharing one index share one key, and the second swap's refund would
 * spend against the first swap's script.
 */

import { databaseService } from '../../database/DatabaseService';
import { TABLES } from '../../database/schema';
import { SWAP_KEY_NEXT_INDEX } from '../../settings/internalWalletProps';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'LnSwapKeyIndex';

/**
 * Seconds since 2020-01-01Z. Used as a floor so a wallet restored onto a clean
 * install starts above anything the previous install can have used: the counter
 * and the order rows are both local, and neither survives a restore from seed.
 */
const EPOCH_2020 = 1_577_836_800;

/** BIP32 child index ceiling. */
const MAX_INDEX = 0x7fffffff;

const secondsSinceEpoch2020 = (): number => Math.floor(Date.now() / 1000) - EPOCH_2020;

/**
 * Reserve an index no other swap of this wallet can draw.
 *
 * Read and write happen in one transaction, so two swaps created at once cannot
 * both see the same counter. Never call this from inside another `mutate`.
 */
export async function allocateLnSwapKeyIndex(walletId: string): Promise<number> {
  let allocated = 0;

  await databaseService.mutate([TABLES.walletSettings], async tx => {
    const [counterRow] = tx.execute(
      `SELECT prop_value FROM ${TABLES.walletSettings} WHERE wallet_id = ? AND prop_name = ? LIMIT 1`,
      [walletId, SWAP_KEY_NEXT_INDEX],
    );
    const [maxRow] = tx.execute(
      `SELECT COALESCE(MAX(boltz_key_index), -1) AS used FROM ${TABLES.swapOrders} WHERE wallet_id = ?`,
      [walletId],
    );

    const counter = Number(counterRow?.prop_value);
    const highestUsed = Number(maxRow?.used);

    // Every candidate is a floor, not a guess: the counter is the fast path, the
    // highest stored index recovers it if the settings row was wiped while the
    // orders survived, and the clock covers a restore where neither exists.
    allocated = Math.max(
      Number.isFinite(counter) ? counter : 0,
      Number.isFinite(highestUsed) ? highestUsed + 1 : 0,
      secondsSinceEpoch2020(),
    );

    // A non-finite or out-of-range index would cross the native bridge and be
    // silently coerced (Android) or trap (iOS), so it never leaves this function.
    if (!Number.isFinite(allocated) || allocated < 0 || allocated >= MAX_INDEX) {
      throw new Error(`Refusing to allocate swap key index ${allocated} for wallet ${walletId}`);
    }

    tx.execute(
      `INSERT INTO ${TABLES.walletSettings} (wallet_id, prop_name, prop_value) VALUES (?, ?, ?)
       ON CONFLICT(wallet_id, prop_name) DO UPDATE SET prop_value = excluded.prop_value`,
      [walletId, SWAP_KEY_NEXT_INDEX, String(allocated + 1)],
    );
  });

  logger.log(LOG_TAG, `Allocated swap key index ${allocated}`);
  return allocated;
}
