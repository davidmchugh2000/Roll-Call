// Adapted after review (stale, not a bug): FriendEntry no longer has an `enabled`
// flag (dropped in 3c2c790), so it is left out of the test friends below.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useFilterStore } from '@/stores/filterStore';
import { collectionEntryFor, ownersLine, friendsOwning } from '@/services/ownership';
import { buildSearchIndex, searchIndex, BASE_MATCH_RANK_PENALTY } from '@/services/search';
import { buildCollection } from '@/services/collectionMerge';
import { hitSlopFor } from '@/components/IconButton';
import { game } from '../helpers/fixtures';

const collInit = useCollectionStore.getState();
const friendsInit = useFriendsStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  useCollectionStore.setState(collInit, true);
  useFriendsStore.setState(friendsInit, true);
  useFilterStore.getState().resetFilters();
});

describe('C: Add to my collection', () => {
  it('persists like a manual add, survives a sync rebuild, is undoable and idempotent', async () => {
    const s = useCollectionStore.getState();
    const entry = collectionEntryFor('42', { name: 'Foo', year: 2020 });
    await s.addGame(entry);
    await s.addGame(entry);
    expect(useCollectionStore.getState().games.filter((g) => g.bggId === '42')).toHaveLength(1);
    expect((await AsyncStorage.getAllKeys()).length).toBeGreaterThan(0);
    // a sync that does not know the game keeps it
    const rebuilt = buildCollection([game('1')], {
      enabledStates: {}, blacklistedIds: [], removedIds: [], manualAdds: useCollectionStore.getState().manualAdds,
    });
    expect(rebuilt.map((g) => g.bggId).sort()).toEqual(['1', '42']);
    await useCollectionStore.getState().removeGame('42');
    expect(useCollectionStore.getState().games.find((g) => g.bggId === '42')).toBeUndefined();
    expect(useCollectionStore.getState().manualAdds['42']).toBeUndefined();
  });

  it('entry added with no details has 0 players: it never matches a player-count filter (until a sync fills it, which never happens for non-owned games)', () => {
    const e = collectionEntryFor('42', { name: 'Foo' });
    expect(e.minPlayers).toBe(0);
    expect(e.maxPlayers).toBe(0);
    expect(e.playerPollData).toEqual([]);
  });

  it('friend copy is stripped of friend fields', () => {
    const e = collectionEntryFor('7', { friendGame: game('7', { source: 'friend', friendUsername: 'bob', enabled: false }) });
    expect(e.source).toBe('own');
    expect(e.friendUsername).toBeUndefined();
    expect(e.enabled).toBe(true);
  });

  it('owners line', () => {
    expect(ownersLine([], true)).toBeNull();
    expect(ownersLine(['a', 'b', 'c', 'd', 'e'], false)).toBe('Owned by a, b, c and 2 more');
    expect(friendsOwning([{ username: 'a', games: [game('1')] }, { username: 'b', games: [] }], '1')).toEqual(['a']);
  });
});

describe('C: stale Who is playing after a friend is removed', () => {
  it('removing a friend leaves them in playingFriends and keeps the derived Players count', async () => {
    useFriendsStore.setState({
      friends: [
        { username: 'a', games: [], lastUpdated: null, fetchStatus: 'idle' },
        { username: 'b', games: [], lastUpdated: null, fetchStatus: 'idle' },
      ],
    });
    useFilterStore.getState().togglePlaying('a', ['a', 'b']);
    useFilterStore.getState().togglePlaying('b', ['a', 'b']);
    expect(useFilterStore.getState().playerCount).toBe(3);
    await useFriendsStore.getState().removeFriend('a');
    // BUG: nothing prunes the filter store: 'a' stays picked and Players stays 3 although only you + b can play now.
    expect(useFilterStore.getState().playingFriends).not.toContain('a');
    expect(useFilterStore.getState().playerCount).toBe(2);
  });
});

describe('C: search ranking tweak', () => {
  const rows = [
    { id: '1', name: 'Catan', year: 1995, rank: 300 },
    { id: '2', name: 'Catan: Seafarers', year: 1997, rank: 60 },
    { id: '3', name: 'Catan: Cities & Knights', year: 1998, rank: 900 },
    { id: '4', name: 'Twilight Imperium', year: 1997, rank: 6171 },
    { id: '5', name: 'Twilight Imperium: Fourth Edition', year: 2017, rank: 7 },
  ];
  const idx = buildSearchIndex(rows);
  it('exact title leads unless an edition is > penalty times better ranked', () => {
    // 60 * 4 < 300, so the better ranked "Catan: Seafarers" outranks the exact "Catan" (by design, see search.ts)
    expect(searchIndex(idx, 'catan')[0].id).toBe('2');
    expect(searchIndex(idx, 'catan').map((r) => r.id).slice(0, 2)).toEqual(['2', '1']);
  });
  it('exact title "catan" stays first when expansion is 4x+ better ranked? documents the flip', () => {
    // rank 60 * 4 = 240 < 300 -> Seafarers leads the exact "Catan".
    expect(BASE_MATCH_RANK_PENALTY).toBe(4);
    const close = buildSearchIndex([{ id: '1', name: 'Catan', year: 1995, rank: 300 }, { id: '2', name: 'Catan: Seafarers', year: 1997, rank: 100 }]);
    expect(searchIndex(close, 'catan')[0].name).toBe('Catan');
  });
  it('Twilight Imperium edition leads (intended)', () => {
    expect(searchIndex(idx, 'twilight imperium')[0].id).toBe('5');
  });
  it('typed full name of the edition is still exact first', () => {
    expect(searchIndex(idx, 'twilight imperium: fourth edition')[0].id).toBe('5');
  });
});

describe('C: touch targets', () => {
  it('IconButton hitSlop reaches 44 for small sizes', () => {
    for (const size of [16, 20, 24, 28, 44, 60]) {
      const h = hitSlopFor(size);
      expect(size + h.left! + h.right!).toBeGreaterThanOrEqual(44);
      expect(size + h.top! + h.bottom!).toBeGreaterThanOrEqual(44);
    }
  });
});
