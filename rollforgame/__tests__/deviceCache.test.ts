import AsyncStorage from '@react-native-async-storage/async-storage';
import { createDeviceCache, cachedFetch, formatAge } from '@/services/deviceCache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

let clock = 0;
const now = () => clock;

beforeEach(async () => {
  clock = 1000;
  await AsyncStorage.clear();
});

describe('createDeviceCache', () => {
  it('stores values and reports freshness', async () => {
    const cache = createDeviceCache<{ a: number }>('t', { ttlMs: 100, maxEntries: 10, now });
    expect(await cache.get('x')).toBeNull();
    await cache.set('x', { a: 1 });
    expect(await cache.get('x')).toEqual({ value: { a: 1 }, savedAt: 1000, fresh: true });
    clock = 1100;
    expect((await cache.get('x'))?.fresh).toBe(false);
  });

  it('evicts the oldest entries past maxEntries', async () => {
    const cache = createDeviceCache<number>('t', { ttlMs: 100, maxEntries: 2, now });
    await cache.set('a', 1);
    clock++;
    await cache.set('b', 2);
    clock++;
    await cache.set('c', 3);
    expect(await cache.get('a')).toBeNull();
    expect((await cache.get('b'))?.value).toBe(2);
    expect((await cache.get('c'))?.value).toBe(3);
    const keys = await AsyncStorage.getAllKeys();
    expect(keys).not.toContain('@rfg/cache/t/a');
  });

  it('keeps namespaces apart', async () => {
    const one = createDeviceCache<number>('one', { ttlMs: 100, maxEntries: 1, now });
    const two = createDeviceCache<number>('two', { ttlMs: 100, maxEntries: 1, now });
    await one.set('k', 1);
    await two.set('k', 2);
    expect((await one.get('k'))?.value).toBe(1);
    expect((await two.get('k'))?.value).toBe(2);
  });

  it('removes entries', async () => {
    const cache = createDeviceCache<number>('t', { ttlMs: 100, maxEntries: 5, now });
    await cache.set('a', 1);
    await cache.remove('a');
    expect(await cache.get('a')).toBeNull();
  });

  it('lets one entry have its own freshness window', async () => {
    const cache = createDeviceCache<string>('t', { ttlMs: 100, maxEntries: 5, now });
    await cache.set('short', 'a', { ttlMs: 10 });
    await cache.set('normal', 'b');
    clock += 50;
    expect((await cache.get('short'))?.fresh).toBe(false);
    expect((await cache.get('normal'))?.fresh).toBe(true);
  });

  it('drops entries that fail validation', async () => {
    const cache = createDeviceCache<{ n: number }>('t', {
      ttlMs: 100,
      maxEntries: 5,
      now,
      validate: (v) => typeof (v as { n?: unknown })?.n === 'number',
    });
    await AsyncStorage.setItem('@rfg/cache/t/a', JSON.stringify({ savedAt: 1000, value: { n: 'x' } }));
    await AsyncStorage.setItem('@rfg/cache/t/b', JSON.stringify({ savedAt: 1000, value: null }));
    await AsyncStorage.setItem('@rfg/cache/t/c', JSON.stringify({ savedAt: 1000, value: { n: 1 } }));
    expect(await cache.get('a')).toBeNull();
    expect(await cache.get('b')).toBeNull();
    expect((await cache.get('c'))?.value).toEqual({ n: 1 });
  });

  it('never counts an entry saved in the future as fresh', async () => {
    const cache = createDeviceCache<number>('t', { ttlMs: 100, maxEntries: 5, now });
    await cache.set('a', 1);
    clock = 500; // the clock went backwards
    expect((await cache.get('a'))?.fresh).toBe(false);
    await AsyncStorage.setItem('@rfg/cache/t/b', JSON.stringify({ savedAt: null, value: 1 }));
    expect(await cache.get('b')).toBeNull();
  });

  it('treats corrupt entries as missing', async () => {
    const cache = createDeviceCache<number>('t', { ttlMs: 100, maxEntries: 5, now });
    await AsyncStorage.setItem('@rfg/cache/t/a', '{not json');
    expect(await cache.get('a')).toBeNull();
    await AsyncStorage.setItem('@rfg/cache/t/b', '"just a string"');
    expect(await cache.get('b')).toBeNull();
  });
});

describe('cachedFetch', () => {
  const cache = () => createDeviceCache<string>('f', { ttlMs: 100, maxEntries: 5, now });

  it('fetches once while fresh', async () => {
    const c = cache();
    const fetcher = jest.fn(async () => 'v1');
    expect((await cachedFetch(c, 'k', fetcher)).value).toBe('v1');
    expect((await cachedFetch(c, 'k', fetcher)).value).toBe('v1');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('refetches when stale or forced', async () => {
    const c = cache();
    await cachedFetch(c, 'k', async () => 'v1');
    clock += 200;
    expect((await cachedFetch(c, 'k', async () => 'v2')).value).toBe('v2');
    expect((await cachedFetch(c, 'k', async () => 'v3', { force: true })).value).toBe('v3');
  });

  it('falls back to stale data when the fetch fails', async () => {
    const c = cache();
    await cachedFetch(c, 'k', async () => 'old');
    clock += 200;
    const res = await cachedFetch(c, 'k', async () => {
      throw new Error('offline');
    });
    expect(res).toEqual({ value: 'old', savedAt: 1000, stale: true });
  });

  it('does not cache anything when the fetch fails', async () => {
    const c = cache();
    await expect(
      cachedFetch(c, 'k', async () => {
        throw new Error('bad');
      })
    ).rejects.toThrow('bad');
    expect(await c.get('k')).toBeNull();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('applies ttlFor to the value it caches', async () => {
    const c = cache();
    const fetcher = jest.fn(async () => 'empty');
    await cachedFetch(c, 'k', fetcher, { ttlFor: () => 10 });
    clock += 20;
    await cachedFetch(c, 'k', fetcher, { ttlFor: () => 10 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good value when a refresh fails after it expired', async () => {
    const c = cache();
    await cachedFetch(c, 'k', async () => 'good');
    clock += 500;
    const fail = async (): Promise<string> => {
      throw new Error('offline');
    };
    expect((await cachedFetch(c, 'k', fail)).stale).toBe(true);
    // still there for the next attempt
    expect((await cachedFetch(c, 'k', fail)).value).toBe('good');
  });

  it('throws when the fetch fails and nothing is cached', async () => {
    await expect(
      cachedFetch(cache(), 'k', async () => {
        throw new Error('offline');
      })
    ).rejects.toThrow('offline');
  });
});

describe('formatAge', () => {
  it('describes how old cached data is', () => {
    const t = 10_000_000_000;
    expect(formatAge(t, t + 20_000)).toBe('just now');
    expect(formatAge(t, t + 5 * 60_000)).toBe('5 min ago');
    expect(formatAge(t, t + 3 * 3_600_000)).toBe('3 h ago');
    expect(formatAge(t, t + 24 * 3_600_000)).toBe('1 day ago');
    expect(formatAge(t, t + 72 * 3_600_000)).toBe('3 days ago');
    expect(formatAge(t + 1000, t)).toBe('just now');
  });
});

describe('keeping young entries (review L10)', () => {
  const keys = async () =>
    (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('@rfg/cache/y/') && !k.endsWith('index')).sort();

  it('does not evict entries younger than keepYoungerThanMs, up to the hard cap', async () => {
    const c = createDeviceCache<number>('y', { ttlMs: 1000, maxEntries: 2, keepYoungerThanMs: 100, hardMaxEntries: 4, now });
    for (let i = 0; i < 4; i++) {
      await c.set(String(i), i);
      clock += 10;
    }
    expect(await keys()).toHaveLength(4);
    await c.set('4', 4); // past the hard cap: the oldest goes
    expect(await keys()).toEqual(['@rfg/cache/y/1', '@rfg/cache/y/2', '@rfg/cache/y/3', '@rfg/cache/y/4']);
    clock += 1000; // all old now: back down to maxEntries
    await c.set('5', 5);
    expect(await keys()).toEqual(['@rfg/cache/y/4', '@rfg/cache/y/5']);
  });
});
