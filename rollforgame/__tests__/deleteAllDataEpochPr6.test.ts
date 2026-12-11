/**
 * "Delete all my data" against what PR 6 added: the .corrupt copies kept by
 * safe storage reads, the 1.1 custom-games migration in loadManualAdds, the
 * forced friends refresh (pull to refresh) and the shared BGG queue. Work
 * that started before a delete must not write anything back, and must not
 * be joined by work started after it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { loadManualAdds, saveFriendCollection } from '@/services/cache';
import { corruptKey, parseSaved, safeAsyncStorage } from '@/services/safeStorage';
import { dataEpoch, startNewDataEpoch } from '@/services/dataEpoch';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { useRecentSearchesStore } from '@/stores/recentSearchesStore';
import { resetPriceMemoryCache } from '@/services/priceMemory';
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

/**
 * Makes reads of `key` take the saved value at once but hand it back only on
 * release(), as a slow read that started before a delete would.
 */
function holdRead(key: string) {
  const getItem = AsyncStorage.getItem as jest.Mock;
  const original = getItem.getMockImplementation()!;
  const gate = deferred<void>();
  getItem.mockImplementation(async (k: string, ...rest: unknown[]) => {
    if (k !== key) return original(k, ...rest);
    const value = await original(k, ...rest);
    await gate.promise;
    return value;
  });
  return {
    release: () => gate.resolve(),
    restore: () => getItem.mockImplementation(original),
  };
}

let restoreRead: (() => void) | null = null;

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
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  restoreRead?.();
  restoreRead = null;
  jest.restoreAllMocks();
});

describe('.corrupt copies and a wipe', () => {
  it('Delete removes the .corrupt copies too', async () => {
    await AsyncStorage.setItem('@rfg/settings', '{damaged');
    await useSettingsStore.getState().loadSettings();
    expect(await AsyncStorage.getItem(corruptKey('@rfg/settings'))).toBe('{damaged');
    await deleteAllMyData();
    expect(await appKeys()).toEqual([]);
  });

  it('a damaged settings value read during a wipe leaves no .corrupt copy behind', async () => {
    await AsyncStorage.setItem('@rfg/settings', '{damaged');
    const read = holdRead('@rfg/settings');
    restoreRead = read.restore;
    const load = useSettingsStore.getState().loadSettings();
    await flush();
    await deleteAllMyData();
    read.release();
    await load;
    await flush();
    expect(await appKeys()).toEqual([]);
  });

  it('a damaged friends list read during a wipe leaves no .corrupt copy behind', async () => {
    await AsyncStorage.setItem('@rfg/friends', 'not json');
    const read = holdRead('@rfg/friends');
    restoreRead = read.restore;
    const load = useFriendsStore.getState().loadFriends();
    await flush();
    await deleteAllMyData();
    read.release();
    await load;
    await flush();
    expect(await appKeys()).toEqual([]);
    expect(useFriendsStore.getState().friends).toEqual([]);
  });

  it('a damaged persisted store (filters, theme) read during a wipe leaves no .corrupt copy behind', async () => {
    await AsyncStorage.setItem('@rfg/filters', '{damaged');
    const read = holdRead('@rfg/filters');
    restoreRead = read.restore;
    const get = safeAsyncStorage.getItem('@rfg/filters');
    await flush();
    await deleteAllMyData();
    read.release();
    expect(await get).toBeNull();
    await flush();
    expect(await appKeys()).toEqual([]);
  });

  it('parseSaved keeps no copy when given an epoch from before a wipe', async () => {
    const before = dataEpoch();
    startNewDataEpoch();
    expect(await parseSaved('@rfg/plays', '{damaged', undefined, before)).toBeNull();
    expect(await appKeys()).toEqual([]);
    // ...but does keep one for a read in the current epoch.
    expect(await parseSaved('@rfg/plays', '{damaged')).toBeNull();
    expect(await AsyncStorage.getItem('@rfg/plays.corrupt')).toBe('{damaged');
  });
});

describe('the 1.1 custom-games migration and a wipe', () => {
  it('a migration that read the old list before a wipe writes nothing back', async () => {
    await AsyncStorage.setItem('@rfg/customGames', JSON.stringify([game('c1', { source: 'custom' })]));
    const read = holdRead('@rfg/customGames');
    restoreRead = read.restore;
    const load = loadManualAdds();
    await flush();
    await deleteAllMyData();
    read.release();
    expect(await load).toEqual({});
    await flush();
    expect(await appKeys()).toEqual([]);
  });

  it('still migrates when nothing is deleted', async () => {
    await AsyncStorage.setItem('@rfg/customGames', JSON.stringify([game('c1', { source: 'custom' })]));
    expect(Object.keys(await loadManualAdds())).toEqual(['c1']);
    expect(await AsyncStorage.getItem('@rfg/customGames')).toBeNull();
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/manualAdds'))!)).toHaveProperty('c1');
  });
});

describe('refreshing all friends (pull to refresh) and a wipe', () => {
  it('stops after the friend in progress and saves nothing', async () => {
    useFriendsStore.setState({
      friends: ['alex', 'bo'].map((username) => ({ username, games: [game('5')], lastUpdated: 1, fetchStatus: 'idle' as const })),
    });
    await saveFriendCollection('alex', [game('5')], true);
    await saveFriendCollection('bo', [game('5')], true);
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValueOnce(bgg.promise as never);

    const refresh = useFriendsStore.getState().syncAllFriends(true);
    await flush();
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
    await deleteAllMyData();
    bgg.resolve([colItem('5'), colItem('6')]);
    await refresh;
    await flush();

    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
    expect(useFriendsStore.getState().friends).toEqual([]);
    expect(await appKeys()).toEqual([]);
  });

  it('a refresh after the wipe does not join the old one', async () => {
    useFriendsStore.setState({
      friends: [{ username: 'alex', games: [], lastUpdated: 1, fetchStatus: 'idle' }],
    });
    const old = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValueOnce(old.promise as never);
    const oldRefresh = useFriendsStore.getState().syncAllFriends(true);
    await flush();
    await deleteAllMyData();

    // A friend added after the wipe: the old refresh never heard of them.
    useFriendsStore.setState({
      friends: [{ username: 'cy', games: [], lastUpdated: null, fetchStatus: 'idle' }],
    });
    mocked.fetchCollection.mockResolvedValueOnce([colItem('7')]);
    mocked.fetchThingDetails.mockResolvedValueOnce([thingItem('7')] as never);
    await useFriendsStore.getState().syncAllFriends(true);
    expect(mocked.fetchCollection.mock.calls.map((c) => c[0])).toEqual(['alex', 'cy']);
    expect(useFriendsStore.getState().friends[0].games.map((g) => g.bggId)).toEqual(['7']);

    old.resolve([]);
    await oldRefresh;
    await flush();
    expect(useFriendsStore.getState().friends.map((f) => f.username)).toEqual(['cy']);
  });
});

describe('the shared BGG queue and a wipe', () => {
  it("a collection sync from before the wipe stops asking BGG for details", async () => {
    await useSettingsStore.getState().setBggUsername('sam');
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    const details = deferred<never>();
    mocked.fetchThingDetails.mockReturnValueOnce(details.promise);
    const sync = useCollectionStore.getState().syncCollection('sam', true);
    await flush();
    expect(mocked.fetchThingDetails).toHaveBeenCalledTimes(1);
    const { isCancelled } = mocked.fetchThingDetails.mock.calls[0][2]!;
    expect(isCancelled!()).toBe(false);
    await deleteAllMyData();
    expect(isCancelled!()).toBe(true);
    details.resolve([] as never);
    await sync;
  });

  it('a friend sync from before the wipe stops asking BGG for details', async () => {
    useFriendsStore.setState({
      friends: [{ username: 'alex', games: [], lastUpdated: 1, fetchStatus: 'idle' }],
    });
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    const details = deferred<never>();
    mocked.fetchThingDetails.mockReturnValueOnce(details.promise);
    const sync = useFriendsStore.getState().syncFriend('alex', true);
    await flush();
    const { isCancelled } = mocked.fetchThingDetails.mock.calls[0][2]!;
    expect(isCancelled!()).toBe(false);
    await deleteAllMyData();
    expect(isCancelled!()).toBe(true);
    details.resolve([] as never);
    await sync;
  });
});
