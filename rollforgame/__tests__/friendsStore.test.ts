import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useFriendsStore } from '@/stores/friendsStore';
import { loadFriendCollection, saveFriendCollection } from '@/services/cache';
import { colItem, thingItem, game } from './helpers/fixtures';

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
});
