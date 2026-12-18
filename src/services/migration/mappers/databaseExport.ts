import { parseIsoDate } from './dartDate';
import { isRecord } from './jsonValues';
import type { FlutterCollection, FlutterDatabaseExport } from '../types';

export const FLUTTER_COLLECTIONS: readonly FlutterCollection[] = [
  'transactions',
  'swapOrders',
  'boltzSwaps',
  'pegOrders',
];

/** A file no retry can fix: once Flutter no longer runs, reading it again yields the same bytes. */
export class DatabaseExportUnreadableError extends Error {
  constructor(readonly reason: string) {
    super(`databaseExportUnreadable:${reason}`);
    this.name = 'DatabaseExportUnreadableError';
  }
}

/** Checks the file's frame only; each row is judged by the mapper, which skips what it cannot use. */
export function parseDatabaseExport(json: string): FlutterDatabaseExport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new DatabaseExportUnreadableError('notJson');
  }
  if (!isRecord(parsed)) throw new DatabaseExportUnreadableError('notAnObject');
  if (parsed.version !== 1) throw new DatabaseExportUnreadableError('version');
  const exportedAt = typeof parsed.exportedAt === 'string' ? parseIsoDate(parsed.exportedAt) : null;
  if (exportedAt === null) throw new DatabaseExportUnreadableError('exportedAt');
  const { collections } = parsed;
  if (!isRecord(collections)) throw new DatabaseExportUnreadableError('collections');

  const rows = {} as Record<FlutterCollection, unknown[]>;
  for (const name of FLUTTER_COLLECTIONS) {
    const value = collections[name];
    if (value !== undefined && !Array.isArray(value)) {
      throw new DatabaseExportUnreadableError(`collection:${name}`);
    }
    rows[name] = Array.isArray(value) ? value : [];
  }
  return { version: 1, exportedAt, collections: rows };
}
