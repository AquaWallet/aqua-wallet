import { TtlCache } from '../../src/utils/TtlCache';
import type { TtlCacheEntry } from '../../src/utils/TtlCache';

type Entry = TtlCacheEntry<string>;

type Deferred = {
  promise: Promise<Entry>;
  resolve: (v: Entry) => void;
};
const deferred = (): Deferred => {
  let resolve!: (v: Entry) => void;
  const promise = new Promise<Entry>(r => (resolve = r));
  return { promise, resolve };
};

const entry = (ttlMs = 60_000): Entry => ({ value: 'allowed', ttlMs });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('TtlCache', () => {
  it('serves a value from cache inside its TTL and loads again after it', async () => {
    const cache = new TtlCache<string, string>();
    const load = jest.fn(async () => entry(1000));

    await cache.get('k', load);
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1001);
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight load between concurrent callers', async () => {
    const cache = new TtlCache<string, string>();
    const gate = deferred();
    const load = jest.fn(() => gate.promise);

    const first = cache.get('k', load);
    const second = cache.get('k', load);
    gate.resolve(entry());

    expect(await Promise.all([first, second])).toEqual(['allowed', 'allowed']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not cache a value from a load that started before clear(), nor evict the one after it', async () => {
    const cache = new TtlCache<string, string>();
    const stale = deferred();
    const fresh = deferred();
    const load = jest.fn().mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise);

    const staleGet = cache.get('k', load);
    cache.clear();
    const freshGet = cache.get('k', load);

    stale.resolve({ value: 'blocked', ttlMs: 60_000 });
    expect(await staleGet).toBe('blocked');
    // The fresh load is still the pending one: a third caller joins it instead of loading again.
    void cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(2);

    fresh.resolve(entry());
    expect(await freshGet).toBe('allowed');
    expect(await cache.get('k', load)).toBe('allowed');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('caches nothing from a load that throws, and lets the next caller load again', async () => {
    const cache = new TtlCache<string, string>();
    const load = jest.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(entry());

    await expect(cache.get('k', load)).rejects.toThrow('boom');
    expect(await cache.get('k', load)).toBe('allowed');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps keys apart', async () => {
    const cache = new TtlCache<'a' | 'b', string>();
    expect(await cache.get('a', async () => entry())).toBe('allowed');
    expect(await cache.get('b', async () => ({ value: 'blocked', ttlMs: 1000 }))).toBe('blocked');
    expect(await cache.get('a', async () => ({ value: 'unknown', ttlMs: 1000 }))).toBe('allowed');
  });
});
