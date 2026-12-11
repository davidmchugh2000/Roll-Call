import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useFriendsStore } from '@/stores/friendsStore';
import { saveFriendCollection } from '@/services/cache';
import { colItem, thingItem, game } from '../helpers/fixtures';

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
const initial = useFriendsStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useFriendsStore.setState(initial, true);
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchCollection.mockResolvedValue([colItem('5')]);
  mocked.fetchThingDetails.mockResolvedValue([thingItem('5')]);
});

async function savedNames() {
  const raw = await AsyncStorage.getItem('@rfg/friends');
  try { return (JSON.parse(raw ?? '[]') as { username: string }[]).map((f) => f.username); } catch { return ['<corrupt>']; }
}

// Adapted after review (stale, behaviour intentionally changed in 3c2c790): a
// corrupt @rfg/friends no longer makes loadFriends throw. It loads as no
// friends and the raw text is kept in @rfg/friends.corrupt for recovery.
test('F1 corrupt @rfg/friends: loadFriends resolves with no friends and keeps a .corrupt copy', async () => {
  await AsyncStorage.setItem('@rfg/friends', '[{"username":"amy","enabled":tr');
  await expect(useFriendsStore.getState().loadFriends()).resolves.toBeUndefined();
  expect(useFriendsStore.getState().friends).toEqual([]);
  expect(await AsyncStorage.getItem('@rfg/friends.corrupt')).toBe('[{"username":"amy","enabled":tr');
});

// Adapted after review (same reason as F1): the unparseable list is still
// replaced by the next add, but its text survives in @rfg/friends.corrupt.
// A storage read error (not a damaged value) no longer overwrites: see
// __tests__/friendsStore.test.ts "review M7".
test('F2 corrupt @rfg/friends then add a friend: the new list is saved and the original text is kept', async () => {
  await AsyncStorage.setItem('@rfg/friends', '[{"username":"amy","enabled":tr');
  await useFriendsStore.getState().loadFriends().catch(() => {});
  await useFriendsStore.getState().addFriend('zed');
  expect(await savedNames()).toEqual(['zed']);
  expect(await AsyncStorage.getItem('@rfg/friends.corrupt')).toBe('[{"username":"amy","enabled":tr');
});

test('F3 one friend with a corrupt collection manifest: whole friends list fails to load, next add drops the others', async () => {
  await AsyncStorage.setItem('@rfg/friends', JSON.stringify([{ username: 'amy', enabled: true }, { username: 'bob', enabled: true }]));
  await saveFriendCollection('amy', [game('1')]);
  await saveFriendCollection('bob', [game('2')]);
  const metaKey = (await AsyncStorage.getAllKeys()).find((k) => k.includes('friend/bob') && k.endsWith('meta'))!;
  await AsyncStorage.setItem(metaKey, '{"chunks":');
  await useFriendsStore.getState().loadFriends().catch(() => {});
  const loaded = useFriendsStore.getState().friends.map((f) => f.username);
  await useFriendsStore.getState().addFriend('zed');
  // Expected (good behaviour): amy and bob keep their place in the list.
  expect({ loaded, saved: await savedNames() }).toEqual({ loaded: ['amy', 'bob'], saved: ['amy', 'bob', 'zed'] });
});
