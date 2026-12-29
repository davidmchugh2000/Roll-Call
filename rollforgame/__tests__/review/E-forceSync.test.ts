// Adapted after review (stale, not a bug): FriendEntry no longer has an `enabled`
// flag (dropped in 3c2c790), so it is left out of the test friends below.
/**
 * Review (E): Settings "Force sync" = syncCollection(username, true). What it
 * does to the user's data when BGG fails or answers oddly.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import {
  saveCollection,
  loadCollection,
  loadEnabledStates,
  loadManualAdds,
  loadRemovedIds,
  saveRemovedIds,
  loadBlacklist,
  loadGamePrefs,
  saveFriendCollection,
  loadFriendCollection,
} from '@/services/cache';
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
const USER = 'alice';
const initial = useCollectionStore.getState();
const friendsInitial = useFriendsStore.getState();

const ids = () => useCollectionStore.getState().games.map((g) => g.bggId).sort();

async function setUpUserData() {
  await saveCollection(USER, [game('1'), game('2'), game('3'), game('10', { isExpansion: true, parentGameId: '1' })]);
  await saveRemovedIds(['2'], USER);
  await useCollectionStore.getState().loadFromCache(USER);
  const s = useCollectionStore.getState();
  await s.toggleGame('1'); // 1 off
  await s.addGame(game('99', { title: 'Hand added' }));
  await s.blacklistGame('3');
  await s.setGamePref('1', { preferredPlayerCounts: [3] });
}

async function expectUserDataIntact() {
  expect(ids()).toEqual(['1', '10', '99']);
  expect((await loadEnabledStates())['1']).toBe(false);
  // Adapted with the M2 fix: hand-added and removed games are now kept per
  // BGG username, so they are read for USER.
  expect(Object.keys(await loadManualAdds(USER))).toEqual(['99']);
  expect(await loadRemovedIds(USER)).toEqual(['2']);
  expect(await loadBlacklist()).toEqual(['3']);
  expect((await loadGamePrefs())['1']).toEqual({ preferredPlayerCounts: [3] });
  expect((await loadCollection(USER))?.map((g) => g.bggId).sort()).toEqual(['1', '10', '2', '3']);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useCollectionStore.setState(initial, true);
  useFriendsStore.setState(friendsInitial, true);
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockResolvedValue([]);
  await setUpUserData();
});

describe('E: Force sync keeps the user data', () => {
  it.each([
    ['401', new Error('BGG returned 401')],
    ['429', new Error('BGG rate limit hit (429)')],
    ['network', new TypeError('Network request failed')],
  ])('collection request fails with %s', async (_n, err) => {
    mocked.fetchCollection.mockRejectedValue(err);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('error');
    await expectUserDataIntact();
  });

  it('expansions request fails (base ok)', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchExpansions.mockRejectedValue(new Error('BGG rate limit hit (429)'));
    await useCollectionStore.getState().syncCollection(USER, true);
    await expectUserDataIntact();
  });

  it('BGG answers with an empty list (base and expansions)', async () => {
    mocked.fetchCollection.mockResolvedValue([]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('error');
    await expectUserDataIntact();
  });

  it('/thing fails completely: details fall back to saved ones', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchExpansions.mockResolvedValue([colItem('10', { subtype: 'boardgameexpansion' })]);
    mocked.fetchThingDetails.mockResolvedValue([]);
    await useCollectionStore.getState().syncCollection(USER, true);
    await expectUserDataIntact();
  });

  // Failed at review (H1, fixed in 67c622a): the empty-response guard only fired when base AND
  // expansions are both empty. An empty base list with expansions present is
  // saved as the whole collection.
  it('partial answer: base list empty but expansions present keeps the base games', async () => {
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchExpansions.mockResolvedValue([colItem('10', { subtype: 'boardgameexpansion' })]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect((await loadCollection(USER))?.map((g) => g.bggId).sort()).toEqual(['1', '10', '2', '3']);
    expect(ids()).toEqual(['1', '10', '99']);
  });

  // Failed at review (H1, fixed in 67c622a): after such a partial
  // sync, any toggle rewrites @rfg/enabledStates from the games on screen, so
  // the "off" state of base games is lost; the next good sync turns them on.
  it('partial answer then a toggle then a good sync keeps game 1 off', async () => {
    mocked.fetchCollection.mockResolvedValueOnce([]);
    mocked.fetchExpansions.mockResolvedValueOnce([colItem('10', { subtype: 'boardgameexpansion' })]);
    await useCollectionStore.getState().syncCollection(USER, true);
    await useCollectionStore.getState().toggleGame('99');

    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchExpansions.mockResolvedValue([colItem('10', { subtype: 'boardgameexpansion' })]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2'), thingItem('3'), thingItem('10')]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });

  it('does not sync friends, and leaves their data and removed games alone', async () => {
    const sam = [game('50', { source: 'friend', friendUsername: 'sam' })];
    await saveFriendCollection('sam', sam);
    useFriendsStore.setState({
      friends: [{ username: 'sam', games: sam, lastUpdated: 1, fetchStatus: 'idle' }],
      removedFriendGames: { sam: [game('51', { source: 'friend', friendUsername: 'sam' })] },
    });
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(mocked.fetchCollection.mock.calls.map((c) => c[0])).toEqual([USER]);
    expect((await loadFriendCollection('sam'))?.map((g) => g.bggId)).toEqual(['50']);
    expect(useFriendsStore.getState().removedFriendGames.sam.map((g) => g.bggId)).toEqual(['51']);
  });

  // Failed at review (L3, fixed): a forced sync that started while a background,
  // non-forced sync was still checking staleness joined that one and returned
  // without downloading anything.
  it('a Force sync right after a background (fresh-cache) sync check still downloads', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    const bg = useCollectionStore.getState().syncCollection(USER); // cache is fresh: no download
    const forced = useCollectionStore.getState().syncCollection(USER, true);
    await Promise.all([bg, forced]);
    expect(mocked.fetchCollection).toHaveBeenCalled();
  });
});
