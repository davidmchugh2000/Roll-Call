/**
 * "Delete all my data" races and restart behaviour (review finding M19).
 * From the independent review's D-deleteAllData tests, plus the PR 6 stores.
 * Work running when Delete is confirmed must not write anything back.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { saveCollection, saveFriendCollection, saveBlacklist, saveManualAdds, saveGamePrefs, loadManualAdds } from '@/services/cache';
import { cachedFetch, createDeviceCache } from '@/services/deviceCache';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { rememberPrice, resetPriceMemoryCache, PRICE_MEMORY_KEY } from '@/services/priceMemory';
import { savePlays } from '@/services/plays';
import { saveRollHistory } from '@/services/rollStyle';
import { useRecentSearchesStore } from '@/stores/recentSearchesStore';
import { saveRecentSearches } from '@/services/recentSearches';
import { colItem, game, thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: jest.fn(),
  fetchExpansions: jest.fn(),
  fetchThingDetails: jest.fn(),
}));
const mocked = api as jest.Mocked<typeof api>;

const flush = () => new Promise((r) => setTimeout(r, 0));
const appKeys = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('@rfg/'));

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function seedUser() {
  await useSettingsStore.getState().setBggUsername('sam');
  await saveCollection('sam', [game('1'), game('2')], true);
  await saveBlacklist(['99']);
  await saveManualAdds({ '15': game('15') });
  await saveGamePrefs({ '1': { preferredPlaytime: 60 } });
  await useCollectionStore.getState().loadFromCache('sam');
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockResolvedValue([]);
  resetPriceMemoryCache();
  for (const s of [useSettingsStore, useCollectionStore, useFriendsStore, useFilterStore, useThemeStore, usePlaysStore, useRollHistoryStore, useRecentSearchesStore] as const) {
    (s.setState as (x: unknown, r: true) => void)(s.getInitialState(), true);
  }
  await flush();
  await AsyncStorage.clear();
});

describe('D: wipe while a collection sync is in flight', () => {
  it('the finishing sync does not write the deleted collection back or put it on screen', async () => {
    await seedUser();
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValue(bgg.promise as never);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2')] as never);

    const sync = useCollectionStore.getState().syncCollection('sam', true);
    await flush();
    expect(useCollectionStore.getState().fetchStatus).toBe('loading');

    // e.g. the sync started while the confirm Alert was open
    await deleteAllMyData();
    expect(await appKeys()).toEqual([]);

    bgg.resolve([colItem('1'), colItem('2')]);
    await sync;
    await flush();

    expect({
      keys: await appKeys(),
      games: useCollectionStore.getState().games.map((g) => g.bggId),
      activeUser: useCollectionStore.getState().activeUser,
    }).toEqual({ keys: [], games: [], activeUser: null });
  });
});

describe('D: a new sync after a wipe', () => {
  it('does not join the cancelled one, and its result is kept', async () => {
    await seedUser();
    const old = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValueOnce(old.promise as never);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2')] as never);
    const stale = useCollectionStore.getState().syncCollection('sam', true);
    await flush();
    await deleteAllMyData();

    // Same name set up again right away: a fresh sync, not the cancelled one.
    mocked.fetchCollection.mockResolvedValueOnce([colItem('2')] as never);
    await useSettingsStore.getState().setBggUsername('sam');
    const fresh = useCollectionStore.getState().syncCollection('sam', true);
    expect(fresh).not.toBe(stale);
    await fresh;
    old.resolve([colItem('1'), colItem('2')]);
    await stale;
    await flush();
    expect(useCollectionStore.getState().games.map((g) => g.bggId)).toEqual(['2']);
    expect(useCollectionStore.getState().fetchStatus).toBe('success');
  });
});

describe('D: wipe while the play log, roll history, price memory or recent searches are loading', () => {
  it('none of them come back', async () => {
    await savePlays({ '1': { count: 1, last: 1000, recent: [1000] } });
    await saveRollHistory(['1']);
    await saveRecentSearches(['azul']);
    await AsyncStorage.setItem(
      PRICE_MEMORY_KEY,
      JSON.stringify({ v: 1, games: { '1': { used: 1, variants: { 'USD|US|withShipping|local': { low: 9, lowAt: 1, high: 9, seen: 1 } } } } })
    );
    const variant = { currency: 'USD', destination: 'US', mode: 'withShipping' as const, localOnly: true };
    const plays = usePlaysStore.getState().loadPlays();
    const history = useRollHistoryStore.getState().loadHistory();
    const price = rememberPrice('2', variant, 20, 2000);
    const recent = useRecentSearchesStore.getState().loadRecent();
    await deleteAllMyData();
    await Promise.all([plays, history, price, recent]);
    await flush();
    expect(usePlaysStore.getState().plays).toEqual({});
    expect(useRollHistoryStore.getState().history).toEqual([]);
    expect(useRecentSearchesStore.getState().recent).toEqual([]);
    expect(await appKeys()).toEqual([]);
    // The next price seen starts a new memory without the old game.
    await rememberPrice('3', variant, 30, 3000);
    expect(Object.keys(JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!).games)).toEqual(['3']);
  });
});

describe('D: wipe while a friend sync is in flight', () => {
  it('the finishing friend sync writes nothing back', async () => {
    await useSettingsStore.getState().setBggUsername('sam');
    await saveFriendCollection('alex', [game('5')], true);
    useFriendsStore.setState({
      friends: [{ username: 'alex', games: [game('5')], lastUpdated: 1, fetchStatus: 'idle' }],
    });
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValue(bgg.promise as never);

    const sync = useFriendsStore.getState().syncFriend('alex', true).catch(() => undefined);
    await flush();
    await deleteAllMyData();
    bgg.resolve([colItem('5'), colItem('6')]);
    await sync;
    await flush();

    expect(await appKeys()).toEqual([]);
    expect(useFriendsStore.getState().friends).toEqual([]);
  });
});

describe('D: wipe while a friend download is in flight, then the friend is added again', () => {
  const alex = () => ({ username: 'alex', games: [], lastUpdated: null, fetchStatus: 'idle' as const });

  it("a new sync of the same friend is not joined to the cancelled one (M23's one download per friend)", async () => {
    await useSettingsStore.getState().setBggUsername('sam');
    useFriendsStore.setState({ friends: [alex()] });
    const old = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValueOnce(old.promise as never);
    const first = useFriendsStore.getState().syncFriend('alex', true).catch(() => undefined);
    await flush();
    await deleteAllMyData();

    useFriendsStore.setState({ friends: [alex()] });
    mocked.fetchCollection.mockResolvedValueOnce([colItem('7')] as never);
    mocked.fetchThingDetails.mockResolvedValueOnce([thingItem('7')] as never);
    await useFriendsStore.getState().syncFriend('alex', true);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(2);
    expect(useFriendsStore.getState().friends[0].games.map((g) => g.bggId)).toEqual(['7']);

    old.resolve([colItem('5')]);
    await first;
    await flush();
    expect(useFriendsStore.getState().friends[0].games.map((g) => g.bggId)).toEqual(['7']);
  });

  it('a forced pull after Delete starts its own run instead of waiting on the cancelled background refresh', async () => {
    await useSettingsStore.getState().setBggUsername('sam');
    useFriendsStore.setState({ friends: [alex()] });
    const old = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValueOnce(old.promise as never);
    const background = useFriendsStore.getState().syncAllFriends(false);
    await flush();
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
    await deleteAllMyData();

    useFriendsStore.setState({ friends: [alex()] });
    mocked.fetchCollection.mockResolvedValueOnce([colItem('7')] as never);
    mocked.fetchThingDetails.mockResolvedValueOnce([thingItem('7')] as never);
    await useFriendsStore.getState().syncAllFriends(true);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(2);
    expect(useFriendsStore.getState().friends[0].games.map((g) => g.bggId)).toEqual(['7']);

    old.resolve([colItem('5')]);
    await background;
    await flush();
    expect(useFriendsStore.getState().friends[0].games.map((g) => g.bggId)).toEqual(['7']);
  });
});

describe('D: wipe while a friend is being added', () => {
  it('a failing first sync does not save the friends list back', async () => {
    await useSettingsStore.getState().setBggUsername('sam');
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValue(bgg.promise.then(() => Promise.reject(new Error('BGG down'))) as never);
    const adding = useFriendsStore.getState().addFriend('alex');
    await flush();
    await deleteAllMyData();
    bgg.resolve([]);
    await expect(adding).resolves.toBeUndefined();
    await flush();
    expect(await appKeys()).toEqual([]);
    expect(useFriendsStore.getState().friends).toEqual([]);
  });
});

describe('D: wipe while a device-cache write is in flight (game page fetch)', () => {
  it('the late cache write does not leave an @rfg/cache key behind', async () => {
    const cache = createDeviceCache<object>('bggThing/v1', { ttlMs: 1000, maxEntries: 10 });
    const fetch = deferred<object>();
    const pending = cachedFetch(cache, '13', () => fetch.promise);
    await flush();
    await deleteAllMyData();
    fetch.resolve({ name: 'Catan' });
    await pending;
    await flush();
    expect(await appKeys()).toEqual([]);
  });
});

describe('D: wipe while loadFromCache is in flight', () => {
  it('does not leave the deleted exclusions / manual adds / prefs in memory', async () => {
    await seedUser();
    useCollectionStore.setState(useCollectionStore.getInitialState(), true);
    const loading = useCollectionStore.getState().loadFromCache('sam');
    await deleteAllMyData();
    await loading;
    const s = useCollectionStore.getState();
    expect(s.blacklistedIds).toEqual([]);
    expect(s.manualAdds).toEqual({});
    expect(s.gamePrefs).toEqual({});
  });

  it('...and a later action by the next user does not save them back', async () => {
    await seedUser();
    useCollectionStore.setState(useCollectionStore.getInitialState(), true);
    const loading = useCollectionStore.getState().loadFromCache('sam');
    await deleteAllMyData();
    await loading;
    await useCollectionStore.getState().addGame(game('77'));
    expect(Object.keys(await loadManualAdds())).toEqual(['77']);
  });
});

describe('D: wipe then store actions', () => {
  it('only new data is written after a wipe (no old data from memory)', async () => {
    await seedUser();
    useFilterStore.getState().setPlayerCount(4);
    useThemeStore.getState().setChoice('pop');
    await flush();
    await deleteAllMyData();
    await flush();

    await useCollectionStore.getState().addGame(game('77'));
    useFilterStore.getState().setMinTime(30);
    await useSettingsStore.getState().setBggUsername('kim');
    await flush();

    expect(Object.keys(await loadManualAdds())).toEqual(['77']);
    expect(await AsyncStorage.getItem('@rfg/blacklist')).toBeNull();
    expect(await AsyncStorage.getItem('@rfg/gamePrefs')).toBeNull();
    const filters = JSON.parse((await AsyncStorage.getItem('@rfg/filters'))!).state;
    expect(filters.playerCount).toBeNull();
    expect(filters.minTime).toBe(30);
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).bggUsername).toBe('kim');
    expect(await AsyncStorage.getItem('@rfg/theme')).toBeNull();
  });
});

describe('D: wipe then restart (rehydrate) is a fresh install', () => {
  it('every store rehydrates to defaults', async () => {
    await seedUser();
    useFilterStore.getState().setPlayerCount(4);
    useThemeStore.getState().setChoice('pop');
    await AsyncStorage.setItem('@rfg/friends', JSON.stringify([{ username: 'alex', enabled: true }]));
    await flush();
    await deleteAllMyData();
    await flush();

    // "restart": wipe memory to module defaults, then run the startup loads
    useFilterStore.setState({ playerCount: 3 });
    useThemeStore.setState({ choice: 'pop' as never });
    await flush();
    await AsyncStorage.removeItem('@rfg/filters');
    await AsyncStorage.removeItem('@rfg/theme');
    await useSettingsStore.getState().loadSettings();
    await useFriendsStore.getState().loadFriends();
    await useFilterStore.persist.rehydrate();
    await useThemeStore.persist.rehydrate();
    await useCollectionStore.getState().loadFromCache('sam');

    expect(useSettingsStore.getState().bggUsername).toBe('');
    expect(useFriendsStore.getState().friends).toEqual([]);
    expect(useCollectionStore.getState().games).toEqual([]);
    expect(useCollectionStore.getState().blacklistedIds).toEqual([]);
    expect(useCollectionStore.getState().manualAdds).toEqual({});
  });
});

describe('D: partial failure', () => {
  it('multiRemove failing rejects (so the screen can say so) and leaves disk data in place', async () => {
    await seedUser();
    jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('disk'));
    await expect(deleteAllMyData()).rejects.toThrow('disk');
    // Documents the partial state: memory is already reset, disk still holds the user.
    expect(useSettingsStore.getState().bggUsername).toBe('');
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).bggUsername).toBe('sam');
  });

  it('a retry after a failure removes everything', async () => {
    await seedUser();
    jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('disk'));
    await deleteAllMyData().catch(() => undefined);
    await deleteAllMyData();
    await flush();
    expect(await appKeys()).toEqual([]);
  });

  it('never touches non-@rfg keys when the key list is readable', async () => {
    await seedUser();
    await AsyncStorage.setItem('other-lib/key', 'x');
    const clear = jest.spyOn(AsyncStorage, 'clear');
    clear.mockClear();
    await deleteAllMyData();
    expect(clear).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('other-lib/key')).toBe('x');
  });
});
