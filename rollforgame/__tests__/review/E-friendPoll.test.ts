// Adapted after review (stale, not a bug): FriendEntry no longer has an `enabled`
// flag (dropped in 3c2c790), so it is left out of the test friends below.
/** Review (E): friend games now get the BGG "Not Recommended" poll check (4f20e09). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { buildRollPool } from '@/services/rollFilter';
import { useFriendsStore } from '@/stores/friendsStore';
import { loadFriendCollection, saveFriendCollection, isFriendCollectionStale } from '@/services/cache';
import { colItem, thingItem, game } from '../helpers/fixtures';
import type { GameEntry, PlayerPollEntry } from '@/types/bgg';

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

const ALL = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'] as const;
const opts = (playerCount: number | null, threshold: number | null = 40) => ({
  playerCount,
  complexityLabels: [...ALL],
  minTime: 0,
  maxTime: 240,
  notRecommendedThreshold: threshold,
  includeExpansions: false,
  mechanismFilter: [],
});
const poll = (n: string, best: number, rec: number, notRec: number): PlayerPollEntry => ({ numPlayers: n, best, recommended: rec, notRecommended: notRec });
const fg = (id: string, over: Partial<GameEntry> = {}) => game(id, { source: 'friend', friendUsername: 'sam', ...over });
const poolIds = (own: GameEntry[], friends: GameEntry[], o = opts(3)) => buildRollPool(own, friends, {}, o).map((g) => g.bggId);

describe('E: friend poll check in buildRollPool', () => {
  it('drops a friend game BGG voters call bad at this count (same as your own copy)', () => {
    const bad = [poll('3', 1, 2, 20)];
    expect(poolIds([], [fg('1', { playerPollData: bad })])).toEqual([]);
    expect(poolIds([game('1', { playerPollData: bad })], [])).toEqual([]);
  });
  it('keeps a friend game with no poll, an empty poll, or fewer than 10 votes', () => {
    expect(poolIds([], [fg('1', { playerPollData: [] }), fg('2', { playerPollData: [poll('3', 0, 0, 0)] }), fg('3', { playerPollData: [poll('3', 0, 1, 8)] })])).toEqual(['1', '2', '3']);
  });
  it('keeps a friend game when no poll row matches the count', () => {
    expect(poolIds([], [fg('1', { playerPollData: [poll('2', 0, 0, 30)] })])).toEqual(['1']);
  });
  it('the threshold null still skips the check, Any players skips it', () => {
    const bad = [poll('3', 1, 2, 20)];
    expect(poolIds([], [fg('1', { playerPollData: bad })], opts(3, null))).toEqual(['1']);
    expect(poolIds([], [fg('1', { playerPollData: bad })], opts(null))).toEqual(['1']);
  });
  it('a hand-set preferred count for the game still overrides the poll for a friend copy', () => {
    const bad = [poll('3', 1, 2, 20)];
    const pool = buildRollPool([], [fg('1', { playerPollData: bad })], { '1': { preferredPlayerCounts: [3] } }, opts(3));
    expect(pool.map((g) => g.bggId)).toEqual(['1']);
  });
});

describe('E: friend sync is unchanged by the poll check (no extra /thing calls, no fresh mark on partial data)', () => {
  const initial = useFriendsStore.getState();
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useFriendsStore.setState(initial, true);
    mocked.fetchExpansions.mockResolvedValue([]);
  });

  it('one /thing call per sync, partial details keep old poll and leave it stale', async () => {
    const saved = [fg('1', { playerPollData: [poll('3', 10, 5, 1)] }), fg('2', { playerPollData: [poll('3', 10, 5, 1)] })];
    await saveFriendCollection('sam', saved);
    useFriendsStore.setState({ friends: [{ username: 'sam', games: saved, lastUpdated: 1, fetchStatus: 'idle' }] });
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]); // 2 and 3 failed
    await useFriendsStore.getState().syncFriend('sam', true);
    expect(mocked.fetchThingDetails).toHaveBeenCalledTimes(1);
    const g = await loadFriendCollection('sam');
    expect(g?.find((x) => x.bggId === '2')?.playerPollData).toEqual([poll('3', 10, 5, 1)]);
    expect(await isFriendCollectionStale('sam')).toBe(true);
  });

  // Failed at review (H1, fixed in 67c622a): same gap as the own-collection guard.
  it('friend: empty base list with expansions present keeps the saved base games', async () => {
    const saved = [fg('1'), fg('2')];
    await saveFriendCollection('sam', saved);
    useFriendsStore.setState({ friends: [{ username: 'sam', games: saved, lastUpdated: 1, fetchStatus: 'idle' }] });
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchExpansions.mockResolvedValue([colItem('10', { subtype: 'boardgameexpansion' })]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('10')]);
    await useFriendsStore.getState().syncFriend('sam', true).catch(() => undefined);
    expect((await loadFriendCollection('sam'))?.map((g) => g.bggId).sort()).toEqual(['1', '2']);
  });
});
