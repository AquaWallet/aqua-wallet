import { TABLES } from '../database';
import { deleteEavRow, readEavRow, upsertEavRow } from '../settings/eav';
import { FLUTTER_MIGRATION_STATE_KEY } from '../settings/keys';
import { logger } from '../../utils/logger';
import type { DomainState, DomainStatus, FlutterMigrationState } from './types';

const LOG_TAG = 'MigrationState';

const DOMAIN_STATUSES: readonly DomainStatus[] = [
  'pending',
  'done',
  'notNeeded',
  'failed',
  'unsupported',
];

// `unsupported` is deliberately absent: a build without the native module is re-checked every launch.
const RESOLVED_STATUSES: readonly DomainStatus[] = ['done', 'notNeeded', 'failed'];

export function pendingDomain(): DomainState {
  return { status: 'pending', attempts: 0 };
}

export function emptyMigrationState(): FlutterMigrationState {
  return {
    version: 1,
    secure: pendingDomain(),
    preferences: pendingDomain(),
    database: pendingDomain(),
  };
}

export function isDomainResolved(domain: DomainState): boolean {
  return RESOLVED_STATUSES.includes(domain.status);
}

function isDomainState(value: unknown): value is DomainState {
  if (typeof value !== 'object' || value === null) return false;
  const domain = value as Record<string, unknown>;
  return (
    typeof domain.status === 'string' &&
    DOMAIN_STATUSES.includes(domain.status as DomainStatus) &&
    typeof domain.attempts === 'number'
  );
}

function isMigrationState(value: unknown): value is FlutterMigrationState {
  if (typeof value !== 'object' || value === null) return false;
  const state = value as Record<string, unknown>;
  return (
    state.version === 1 &&
    isDomainState(state.secure) &&
    isDomainState(state.preferences) &&
    isDomainState(state.database)
  );
}

export async function readMigrationState(): Promise<FlutterMigrationState> {
  const raw = await readEavRow(TABLES.appSettings, null, FLUTTER_MIGRATION_STATE_KEY);
  if (raw === null) return emptyMigrationState();

  try {
    const parsed: unknown = JSON.parse(raw);
    if (isMigrationState(parsed)) return parsed;
  } catch {
    // fall through: an unreadable row is treated like no row
  }
  logger.warn(LOG_TAG, 'Stored migration state is unreadable; starting from an empty state');
  return emptyMigrationState();
}

export async function writeMigrationState(state: FlutterMigrationState): Promise<void> {
  await upsertEavRow(TABLES.appSettings, null, FLUTTER_MIGRATION_STATE_KEY, JSON.stringify(state));
}

export async function resetMigrationState(): Promise<void> {
  await deleteEavRow(TABLES.appSettings, null, FLUTTER_MIGRATION_STATE_KEY);
}
