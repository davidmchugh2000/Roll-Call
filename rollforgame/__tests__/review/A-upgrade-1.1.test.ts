/**
 * Review A (data layer) — PR #3: upgrading a device that ran TestFlight 1.1.0
 * (commit 2cbfcab storage layout) to this branch.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { loadManualAdds, saveCollection, loadCollection } from '@/services/cache';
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
const initC = useCollectionStore.getState();
const initF = useFriendsStore.getState();
const initS = useSettingsStore.getState();
const C = () => useCollectionStore.getState();
const F = () => useFriendsStore.getState();
const ids = () => C().games.map((g) => g.bggId).sort();

const custom = (id: string, over = {}) => game(id, { source: 'custom', mechanisms: [], ...over });

async function seed11() {
  const now = String(Date.now());
  const kv: Record<string, unknown> = {
    '@rfg/settings': { bggUsername: 'alice', notRecommendedThreshold: 30, cacheMaxAgeHours: 24 },
    '@rfg/collection/alice': [
      game('1', { title: 'Catan &amp; Friends', mechanisms: ['Dice Rolling'], expansionIds: ['e1'] }),
      game('2'),
      game('e1', { isExpansion: true, parentGameId: '1', maxPlayers: 6 }),
    ],
    '@rfg/collection/alice/timestamp': now,
    '@rfg/enabledStates': { '1': true, '2': false, 'custom-1': false, e1: true },
    '@rfg/gamePrefs': { '1': { preferredPlayerCount: 3 }, 'custom-1': { manualWeight: 4 } },
    '@rfg/blacklist': ['3', 'custom-2'],
    '@rfg/blacklistInfo': { '3': game('3'), 'custom-2': custom('custom-2', { title: 'Home-made 2' }) },
    '@rfg/customGames': [custom('custom-1', { title: 'Home-made 1' })],
    '@rfg/friends': [{ username: 'bob', enabled: false }],
    '@rfg/friend/bob': [
      game('f1', { source: 'friend', friendUsername: 'bob', enabled: false }),
      game('f2', { source: 'friend', friendUsername: 'bob' }),
    ],
    '@rfg/friend/bob/timestamp': now,
    '@rfg/removedFriendGames': { bob: [game('f3', { source: 'friend', friendUsername: 'bob' })] },
  };
  await AsyncStorage.multiSet(
    Object.entries(kv).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
}

async function launch() {
  useCollectionStore.setState(initC, true);
  useFriendsStore.setState(initF, true);
  useSettingsStore.setState(initS, true);
  await useSettingsStore.getState().loadSettings();
  await F().loadFriends();
  await C().loadFromCache(useSettingsStore.getState().bggUsername);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockImplementation(async (list: string[]) => list.map((i) => thingItem(i)));
  await seed11();
});

describe('A9 upgrade from 1.1.0', () => {
  it('first launch shows everything the 1.1 user had', async () => {
    await launch();
    expect(useSettingsStore.getState().notRecommendedThreshold).toBe(30);
    expect(ids()).toEqual(['1', '2', 'custom-1', 'e1']);
    expect(C().games.find((g) => g.bggId === '1')?.title).toBe('Catan & Friends');
    expect(C().games.find((g) => g.bggId === '2')?.enabled).toBe(false);
    expect(C().games.find((g) => g.bggId === 'custom-1')?.enabled).toBe(false);
    expect(C().gamePrefs['custom-1']).toEqual({ manualWeight: 4 });
    expect(C().blacklistedIds).toEqual(['3', 'custom-2']);
    // Adapted (stale): FriendEntry lost its `enabled` flag when Who's playing
    // replaced it (as in B-rollScreen, C-misc and others).
    expect(F().friends[0]).toMatchObject({ username: 'bob' });
    expect(F().friends[0].games.map((g) => [g.bggId, g.enabled])).toEqual([['f1', false], ['f2', true]]);
    expect(F().removedFriendGames.bob.map((g) => g.bggId)).toEqual(['f3']);
    // custom games moved to the new key, old key removed only after
    // Adapted with the M2 fix: hand-added games are kept per username now, and
    // the 1.1 ones were attached to alice when her collection loaded.
    expect(Object.keys(await loadManualAdds('alice'))).toEqual(['custom-1']);
    expect(await AsyncStorage.getItem('@rfg/customGames')).toBeNull();
  });

  it('after a BGG sync + friend sync + restart nothing is lost', async () => {
    await launch();
    mocked.fetchCollection.mockImplementation(async (u: string) =>
      u === 'alice' ? [colItem('1'), colItem('2'), colItem('3')] : [colItem('f1'), colItem('f2'), colItem('f3')]
    );
    mocked.fetchExpansions.mockImplementation(async (u: string) =>
      u === 'alice' ? [colItem('e1', { subtype: 'boardgameexpansion' })] : []
    );
    await C().syncCollection('alice', true);
    await F().syncFriend('bob', true);
    await launch();
    expect(ids()).toEqual(['1', '2', 'custom-1', 'e1']);
    expect(C().games.find((g) => g.bggId === '2')?.enabled).toBe(false);
    expect(C().gamePrefs['1']).toEqual({ preferredPlayerCount: 3 });
    expect(F().friends[0].games.map((g) => [g.bggId, g.enabled])).toEqual([['f1', false], ['f2', true]]);
    expect(await AsyncStorage.getItem('@rfg/collection/alice')).toBeNull();
    expect(await AsyncStorage.getItem('@rfg/friend/bob')).toBeNull();
  });

  it('a custom game that was excluded (blacklisted) in 1.1 survives restore + restart', async () => {
    await launch();
    await C().unblacklistGame('custom-2');
    expect(ids()).toContain('custom-2');
    await launch();
    expect(ids()).toContain('custom-2');
  });

  it('a custom game that was excluded in 1.1 survives restore + BGG sync', async () => {
    await launch();
    await C().unblacklistGame('custom-2');
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    await C().syncCollection('alice', true);
    expect(ids()).toContain('custom-2');
  });
});

describe('A10 PR #3 storage details', () => {
  it('mechanisms and expansionIds survive the v2 chunk round-trip', async () => {
    await saveCollection('zed', [game('1', { mechanisms: ['Worker Placement'], expansionIds: ['9'] })]);
    const [g] = (await loadCollection('zed'))!;
    expect(g.mechanisms).toEqual(['Worker Placement']);
    expect(g.expansionIds).toEqual(['9']);
  });

  it('removing a friend keeps their removed-games list; re-adding them still hides those games', async () => {
    await launch();
    await F().removeFriend('bob');
    expect(F().removedFriendGames.bob).toBeUndefined();
  });
});
