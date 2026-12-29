/** Review A — PR #3 deviceCache index under concurrent writes and storage errors. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createDeviceCache, cachedFetch } from '@/services/deviceCache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

beforeEach(async () => {
  await AsyncStorage.clear();
});

it('concurrent set() calls keep every key in the eviction index (else entries are never evicted)', async () => {
  const c = createDeviceCache<number>('t', { ttlMs: 1000, maxEntries: 100 });
  await Promise.all(Array.from({ length: 10 }, (_, i) => c.set(String(i), i)));
  const index = JSON.parse((await AsyncStorage.getItem('@rfg/cache/t/index'))!);
  expect(Object.keys(index).sort()).toEqual(Array.from({ length: 10 }, (_, i) => String(i)).sort());
});

it('storage full on write still returns the fetched value', async () => {
  const c = createDeviceCache<number>('t', { ttlMs: 1000, maxEntries: 5 });
  (AsyncStorage.setItem as jest.Mock).mockImplementationOnce(async () => {
    throw new Error('full');
  });
  await expect(cachedFetch(c, 'k', async () => 42)).resolves.toMatchObject({ value: 42, stale: false });
});

it('evicts oldest beyond maxEntries (sequential)', async () => {
  let t = 0;
  const c = createDeviceCache<number>('t', { ttlMs: 1000, maxEntries: 3, now: () => ++t });
  for (let i = 0; i < 6; i++) await c.set(String(i), i);
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('@rfg/cache/t/') && !k.endsWith('index'));
  expect(keys.sort()).toEqual(['@rfg/cache/t/3', '@rfg/cache/t/4', '@rfg/cache/t/5']);
});
