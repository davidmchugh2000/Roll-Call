/**
 * Review M3: Android caps an app's AsyncStorage at 6 MB. Collections are
 * stored compactly without descriptions, friends' collections share a size
 * budget, and a full phone never loses a download or the saved copy.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useFriendsStore } from '@/stores/friendsStore';
import { useCollectionStore } from '@/stores/collectionStore';
import {
  FRIEND_STORAGE_BUDGET,
  encodeChunks,
  isStorageFullError,
  loadCollection,
  loadFriendCollection,
  saveCollection,
  saveFriendCollection,
  StorageFullError,
} from '@/services/cache';
import { resetSyncAnswerChecks } from '@/services/collectionMerge';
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
const friendsInitial = useFriendsStore.getState();
const collectionInitial = useCollectionStore.getState();
const range = (n: number, prefix = '') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const realMultiSet = (AsyncStorage.multiSet as jest.Mock).getMockImplementation()!;

// Games big enough that a few thousand reach the budget.
const big = (id: string) =>
  game(id, {
    title: `A fairly typical board game title ${id}`,
    thumbnail: `https://cf.geekdo-images.com/abcdefghijklmnop__thumb/img/abcdefghijk=/fit-in/200x150/pic${id}.jpg`,
    image: `https://cf.geekdo-images.com/abcdefghijklmnop__original/img/abcdefghijk=/0x0/pic${id}.jpg`,
  });

beforeEach(async () => {
  (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);
  await AsyncStorage.clear();
  jest.clearAllMocks();
  resetSyncAnswerChecks();
  useFriendsStore.setState(friendsInitial, true);
  useCollectionStore.setState(collectionInitial, true);
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockImplementation(async (ids: string[]) => ids.map((i) => thingItem(i)));
});

it('recognises storage-full errors from Android and iOS', () => {
  expect(isStorageFullError(new Error('database or disk is full (code 13 SQLITE_FULL)'))).toBe(true);
  expect(isStorageFullError(new Error('NSFileWriteOutOfSpaceError: out of space'))).toBe(true);
  expect(isStorageFullError(new StorageFullError('x'))).toBe(true);
  expect(isStorageFullError(new Error('Network request failed'))).toBe(false);
});

it('a friend over the shared budget is not saved, and the saved copy is left alone', async () => {
  const perGame = encodeChunks([big('1')]).bytes;
  const fits = Math.floor(FRIEND_STORAGE_BUDGET / perGame);
  await saveCollection('me', range(Math.floor(fits * 0.6)).map(big));
  await saveFriendCollection('bob', [big('b1')]);
  await expect(saveFriendCollection('bob', range(Math.ceil(fits * 0.5), 'b').map(big))).rejects.toBeInstanceOf(StorageFullError);
  expect((await loadFriendCollection('bob'))!.map((g) => g.bggId)).toEqual(['b1']);
  // A small friend still fits.
  await expect(saveFriendCollection('sam', [big('s1')])).resolves.toBeUndefined();
});

it('a friend download that cannot be kept offline stays on screen with a note', async () => {
  mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
  (AsyncStorage.multiSet as jest.Mock).mockImplementation(async () => {
    throw new Error('database or disk is full');
  });
  await useFriendsStore.getState().addFriend('bob');
  const bob = useFriendsStore.getState().friends.find((f) => f.username === 'bob')!;
  expect(bob.games.map((g) => g.bggId)).toEqual(['1', '2']);
  expect(bob.fetchStatus).toBe('success');
  expect(bob.notSaved).toBe(true);
});

it('a full phone during your own sync keeps the saved copy, shows the download and says why', async () => {
  await saveCollection('me', [game('1')]);
  await useCollectionStore.getState().loadFromCache('me');
  (AsyncStorage.multiSet as jest.Mock).mockImplementation(async () => {
    throw new Error('database or disk is full');
  });
  mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
  await useCollectionStore.getState().syncCollection('me', true);
  (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);
  const s = useCollectionStore.getState();
  expect(s.games.map((g) => g.bggId).sort()).toEqual(['1', '2']);
  expect(s.fetchStatus).toBe('error');
  expect(s.errorMessage).toMatch(/storage .* full/);
  expect((await loadCollection('me'))!.map((g) => g.bggId)).toEqual(['1']);
});

it('5,000 compact games stay well under 6 MB', async () => {
  const { bytes, rows } = encodeChunks(range(5000).map((i) => big(String(100000 + Number(i)))));
  expect(bytes).toBeLessThan(3e6);
  expect(Math.max(...rows.map((r) => r.length))).toBeLessThan(2e5);
});
