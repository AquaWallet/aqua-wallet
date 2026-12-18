import { secureStorage } from '../../storage/SecureStorageService';
import { logger } from '../../../utils/logger';
import type { SecureMigrationPlan } from '../types';

const LOG_TAG = 'SecureStorageWriter';

export class SecureVerificationError extends Error {
  constructor(public readonly key: string) {
    super(`Read-back mismatch for ${key}`);
    this.name = 'SecureVerificationError';
  }
}

export interface SecureWriteResult {
  written: string[];
  /** Keys aqua-neo already held with the same value. */
  skipped: string[];
  /** Keys aqua-neo already held with a different value; left as they were. */
  conflicts: string[];
}

/**
 * Each secret is saved and read back before the next one, and the wallet index goes last, current
 * id then list, so a crash or a mismatch never leaves the list (the entry the app treats as "has
 * wallets") pointing at a secret that was not verified or at a missing current id. A secret
 * aqua-neo already holds is never rewritten (the index carries the merged list by design), and a
 * keychain read error aborts the run rather than risking an overwrite.
 */
export async function writeSecurePlan(plan: SecureMigrationPlan): Promise<SecureWriteResult> {
  const written: string[] = [];
  const skipped: string[] = [];
  const conflicts: string[] = [];

  for (const [key, value] of Object.entries(plan.secrets)) {
    const existing = await secureStorage.get(key);
    if (existing !== null) {
      (existing === value ? skipped : conflicts).push(key);
      continue;
    }
    await secureStorage.save(key, value);
    const readBack = await secureStorage.get(key).catch(() => null);
    if (readBack !== value) {
      await secureStorage.delete(key).catch(() => undefined);
      throw new SecureVerificationError(key);
    }
    written.push(key);
  }

  for (const [key, value] of Object.entries(plan.index)) {
    await secureStorage.save(key, value);
    written.push(key);
  }

  logger.log(
    LOG_TAG,
    `Wrote [${written.join(',')}], kept same [${skipped.join(
      ',',
    )}], kept conflicting [${conflicts.join(',')}]`,
  );
  return { written, skipped, conflicts };
}
