import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useFriendsStore, FRIEND_SYNC_GAP_MS, AUTO_REFRESH_RETRY_MS } from '@/stores/friendsStore';
import { loadFriendCollection, saveFriendCollection } from '@/services/cache';
import { colItem, thingItem, game } from './helpers/fixtures';
import { resetSyncAnswerChecks } from '@/services/collectionMerge';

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
const BOB = 'bob';
const initialState = useFriendsStore.getState();

const gameIds = () =>
  useFriendsStore.getState().friends.find((f) => f.username === BOB)?.games.map((g) => g.bggId);

async function restart() {
  useFriendsStore.setState(initialState, true);
  await useFriendsStore.getState().loadFriends();
}

function bggHas(...ids: string[]) {
  mocked.fetchCollection.mockResolvedValue(ids.map((id) => colItem(id)));
  mocked.fetchThingDetails.mockResolvedValue(ids.map((id) => thingItem(id)));
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useFriendsStore.setState(initialState, true);
  mocked.fetchExpansions.mockResolvedValue([]);
});

describe('friend game removal (v1.1)', () => {
  beforeEach(async () => {
    bggHas('1', '2', '3');
    await useFriendsStore.getState().addFriend(BOB);
  });

  it('keeps a removed game hidden after a restart and a sync', async () => {
    await useFriendsStore.getState().removeFriendGame(BOB, '2');
    await restart();
    expect(gameIds()).toEqual(['1', '3']);
    expect(useFriendsStore.getState().removedFriendGames[BOB].map((g) => g.bggId)).toEqual(['2']);

    await useFriendsStore.getState().syncFriend(BOB, true);
    expect(gameIds()).toEqual(['1', '3']);
    expect((await loadFriendCollection(BOB))?.map((g) => g.bggId)).toEqual(['1', '3']);
  });

  it('restores a removed game without a network call', async () => {
    await useFriendsStore.getState().removeFriendGame(BOB, '2');
    mocked.fetchCollection.mockClear();
    await useFriendsStore.getState().restoreFriendGame(BOB, '2');
    expect(mocked.fetchCollection).not.toHaveBeenCalled();
    expect(gameIds()?.sort()).toEqual(['1', '2', '3']);
    await restart();
    expect(gameIds()?.sort()).toEqual(['1', '2', '3']);
    expect(useFriendsStore.getState().removedFriendGames[BOB]).toEqual([]);
  });

  it('keeps removals and toggles made while a sync is running', async () => {
    let resolve!: (v: ReturnType<typeof colItem>[]) => void;
    mocked.fetchCollection.mockReturnValue(new Promise((r) => (resolve = r)));
    const sync = useFriendsStore.getState().syncFriend(BOB, true);
    await useFriendsStore.getState().removeFriendGame(BOB, '2');
    await useFriendsStore.getState().toggleFriendGame(BOB, '3');
    resolve([colItem('1'), colItem('2'), colItem('3')]);
    await sync;

    const games = useFriendsStore.getState().friends[0].games;
    expect(games.map((g) => g.bggId)).toEqual(['1', '3']);
    expect(games.find((g) => g.bggId === '3')?.enabled).toBe(false);
  });

  it('keeps saved games when BGG returns an empty collection', async () => {
    mocked.fetchCollection.mockResolvedValue([]);
    await expect(useFriendsStore.getState().syncFriend(BOB, true)).rejects.toThrow(/empty/);
    expect(gameIds()).toEqual(['1', '2', '3']);
  });
});

describe('addFriend / removeFriend', () => {
  it('rolls back when the first sync fails', async () => {
    mocked.fetchCollection.mockRejectedValue(new Error('BGG error: Invalid username specified'));
    await expect(useFriendsStore.getState().addFriend('nobody')).rejects.toThrow(/Invalid username/);
    expect(useFriendsStore.getState().friends).toEqual([]);
    await restart();
    expect(useFriendsStore.getState().friends).toEqual([]);
  });

  it('clears stored games when a friend is removed', async () => {
    await saveFriendCollection(BOB, [game('1', { source: 'friend' })]);
    bggHas('1');
    await useFriendsStore.getState().addFriend(BOB);
    await useFriendsStore.getState().removeFriend(BOB);
    expect(await loadFriendCollection(BOB)).toBeNull();
  });

  it('forgets their removed games, so adding them again shows every game (review L5)', async () => {
    bggHas('1', '2');
    await useFriendsStore.getState().addFriend(BOB);
    await useFriendsStore.getState().removeFriendGame(BOB, '2');
    await useFriendsStore.getState().removeFriend(BOB);
    expect(useFriendsStore.getState().removedFriendGames[BOB]).toBeUndefined();
    await restart();
    expect(useFriendsStore.getState().removedFriendGames[BOB]).toBeUndefined();
    await useFriendsStore.getState().addFriend(BOB);
    expect(gameIds()!.sort()).toEqual(['1', '2']);
  });
});

describe('staying fresh (Q4)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const age = (user: string, ms: number) =>
    AsyncStorage.setItem(`@rfg/friend/${user}/timestamp`, String(Date.now() - ms));
  const synced = () => mocked.fetchCollection.mock.calls.map((c) => c[0]);
  let timeoutSpy: jest.SpyInstance;

  beforeEach(async () => {
    bggHas('1', '2');
    await useFriendsStore.getState().addFriend(BOB);
    await useFriendsStore.getState().addFriend('cat');
    await useFriendsStore.getState().addFriend('dan');
    mocked.fetchCollection.mockClear();
    // Run the pause between friends at once, but record it.
    timeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn();
      return 0;
    }) as never);
  });

  afterEach(() => timeoutSpy.mockRestore());

  it('keeps lastUpdated across a restart', async () => {
    const before = useFriendsStore.getState().friends.find((f) => f.username === BOB)!.lastUpdated;
    expect(before).not.toBeNull();
    await restart();
    const after = useFriendsStore.getState().friends.find((f) => f.username === BOB)!.lastUpdated;
    expect(after).not.toBeNull();
    expect(Math.abs(after! - before!)).toBeLessThan(1000);
  });

  it('syncs only stale friends, one at a time with a pause, and carries on after an error', async () => {
    await age(BOB, DAY + 1000);
    await age('dan', DAY + 1000);
    mocked.fetchCollection.mockImplementation(async (user: string) => {
      if (user === BOB) throw new Error('BGG down');
      return [colItem('1')];
    });
    await useFriendsStore.getState().syncAllFriends();
    expect(synced()).toEqual([BOB, 'dan']);
    expect(timeoutSpy.mock.calls.filter((c) => c[1] === FRIEND_SYNC_GAP_MS)).toHaveLength(1);
    const status = Object.fromEntries(useFriendsStore.getState().friends.map((f) => [f.username, f.fetchStatus]));
    expect(status).toEqual({ [BOB]: 'error', cat: 'success', dan: 'success' });
  });

  it('syncs every friend, fresh or not, when forced (pull to refresh)', async () => {
    await useFriendsStore.getState().syncAllFriends(true);
    expect(synced()).toEqual([BOB, 'cat', 'dan']);
  });

  it('joins a running refresh and waits before retrying', async () => {
    await age(BOB, DAY + 1000);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 10 * DAY);
    const store = useFriendsStore.getState();
    await Promise.all([store.refreshStaleFriends(), store.refreshStaleFriends()]);
    expect(synced()).toEqual([BOB, 'cat', 'dan']);

    // Half an hour later BOB is stale again (say his saved data was
    // incomplete), but the last automatic try was too recent.
    clock.mockReturnValue(now + 10 * DAY + 30 * 60 * 1000);
    await age(BOB, DAY + 1000);
    mocked.fetchCollection.mockClear();
    await store.refreshStaleFriends();
    expect(synced()).toEqual([]);

    clock.mockReturnValue(now + 10 * DAY + AUTO_REFRESH_RETRY_MS + 1);
    await store.refreshStaleFriends();
    expect(synced()).toEqual([BOB]);
    clock.mockRestore();
  });
});

describe('one damaged friend never empties the list (review M7)', () => {
  const names = () => useFriendsStore.getState().friends.map((f) => f.username);
  const saved = async () => JSON.parse((await AsyncStorage.getItem('@rfg/friends'))!).map((f: { username: string }) => f.username);
  const getItem = AsyncStorage.getItem as unknown as jest.Mock;
  let warn: jest.SpyInstance;
  beforeEach(async () => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await AsyncStorage.setItem('@rfg/friends', JSON.stringify([{ username: 'amy' }, { username: BOB }]));
    await saveFriendCollection('amy', [game('1')]);
    await saveFriendCollection(BOB, [game('2')]);
  });
  afterEach(() => warn.mockRestore());

  it('a friend whose saved games fail to load stays in the list with an error', async () => {
    const original = getItem.getMockImplementation()!;
    getItem.mockImplementation((key: string) =>
      key.includes('friend/bob') ? Promise.reject(new Error('disk')) : original(key)
    );
    try {
      await restart();
    } finally {
      getItem.mockImplementation(original);
    }
    expect(names()).toEqual(['amy', BOB]);
    expect(useFriendsStore.getState().friends[0].games.map((g) => g.bggId)).toEqual(['1']);
    expect(useFriendsStore.getState().friends[1].fetchStatus).toBe('error');
  });

  it('a failed read of the list is retried before an add, so the add keeps the others', async () => {
    const original = getItem.getMockImplementation()!;
    getItem.mockImplementationOnce(() => Promise.reject(new Error('disk')));
    await restart();
    getItem.mockImplementation(original);
    expect(names()).toEqual([]);
    bggHas('5');
    await useFriendsStore.getState().addFriend('zed');
    expect(names()).toEqual(['amy', BOB, 'zed']);
    expect(await saved()).toEqual(['amy', BOB, 'zed']);
  });

  it('while the list stays unreadable, nothing is written over it', async () => {
    const original = getItem.getMockImplementation()!;
    getItem.mockImplementation((key: string) =>
      key === '@rfg/friends' ? Promise.reject(new Error('disk')) : original(key)
    );
    try {
      await restart();
      bggHas('5');
      await useFriendsStore.getState().addFriend('zed');
    } finally {
      getItem.mockImplementation(original);
    }
    expect(await saved()).toEqual(['amy', BOB]);
  });
});

describe('setAllFriendGamesEnabled with shown ids (review L23)', () => {
  it('switches only the listed games and saves them', async () => {
    const games = ['1', '2', '3'].map((id) => game(id, { source: 'friend', friendUsername: 'sam' }));
    useFriendsStore.setState({ friends: [{ username: 'sam', games, lastUpdated: 1, fetchStatus: 'idle' }] });
    await useFriendsStore.getState().setAllFriendGamesEnabled('sam', false, ['2']);
    const on = (gs: { bggId: string; enabled: boolean }[]) => gs.map((g) => [g.bggId, g.enabled]);
    expect(on(useFriendsStore.getState().friends[0].games)).toEqual([['1', true], ['2', false], ['3', true]]);
    expect(on((await loadFriendCollection('sam'))!)).toEqual([['1', true], ['2', false], ['3', true]]);
  });
});

describe('overlapping syncs (review M23)', () => {
  beforeEach(async () => {
    bggHas('1');
    await useFriendsStore.getState().addFriend(BOB);
    jest.clearAllMocks();
  });

  it('two Syncs of one friend at once download once; a later Sync downloads again', async () => {
    const s = useFriendsStore.getState();
    await Promise.all([s.syncFriend(BOB, true), s.syncFriend(BOB, true)]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
    await s.syncFriend(BOB, true);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(2);
  });

  it('a failed download is reported to every caller that joined it, and the next Sync tries again', async () => {
    mocked.fetchCollection.mockRejectedValueOnce(new Error('down'));
    const s = useFriendsStore.getState();
    const results = await Promise.allSettled([s.syncFriend(BOB, true), s.syncFriend(BOB, true)]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
    await s.syncFriend(BOB, true);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(2);
  });

  it('a non-forced call during a forced run joins it', async () => {
    const s = useFriendsStore.getState();
    await Promise.all([s.syncAllFriends(true), s.syncAllFriends()]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
  });
});

describe('a friend who really removed all expansions (H1 follow-up)', () => {
  it('the second empty expansion answer in a row is accepted', async () => {
    resetSyncAnswerChecks();
    const saved = [game('1', { source: 'friend', friendUsername: BOB }), game('10', { source: 'friend', friendUsername: BOB, isExpansion: true })];
    await saveFriendCollection(BOB, saved);
    useFriendsStore.setState({ friends: [{ username: BOB, games: saved, lastUpdated: 1, fetchStatus: 'idle' }] });
    bggHas('1');
    await expect(useFriendsStore.getState().syncFriend(BOB, true)).rejects.toThrow('sync again to confirm');
    expect((await loadFriendCollection(BOB))?.map((g) => g.bggId)).toEqual(['1', '10']);
    await useFriendsStore.getState().syncFriend(BOB, true);
    expect((await loadFriendCollection(BOB))?.map((g) => g.bggId)).toEqual(['1']);
  });
});
