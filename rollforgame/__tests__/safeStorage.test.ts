import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  corruptKey,
  keepCorruptCopy,
  parseSaved,
  readSaved,
  reportHydrationErrors,
  safeAsyncStorage,
  settleWithin,
  whenHydrated,
} from '@/services/safeStorage';
import { useThemeStore } from '@/stores/themeStore';
import { useFilterStore } from '@/stores/filterStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { FRIENDS_KEY, savedFriendNames, useFriendsStore } from '@/stores/friendsStore';
import { useCollectionStore } from '@/stores/collectionStore';
import {
  loadBlacklist,
  loadBlacklistInfo,
  loadCollection,
  loadEnabledStates,
  loadGamePrefs,
  loadManualAdds,
  loadRemovedFriendGames,
  loadRemovedIds,
  isCollectionStale,
  saveCollection,
} from '@/services/cache';
import { loadPlays, PLAYS_KEY } from '@/services/plays';
import { loadRecentSearches } from '@/services/recentSearches';
import { loadRollHistory } from '@/services/rollStyle';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

let warn: jest.SpyInstance;

// The storage mock's methods are jest.fn()s; spyOn + mockRestore would wipe
// their implementations, so failures are swapped in and out by hand.
type Method = 'getItem' | 'setItem' | 'multiSet';
async function withFailing(methods: Method[], fn: () => Promise<void>) {
  const mocks = methods.map((m) => AsyncStorage[m] as unknown as jest.Mock);
  const originals = mocks.map((m) => m.getMockImplementation());
  for (const m of mocks) m.mockImplementation(() => Promise.reject(new Error('storage failed')));
  try {
    await fn();
  } finally {
    mocks.forEach((m, i) => m.mockImplementation(originals[i]));
  }
}
beforeEach(async () => {
  await AsyncStorage.clear();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('safeStorage', () => {
  it('parses good values and treats missing ones as nothing saved', async () => {
    expect(await parseSaved('k', '{"a":1}')).toEqual({ a: 1 });
    expect(await parseSaved('k', null)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps a copy of unreadable text and warns', async () => {
    expect(await parseSaved('k', '{oops')).toBeNull();
    expect(await AsyncStorage.getItem('k.corrupt')).toBe('{oops');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('treats the wrong shape as corrupt', async () => {
    expect(await parseSaved('k', '"text"', Array.isArray)).toBeNull();
    expect(await AsyncStorage.getItem(corruptKey('k'))).toBe('"text"');
  });

  it('keeps only the first corrupt copy', async () => {
    await keepCorruptCopy('k', 'first');
    await keepCorruptCopy('k', 'second');
    expect(await AsyncStorage.getItem('k.corrupt')).toBe('first');
  });

  it('readSaved returns null when the read itself fails', async () => {
    await withFailing(['getItem'], async () => {
      expect(await readSaved('k')).toBeNull();
    });
  });

  it('safeAsyncStorage hands zustand null for unreadable JSON', async () => {
    await AsyncStorage.setItem('@rfg/theme', 'nope{');
    expect(await safeAsyncStorage.getItem('@rfg/theme')).toBeNull();
    expect(await AsyncStorage.getItem('@rfg/theme.corrupt')).toBe('nope{');
    await AsyncStorage.setItem('@rfg/theme', '{"state":{}}');
    expect(await safeAsyncStorage.getItem('@rfg/theme')).toBe('{"state":{}}');
  });
});

describe('startup gate never hangs (review H2)', () => {
  it('safeAsyncStorage hands zustand null when the read fails', async () => {
    await withFailing(['getItem'], async () => {
      expect(await safeAsyncStorage.getItem('@rfg/theme')).toBeNull();
    });
  });

  it.each([
    ['theme', useThemeStore],
    ['filters', useFilterStore],
  ] as const)('the %s store finishes hydrating after a read error', async (_n, store) => {
    await withFailing(['getItem'], async () => {
      await store.persist.rehydrate();
    });
    expect(store.persist.hasHydrated()).toBe(true);
  });

  it('whenHydrated opens when zustand reports a hydration error', async () => {
    await AsyncStorage.setItem('@rfg/test-gate', JSON.stringify({ state: { n: 1 }, version: 0 }));
    const store = create<{ n: number }>()(
      persist(() => ({ n: 0 }), {
        name: '@rfg/test-gate',
        version: 1,
        storage: createJSONStorage(() => safeAsyncStorage),
        migrate: () => {
          throw new Error('bad migrate');
        },
        onRehydrateStorage: reportHydrationErrors<{ n: number }>('@rfg/test-gate'),
      })
    );
    await Promise.resolve(store.persist.rehydrate()).catch(() => {});
    expect(store.persist.hasHydrated()).toBe(false); // zustand's own flag stays false on error
    const start = Date.now();
    await whenHydrated(store.persist, '@rfg/test-gate', 60_000);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(store.getState().n).toBe(0);
  });

  it('whenHydrated gives up after the timeout', async () => {
    const never = { hasHydrated: () => false, onFinishHydration: () => () => {} };
    await expect(whenHydrated(never, undefined, 10)).resolves.toBeUndefined();
  });

  it('settleWithin resolves on success, failure or timeout', async () => {
    await expect(settleWithin(Promise.resolve(1), 1000)).resolves.toBeUndefined();
    await expect(settleWithin(Promise.reject(new Error('x')), 1000)).resolves.toBeUndefined();
    await expect(settleWithin(new Promise(() => {}), 10)).resolves.toBeUndefined();
  });
});

describe('corrupt settings', () => {
  const defaults = { bggUsername: '', notRecommendedThreshold: 40, dealPriceMode: 'withShipping' as const, dealsLocalOnly: true, rollStyle: 'random' as const };
  beforeEach(() => useSettingsStore.setState(defaults));

  it('load as defaults, and the saved text survives the next change', async () => {
    await AsyncStorage.setItem('@rfg/settings', '{"bggUsername":"dave"');
    await expect(useSettingsStore.getState().loadSettings()).resolves.toBeUndefined();
    expect(useSettingsStore.getState()).toMatchObject(defaults);
    await useSettingsStore.getState().setNotRecommendedThreshold(50);
    expect(await AsyncStorage.getItem('@rfg/settings.corrupt')).toBe('{"bggUsername":"dave"');
  });

  it('ignore fields of the wrong type', async () => {
    await AsyncStorage.setItem('@rfg/settings', JSON.stringify({ bggUsername: 7, notRecommendedThreshold: 'x' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState()).toMatchObject({ bggUsername: '', notRecommendedThreshold: 40 });
  });

  it('a failed save is logged, not thrown', async () => {
    await withFailing(['setItem'], async () => {
      await expect(useSettingsStore.getState().setBggUsername('sam')).resolves.toBeUndefined();
    });
    expect(useSettingsStore.getState().bggUsername).toBe('sam');
    expect(warn).toHaveBeenCalled();
  });
});

describe('corrupt friends list', () => {
  const initial = useFriendsStore.getState();
  beforeEach(() => useFriendsStore.setState(initial, true));

  it('loads as no friends and keeps the text', async () => {
    await AsyncStorage.setItem(FRIENDS_KEY, '[{"username":"sam"');
    await useFriendsStore.getState().loadFriends();
    expect(useFriendsStore.getState().friends).toEqual([]);
    expect(await AsyncStorage.getItem(`${FRIENDS_KEY}.corrupt`)).toBe('[{"username":"sam"');
  });

  it('reads old lists with the enabled flag, and drops junk entries', async () => {
    await AsyncStorage.setItem(
      FRIENDS_KEY,
      JSON.stringify([{ username: 'sam', enabled: false }, null, { username: 3 }, 'priya', { username: 'SAM' }])
    );
    await useFriendsStore.getState().loadFriends();
    expect(useFriendsStore.getState().friends.map((f) => f.username)).toEqual(['sam', 'priya']);
    expect(useFriendsStore.getState().friends[0]).not.toHaveProperty('enabled');
  });

  it('saves usernames only', async () => {
    await AsyncStorage.setItem(FRIENDS_KEY, JSON.stringify([{ username: 'sam', enabled: true }]));
    await useFriendsStore.getState().loadFriends();
    await useFriendsStore.getState().removeFriend('nobody');
    expect(JSON.parse((await AsyncStorage.getItem(FRIENDS_KEY))!)).toEqual([{ username: 'sam' }]);
  });

  it('savedFriendNames ignores anything but an array', () => {
    expect(savedFriendNames({ username: 'sam' })).toEqual([]);
  });

  it('store actions resolve even when saving fails', async () => {
    useFriendsStore.setState({ friends: [{ username: 'sam', games: [game('1')], lastUpdated: null, fetchStatus: 'idle' }] });
    await withFailing(['setItem', 'multiSet'], async () => {
      await expect(useFriendsStore.getState().toggleFriendGame('sam', '1')).resolves.toBeUndefined();
      await expect(useFriendsStore.getState().removeFriendGame('sam', '1')).resolves.toBeUndefined();
      await expect(useFriendsStore.getState().removeFriend('sam')).resolves.toBeUndefined();
    });
    expect(useFriendsStore.getState().friends).toEqual([]);
  });
});

describe('corrupt collection data', () => {
  it('each saved list loads as empty and keeps its text', async () => {
    const keys: [string, () => Promise<unknown>, unknown][] = [
      ['@rfg/enabledStates', loadEnabledStates, {}],
      ['@rfg/gamePrefs', loadGamePrefs, {}],
      ['@rfg/blacklist', loadBlacklist, []],
      ['@rfg/blacklistInfo', loadBlacklistInfo, {}],
      ['@rfg/removedIds', loadRemovedIds, []],
      ['@rfg/removedFriendGames', loadRemovedFriendGames, {}],
      ['@rfg/manualAdds', loadManualAdds, {}],
    ];
    for (const [key, load, empty] of keys) {
      await AsyncStorage.setItem(key, '{broken');
      expect(await load()).toEqual(empty);
      expect(await AsyncStorage.getItem(`${key}.corrupt`)).toBe('{broken');
    }
  });

  it('a list of the wrong shape loads as empty', async () => {
    await AsyncStorage.setItem('@rfg/blacklist', JSON.stringify({ a: 1 }));
    expect(await loadBlacklist()).toEqual([]);
    await AsyncStorage.setItem('@rfg/blacklist', JSON.stringify(['1', 2]));
    expect(await loadBlacklist()).toEqual([]);
  });

  it('an unreadable saved collection loads as nothing and is synced again', async () => {
    await saveCollection('dave', [game('1')]);
    expect(await isCollectionStale('dave')).toBe(false);
    const rowKey = (await AsyncStorage.getAllKeys()).find((k) => k.startsWith('@rfg/v2/collection/dave/') && k.endsWith('/rows/0'))!;
    await AsyncStorage.setItem(rowKey, '[{"bggId"');
    expect(await loadCollection('dave')).toBeNull();
    expect(await isCollectionStale('dave')).toBe(true);
  });

  it('loadFromCache survives corrupt data', async () => {
    await AsyncStorage.setItem('@rfg/gamePrefs', 'nope');
    await AsyncStorage.setItem('@rfg/v2/collection/dave/meta', 'nope');
    await expect(useCollectionStore.getState().loadFromCache('dave')).resolves.toBeUndefined();
    expect(useCollectionStore.getState().games).toEqual([]);
  });

  it('store actions resolve even when saving fails', async () => {
    useCollectionStore.setState({ games: [game('1')] });
    await withFailing(['setItem', 'multiSet'], async () => {
      await expect(useCollectionStore.getState().toggleGame('1')).resolves.toBeUndefined();
      await expect(useCollectionStore.getState().setGamePref('1', { manualWeight: 2 })).resolves.toBeUndefined();
      await expect(useCollectionStore.getState().blacklistGame('1')).resolves.toBeUndefined();
    });
    expect(useCollectionStore.getState().blacklistedIds).toEqual(['1']);
  });
});

describe('corrupt logs', () => {
  it('plays, recent searches and roll history load empty and keep their text', async () => {
    await AsyncStorage.setItem(PLAYS_KEY, 'x');
    expect(await loadPlays()).toEqual({});
    expect(await AsyncStorage.getItem(`${PLAYS_KEY}.corrupt`)).toBe('x');

    await AsyncStorage.setItem('@rfg/recentSearches', '{');
    expect(await loadRecentSearches()).toEqual([]);
    expect(await AsyncStorage.getItem('@rfg/recentSearches.corrupt')).toBe('{');

    await AsyncStorage.setItem('@rfg/rollHistory', '{');
    expect(await loadRollHistory()).toEqual([]);
    expect(await AsyncStorage.getItem('@rfg/rollHistory.corrupt')).toBe('{');
  });
});
