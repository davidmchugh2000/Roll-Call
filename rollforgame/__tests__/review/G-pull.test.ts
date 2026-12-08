/** Review G: pull to refresh on Friends, and price memory vs Delete all my data. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useFriendsStore } from '@/stores/friendsStore';
import { resetPriceMemoryCache, rememberPrice, PRICE_MEMORY_KEY } from '@/services/priceMemory';
import { colItem, thingItem } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: jest.fn(), fetchExpansions: jest.fn(), fetchThingDetails: jest.fn(),
}));
const mocked = api as jest.Mocked<typeof api>;
const initial = useFriendsStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useFriendsStore.setState(initial, true);
  mocked.fetchCollection.mockResolvedValue([colItem('1')]);
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
  await useFriendsStore.getState().addFriend('bob');
  jest.clearAllMocks();
});

describe('G friends pull', () => {
  it('rapid repeated forced pulls share one run (one fetch per friend)', async () => {
    const s = useFriendsStore.getState();
    await Promise.all([s.syncAllFriends(true), s.syncAllFriends(true), s.syncAllFriends(true)]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
  });
  it('a pull while the per-friend Sync runs does not double-fetch that friend', async () => {
    const s = useFriendsStore.getState();
    await Promise.all([s.syncFriend('bob', true), s.syncAllFriends(true)]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
  });
  it('a pull while the background (non-forced) refresh runs still forces the sync', async () => {
    const s = useFriendsStore.getState();
    const bg = s.syncAllFriends(); // fresh friend: background run skips everyone
    const pull = s.syncAllFriends(true);
    await Promise.all([bg, pull]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
  });
});

describe('G price memory vs Delete all my data', () => {
  it('a rememberPrice that was already running when the cache is reset does not recreate the key', async () => {
    await rememberPrice('1', { currency: 'USD', destination: 'US', mode: 'withShipping', localOnly: true }, 30, 1000);
    const p = rememberPrice('2', { currency: 'USD', destination: 'US', mode: 'withShipping', localOnly: true }, 30, 1000);
    // Delete all my data: reset + remove, while the write is in flight
    resetPriceMemoryCache();
    await AsyncStorage.multiRemove(['@rfg/priceMemory']);
    await p;
    await new Promise((r) => setTimeout(r, 10));
    expect(await AsyncStorage.getItem(PRICE_MEMORY_KEY)).toBeNull();
  });
});
