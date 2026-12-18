import { appSettingsService } from '../../settings/AppSettingsService';
import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { walletSettingsService } from '../../settings/WalletSettingsService';
import { pinAuthService } from '../../pin/PinAuthService';
import type { BiometricRestoreOutcome } from '../../pin/PinAuthService';
import { logger } from '../../../utils/logger';
import type { PlannedSettingWrite, SettingsMigrationPlan } from '../types';

const LOG_TAG = 'SettingsWriter';

type AppWrite = Extract<PlannedSettingWrite, { scope: 'app' }>;
type WalletWrite = Extract<PlannedSettingWrite, { scope: 'wallet' }>;
type FlagWrite = Extract<PlannedSettingWrite, { scope: 'flag' }>;

/** The rows aqua-neo already holds for everything a plan could write. */
export interface StoredSettings {
  app: Partial<Record<string, string>>;
  /** Keyed by wallet id. */
  wallets: Record<string, Partial<Record<string, string>>>;
  flags: Partial<Record<string, string>>;
}

export interface SettingsWriteResult {
  written: number;
  /** Rows aqua-neo already held with the planned value. */
  skipped: number;
  /** `app:<key>`, `wallet:<id>:<key>` or `flag:<key>` aqua-neo held with its own value; left as they were. */
  kept: string[];
  /** Null when the plan does not restore biometrics. */
  biometric: BiometricRestoreOutcome | null;
}

const isApp = (write: PlannedSettingWrite): write is AppWrite => write.scope === 'app';
const isWallet = (write: PlannedSettingWrite): write is WalletWrite => write.scope === 'wallet';
const isFlag = (write: PlannedSettingWrite): write is FlagWrite => write.scope === 'flag';

export async function readStoredSettings(plan: SettingsMigrationPlan): Promise<StoredSettings> {
  const wallets: StoredSettings['wallets'] = {};
  for (const walletId of plan.walletIds) {
    wallets[walletId] = await walletSettingsService.getStoredValues(walletId);
  }
  const flags: StoredSettings['flags'] = {};
  for (const write of plan.writes.filter(isFlag)) {
    const value = await featureFlagsService.getStoredFlag(write.key);
    if (value !== null) flags[write.key] = value;
  }
  return { app: await appSettingsService.getStoredValues(), wallets, flags };
}

/**
 * Returns the writes to make now. A row aqua-neo already holds is never replaced, and writes that
 * share a group are decided together, so a currency is never taken from Flutter while its price
 * source stays aqua-neo's.
 */
function reconcile<W extends PlannedSettingWrite>(
  writes: readonly W[],
  stored: Partial<Record<string, string>>,
  label: (key: string) => string,
  result: SettingsWriteResult,
): W[] {
  const units = new Map<string, W[]>();
  for (const write of writes) {
    const unit = write.group ? `group:${write.group}` : `key:${write.key}`;
    units.set(unit, [...(units.get(unit) ?? []), write]);
  }
  const toWrite: W[] = [];
  for (const unit of units.values()) {
    if (unit.every(write => stored[write.key] === undefined)) {
      toWrite.push(...unit);
    } else if (unit.every(write => stored[write.key] === write.value)) {
      result.skipped += unit.length;
    } else {
      result.kept.push(...unit.map(write => label(write.key)));
    }
  }
  return toWrite;
}

export async function writeSettingsPlan(plan: SettingsMigrationPlan): Promise<SettingsWriteResult> {
  const stored = await readStoredSettings(plan);
  const result: SettingsWriteResult = { written: 0, skipped: 0, kept: [], biometric: null };

  const appWrites = reconcile(plan.writes.filter(isApp), stored.app, key => `app:${key}`, result);
  await appSettingsService.setValues(appWrites);
  result.written += appWrites.length;

  const walletPlan = plan.writes.filter(isWallet);
  for (const walletId of plan.walletIds) {
    const walletWrites = reconcile(
      walletPlan,
      stored.wallets[walletId] ?? {},
      key => `wallet:${walletId}:${key}`,
      result,
    );
    await walletSettingsService.setValues(walletId, walletWrites);
    result.written += walletWrites.length;
  }

  for (const write of reconcile(
    plan.writes.filter(isFlag),
    stored.flags,
    key => `flag:${key}`,
    result,
  )) {
    await featureFlagsService.setStringFlag(write.key, write.value);
    result.written += 1;
  }

  // Last: a keychain failure here retries the domain, and the retry finds the settings written.
  if (plan.restoreBiometric) result.biometric = await pinAuthService.restoreBiometricFlag();

  logger.log(
    LOG_TAG,
    `Wrote ${result.written} setting(s), skipped ${result.skipped}, kept ${result.kept.length}`,
  );
  return result;
}
