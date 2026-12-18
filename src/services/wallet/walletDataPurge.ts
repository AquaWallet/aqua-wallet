/**
 * Removes wallet data before the wallet is dropped from the wallets list:
 * every `wallet_id`-scoped SQLite row (core and plugin tables alike, in one sweep via
 * `deleteAllRowsForWallet`), the Lightning swap keys its orders put in the keychain, its
 * gift-card provider tokens, and its JAN3 session.
 *
 * Plugin secure cleanup must succeed before rows are removed. The remaining steps are
 * independent and best-effort — one failing store must not leave the rest
 * of the wallet's data on the device. The ordering, however, is load-bearing; see the
 * Boltz comments below.
 */

import { swapOrderStorage } from '../swap/SwapOrderStorage';
import { ServiceType } from '../swap/types';
import { lnSwapKeyStorage } from '../swap/lightning/LnSwapKeyStorage';
import { LnSwapKind } from '../swap/lightning/LnSwapTypes';
import { walletSettingsService } from '../settings/WalletSettingsService';
import { accountService } from '../account/AccountService';
import { giftCardService } from '../giftCards/GiftCardService';
import { deleteAllRowsForWallet } from '../database';
import { secureStorage } from '../storage/SecureStorageService';
import { logger } from '../../utils/logger';

const LOG_TAG = 'WalletDataPurge';

async function runStep(label: string, step: () => Promise<void>): Promise<boolean> {
  try {
    await step();
    return true;
  } catch (error) {
    logger.error(LOG_TAG, `Failed to purge ${label}`, error);
    return false;
  }
}

async function deleteBoltzKeys(boltzIds: readonly string[]): Promise<void> {
  // Both kinds unconditionally: guessing wrong strands a live secp256k1 key in the
  // keychain forever, while deleting a key that was never written is a no-op.
  await Promise.all(
    boltzIds.flatMap(id => [
      lnSwapKeyStorage.deleteKeys(id, LnSwapKind.SUBMARINE),
      lnSwapKeyStorage.deleteKeys(id, LnSwapKind.REVERSE),
    ]),
  );
  logger.log(LOG_TAG, `Deleted Boltz keys for ${boltzIds.length} swaps`);
}

export async function purgeWalletData(
  walletId: string,
  beforeDeleteRows?: () => Promise<void>,
): Promise<void> {
  logger.log(LOG_TAG, `Purging data for wallet: ${walletId}`);

  // Fail before removing the index: unreadable plugin credentials must remain recoverable on retry.
  await secureStorage.deletePluginWalletData(walletId);

  // Keychain entries are namespaced by boltzId alone, so these rows are the only handle
  // on them — the ids have to be read before the rows go.
  const boltzOrders = await swapOrderStorage.getByServiceType(ServiceType.BOLTZ, walletId);
  const boltzIds = boltzOrders.map(order => order.orderId);

  // Keep monitoring active if credential cleanup or the order lookup aborts deletion.
  await beforeDeleteRows?.();

  const rowsCleared = await runStep('wallet rows', () => deleteAllRowsForWallet(walletId));

  // Wallet ids are BIP32 fingerprints, so re-restoring the same seed reuses the id and
  // would be handed the deleted wallet's cached settings.
  walletSettingsService.clearCache(walletId);

  await runStep('gift-card sessions', () => giftCardService.clearProviderSessions(walletId));

  // Keys go last, and only once their rows are really gone. A surviving order whose keys
  // were deleted throws "Keypair not found" out of every claim/refund attempt, and
  // resumePollingForActiveOrders retries it under whatever wallet is active next. An
  // orphaned key, by contrast, just sits there.
  if (boltzIds.length > 0) {
    if (rowsCleared) {
      await runStep('Lightning swap keys', () => deleteBoltzKeys(boltzIds));
    } else {
      logger.warn(LOG_TAG, `Kept ${boltzIds.length} Boltz keys — their orders still exist`);
    }
  }

  await runStep('JAN3 session', () => accountService.signOut(walletId));

  logger.log(LOG_TAG, `✓ Purge finished for wallet: ${walletId}`);
}
