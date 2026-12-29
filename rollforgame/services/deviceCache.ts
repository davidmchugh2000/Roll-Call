/**
 * Small on-device cache for API responses (AsyncStorage), with a freshness
 * window and a cap on how many entries each namespace keeps, so browsing
 * hundreds of games does not slowly fill the device's storage.
 *
 * Stale entries are kept (until evicted) so a screen can still show the last
 * known data when the device is offline.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';

export type CacheHit<T> = { value: T; savedAt: number; fresh: boolean };
export type Fetched<T> = { value: T; savedAt: number; stale: boolean };

/** `ttlMs` is only stored when an entry overrides the namespace's default. */
type Stored<T> = { savedAt: number; value: T; ttlMs?: number };

export type DeviceCache<T> = {
  get(key: string): Promise<CacheHit<T> | null>;
  /** `ttlMs` overrides how long this one entry counts as fresh (e.g. a shorter life for empty results). */
  set(key: string, value: T, opts?: { ttlMs?: number }): Promise<void>;
  remove(key: string): Promise<void>;
};

// Index updates per namespace run one at a time: two set() calls that read the
// index together would each write it back without the other's key, and that
// entry would never be evicted (review L6). services/cache.ts queues each
// collection's saves the same way.
const indexQueues = new Map<string, Promise<unknown>>();

export function serialised<R>(prefix: string, work: () => Promise<R>): Promise<R> {
  const run = (indexQueues.get(prefix) ?? Promise.resolve()).catch(() => undefined).then(work);
  const tail = run.catch(() => undefined);
  indexQueues.set(prefix, tail);
  tail.then(() => {
    if (indexQueues.get(prefix) === tail) indexQueues.delete(prefix);
  });
  return run;
}

export function createDeviceCache<T>(
  namespace: string,
  {
    ttlMs,
    maxEntries,
    now = () => Date.now(),
    validate,
    keepYoungerThanMs = 0,
    hardMaxEntries = Infinity,
  }: {
    ttlMs: number;
    maxEntries: number;
    /**
     * Entries saved less than this long ago are not evicted to keep to
     * maxEntries (the cache may then hold more), up to hardMaxEntries.
     * For an API whose terms ask for a minimum caching time (review L10).
     */
    keepYoungerThanMs?: number;
    hardMaxEntries?: number;
    now?: () => number;
    /** Entries whose value fails this check (corrupt or from an older app version) read as missing. */
    validate?: (value: unknown) => boolean;
  }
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
        if (typeof stored?.savedAt !== 'number' || !Number.isFinite(stored.savedAt)) return null;
        if (validate && !validate(stored.value)) return null;
        const ttl = typeof stored.ttlMs === 'number' ? stored.ttlMs : ttlMs;
        const age = now() - stored.savedAt;
        // A saved time in the future (the clock was changed) is never fresh.
        return { value: stored.value, savedAt: stored.savedAt, fresh: age >= 0 && age < ttl };
      } catch {
        return null;
      }
    },

    async set(key, value, opts) {
      const savedAt = now();
      const stored: Stored<T> = { savedAt, value };
      if (opts?.ttlMs !== undefined) stored.ttlMs = opts.ttlMs;
      await AsyncStorage.setItem(entryKey(key), JSON.stringify(stored));
      await serialised(prefix, async () => {
        const index = await readIndex();
        index[key] = savedAt;
        const keys = Object.keys(index);
        if (keys.length > maxEntries) {
          const oldestFirst = keys.sort((a, b) => index[a] - index[b]);
          const young = (k: string) => savedAt - index[k] < keepYoungerThanMs;
          // Oldest first, but young entries only when past the hard cap.
          const overSoft = keys.length - maxEntries;
          const overHard = keys.length - hardMaxEntries;
          const evict: string[] = [];
          for (const k of oldestFirst) {
            if (evict.length >= overSoft) break;
            if (!young(k) || evict.length < overHard) evict.push(k);
          }
          for (const k of evict) delete index[k];
          if (evict.length) await AsyncStorage.multiRemove(evict.map(entryKey));
        }
        await AsyncStorage.setItem(indexKey, JSON.stringify(index));
      });
    },

    async remove(key) {
      await AsyncStorage.removeItem(entryKey(key));
      await serialised(prefix, async () => {
        const index = await readIndex();
        if (key in index) {
          delete index[key];
          await AsyncStorage.setItem(indexKey, JSON.stringify(index));
        }
      });
    },
  };
}

/**
 * Returns the cached value while it is fresh; otherwise fetches and caches a
 * new one. If the fetch fails, falls back to a stale cached value (marked
 * stale), and only throws when there is nothing cached at all. A fetcher must
 * throw for anything it does not trust: only what it returns is cached.
 * `ttlFor` can give a particular value a different freshness window.
 */
export async function cachedFetch<T>(
  cache: DeviceCache<T>,
  key: string,
  fetcher: () => Promise<T>,
  { force = false, ttlFor }: { force?: boolean; ttlFor?: (value: T) => number | undefined } = {}
): Promise<Fetched<T>> {
  const epoch = dataEpoch();
  const hit = await cache.get(key);
  if (hit?.fresh && !force) return { value: hit.value, savedAt: hit.savedAt, stale: false };
  try {
    const value = await fetcher();
    // A failed write (e.g. storage full) must not hide fresh data. Nothing is
    // saved when "Delete all my data" ran during the fetch.
    if (isCurrentEpoch(epoch)) await cache.set(key, value, { ttlMs: ttlFor?.(value) }).catch(() => undefined);
    return { value, savedAt: Date.now(), stale: false };
  } catch (err) {
    if (hit) return { value: hit.value, savedAt: hit.savedAt, stale: true };
    throw err;
  }
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatAge(savedAt: number, now: number = Date.now()): string {
  // A damaged saved timestamp must not read "NaN days ago" (review L25).
  if (!Number.isFinite(savedAt)) return 'a while ago';
  const min = Math.max(0, Math.floor((now - savedAt) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}
