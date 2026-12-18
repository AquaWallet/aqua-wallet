/**
 * Only `tx`-type labels are handled — other BIP329 types (address, pubkey,
 * input, output, xpub) are out of scope and filtered out on import.
 *
 * A malformed line does not abort the whole import — it is skipped and
 * counted, so the caller can surface a partial-import warning instead of
 * losing an otherwise-valid file.
 */

export interface Bip329Label {
  type: string;
  ref: string;
  label?: string;
  origin?: string;
  spendable?: boolean;
}

export interface ParsedBip329Labels {
  /** tx-type labels with a non-empty label, ready to import */
  labels: Bip329Label[];
  /** Lines that failed to parse as JSON or didn't match the label shape */
  skippedCount: number;
}

function isBip329Label(value: unknown): value is Bip329Label {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.type === 'string' && typeof candidate.ref === 'string';
}

/**
 * Parse newline-delimited BIP329 JSON. Lines are not trimmed (a
 * whitespace-only line fails to parse and counts as skipped).
 */
export function parseBip329Labels(content: string): ParsedBip329Labels {
  if (!content) return { labels: [], skippedCount: 0 };

  const lines = content.split('\n').filter(line => line.length > 0);
  const labels: Bip329Label[] = [];
  let skippedCount = 0;

  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      skippedCount++;
      continue;
    }
    if (!isBip329Label(parsed)) {
      skippedCount++;
      continue;
    }
    if (parsed.type === 'tx' && typeof parsed.label === 'string' && parsed.label.length > 0) {
      labels.push(parsed);
    }
  }

  return { labels, skippedCount };
}

/**
 * Serialize tx notes to newline-delimited BIP329 JSON (no trailing newline).
 * Returns '' when there are no entries.
 */
export function exportBip329Labels(entries: Array<{ txHash: string; note: string }>): string {
  return entries
    .map(({ txHash, note }) => JSON.stringify({ type: 'tx', ref: txHash, label: note }))
    .join('\n');
}
