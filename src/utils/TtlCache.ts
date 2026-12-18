export interface TtlCacheEntry<V> {
  value: V;
  ttlMs: number;
}

/**
 * Keyed cache for values that are expensive to fetch: one fetch in flight per
 * key, a lifetime chosen by the fetch, nothing cached when it throws, and a
 * `clear()` that also disowns fetches still running - their answer describes a
 * state that no longer applies.
 */
export class TtlCache<K, V> {
  private readonly entries = new Map<K, { value: V; expiresAt: number }>();
  private readonly pending = new Map<K, Promise<V>>();
  private generation = 0;

  async get(key: K, load: () => Promise<TtlCacheEntry<V>>): Promise<V> {
    const cached = this.entries.get(key);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }

    const inFlight = this.pending.get(key);
    if (inFlight) {
      return inFlight;
    }

    const generation = this.generation;
    const run = load()
      .then(({ value, ttlMs }) => {
        if (generation === this.generation) {
          this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
        }
        return value;
      })
      .finally(() => {
        if (this.pending.get(key) === run) {
          this.pending.delete(key);
        }
      });
    this.pending.set(key, run);
    return run;
  }

  clear(): void {
    this.generation++;
    this.entries.clear();
    this.pending.clear();
  }
}
