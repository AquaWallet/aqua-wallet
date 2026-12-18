// Dart's toIso8601String() carries six fractional digits and no zone; Date.parse may reject
// the long fraction, so a three-digit variant is tried before giving up.
export function parseIsoDate(value: string): number | null {
  for (const candidate of [value, value.replace(/(\.\d{3})\d+/, '$1')]) {
    const ms = Date.parse(candidate);
    if (!Number.isNaN(ms)) return ms;
  }
  return null;
}
