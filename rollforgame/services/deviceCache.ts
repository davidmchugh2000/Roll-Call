/**
 * Small on-device cache for API responses (AsyncStorage), with a freshness
 * window and a cap on how many entries each namespace keeps, so browsing
 * hundreds of games does not slowly fill the device's storage.
 *
 * Stale entries are kept (until evicted) so a screen can still show the last
 * known data when the device is offline.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type CacheHit<T> = { value: T; savedAt: number; fresh: boolean };
export type Fetched<T> = { value: T; savedAt: number; stale: boolean };

type Stored<T> = { savedAt: number; value: T };

export type DeviceCache<T> = {
  get(key: string): Promise<CacheHit<T> | null>;
  set(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
};

export function createDeviceCache<T>(
  namespace: string,
  { ttlMs, maxEntries, now = () => Date.now() }: { ttlMs: number; maxEntries: number; now?: () => number }
): DeviceCache<T> {
  const prefix = `@rfg/cache/${namespace}`;
  const indexKey = `${prefix}/index`;
  const entryKey = (key: string) => `${prefix}/${key}`;

  async function readIndex(): Promise<Record<string, number>> {
    try {
      const raw = await AsyncStorage.getItem(indexKey);
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  }

  return {
    async get(key) {
      try {
        const raw = await AsyncStorage.getItem(entryKey(key));
        if (!raw) return null;
        const stored = JSON.parse(raw) as Stored<T>;
        if (typeof stored?.savedAt !== 'number') return null;
        return { value: stored.value, savedAt: stored.savedAt, fresh: now() - stored.savedAt < ttlMs };
      } catch {
        return null;
      }
    },

    async set(key, value) {
      const savedAt = now();
      const stored: Stored<T> = { savedAt, value };
      await AsyncStorage.setItem(entryKey(key), JSON.stringify(stored));
      const index = await readIndex();
      index[key] = savedAt;
      const keys = Object.keys(index);
      if (keys.length > maxEntries) {
        const evict = keys.sort((a, b) => index[a] - index[b]).slice(0, keys.length - maxEntries);
        for (const k of evict) delete index[k];
        await AsyncStorage.multiRemove(evict.map(entryKey));
      }
      await AsyncStorage.setItem(indexKey, JSON.stringify(index));
    },

    async remove(key) {
      await AsyncStorage.removeItem(entryKey(key));
      const index = await readIndex();
      if (key in index) {
        delete index[key];
        await AsyncStorage.setItem(indexKey, JSON.stringify(index));
      }
    },
  };
}

/**
 * Returns the cached value while it is fresh; otherwise fetches and caches a
 * new one. If the fetch fails, falls back to a stale cached value (marked
 * stale), and only throws when there is nothing cached at all.
 */
export async function cachedFetch<T>(
  cache: DeviceCache<T>,
  key: string,
  fetcher: () => Promise<T>,
  { force = false }: { force?: boolean } = {}
): Promise<Fetched<T>> {
  const hit = await cache.get(key);
  if (hit?.fresh && !force) return { value: hit.value, savedAt: hit.savedAt, stale: false };
  try {
    const value = await fetcher();
    // A failed write (e.g. storage full) must not hide fresh data.
    await cache.set(key, value).catch(() => undefined);
    return { value, savedAt: Date.now(), stale: false };
  } catch (err) {
    if (hit) return { value: hit.value, savedAt: hit.savedAt, stale: true };
    throw err;
  }
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatAge(savedAt: number, now: number = Date.now()): string {
  const min = Math.max(0, Math.floor((now - savedAt) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}
