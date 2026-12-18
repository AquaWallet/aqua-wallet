import type { SecureKeyDetail } from './inspection/secureKeyDetails';
import type { PreferenceDetail } from './inspection/preferenceDetails';
import type { DatabaseExportDetails } from './inspection/databaseDetails';
import type { DomainState, FlutterMigrationState, MigrationDomain } from './types';

const DOMAINS: readonly MigrationDomain[] = ['secure', 'preferences', 'database'];

function formatDomain(name: MigrationDomain, domain: DomainState): string {
  const lines = [`${name}: ${domain.status} (attempts ${domain.attempts})`];
  if (domain.at) lines.push(`  at ${new Date(domain.at).toISOString()}`);
  if (domain.counts) {
    lines.push(
      `  counts ${Object.entries(domain.counts)
        .map(([key, value]) => `${key}=${value}`)
        .join(' ')}`,
    );
  }
  if (domain.walletIds?.length) lines.push(`  wallets ${domain.walletIds.join(' ')}`);
  if (domain.warnings?.length) lines.push(...domain.warnings.map(w => `  warning ${w}`));
  if (domain.lastError) lines.push(`  lastError ${domain.lastError}`);
  return lines.join('\n');
}

/** Counts, key names, fingerprints and warning codes; lastError holds key names at most. */
export function formatMigrationReport(state: FlutterMigrationState | null): string {
  if (!state) return 'flutterMigration: no state (migration has not run)';
  const header = [
    `flutterMigration v${state.version}`,
    state.detectedAt ? `detected ${new Date(state.detectedAt).toISOString()}` : 'not detected',
    state.detection
      ? `detection ${Object.entries(state.detection)
          .map(([key, value]) => `${key}=${String(value)}`)
          .join(' ')}`
      : 'detection: none',
  ];
  return [...header, ...DOMAINS.map(d => formatDomain(d, state[d]))].join('\n');
}

/** One block per Flutter key: where it went, whether the copy is identical, and the non-secret facts. */
export function formatSecureKeyDetails(
  details: readonly SecureKeyDetail[],
  unavailable?: string,
): string {
  if (unavailable) return `secure keys: ${unavailable}`;
  if (details.length === 0) return 'secure keys: none';
  return [
    'secure keys:',
    ...details.flatMap(detail => [
      `  ${detail.flutterKey} -> ${detail.aquaNeoKey ?? '-'}: ${detail.comparison}`,
      ...detail.facts.map(fact => `    ${fact}`),
    ]),
  ].join('\n');
}

/** One block per Flutter preference: its value, where it went and whether aqua-neo's copy matches. */
export function formatPreferenceDetails(details: readonly PreferenceDetail[]): string {
  if (details.length === 0) return 'preferences: none';
  return [
    'preferences:',
    ...details.flatMap(detail => [
      `  ${detail.flutterKey} = ${detail.flutterValue} -> ${detail.targets.join(', ') || '-'}: ${
        detail.comparison
      }`,
      ...detail.facts.map(fact => `    ${fact}`),
    ]),
  ].join('\n');
}

/**
 * Rows per collection and one line per Flutter order: ids and outcomes, never a note, key or
 * address. Without details, `unreadable` says why an export that exists could not be read.
 */
export function formatDatabaseDetails(
  details: DatabaseExportDetails | null,
  unreadable?: string,
): string {
  if (!details) {
    return unreadable === undefined
      ? 'history: no Flutter database export'
      : `history: export unreadable (${unreadable})`;
  }
  const rows = Object.entries(details.rowsInFile)
    .map(([name, count]) => `${name}=${count}`)
    .join(' ');
  return [
    `history: exported ${new Date(details.exportedAt).toISOString()} rows ${rows}`,
    ...details.orders.map(
      order =>
        `  ${order.collection} ${order.id}${order.status ? ` ${order.status}` : ''}: ${
          order.presence === 'notMigrated' ? order.outcome : order.presence
        }`,
    ),
    `  transactions planned=${details.transactions.planned} inAquaNeo=${details.transactions.inAquaNeo}`,
  ].join('\n');
}
