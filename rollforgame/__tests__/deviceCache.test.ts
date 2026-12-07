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
