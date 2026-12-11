// Adapted after review (stale, not a bug): FriendEntry no longer has an `enabled`
// flag (dropped in 3c2c790), so it is left out of the test friends below.
/** Review (E): small pure pieces of batch 4. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatAge } from '@/services/deviceCache';
import { addRecent, loadRecentSearches, saveRecentSearches, RECENT_SEARCHES_KEY, ownersIndex, ownershipBadge } from '@/services/recentSearches';
import { gameShareMessage } from '@/services/share';
import { friendShareMessage, parseFriendParam, friendLinkStatus } from '@/services/friendLink';
import { suggestExpansion, playerChipActive, playerChipLabel } from '@/services/rollFilter';
import { drawShortlist, tallyVotes, toggleBallot, voterNames, EMPTY_BALLOT } from '@/services/vote';
import { EMPTY_SESSION } from '@/services/rollPick';
import { useFriendsStore } from '@/stores/friendsStore';
import { loadRemovedFriendGames, loadFriendCollection, saveFriendCollection, saveRemovedFriendGames } from '@/services/cache';
import { game } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('E: formatAge', () => {
  const now = 1_700_000_000_000;
  it('future timestamps read "just now"', () => {
    expect(formatAge(now + 5 * 60_000, now)).toBe('just now');
  });
  it('boundaries', () => {
    expect(formatAge(now - 59_999, now)).toBe('just now');
    expect(formatAge(now - 60 * 60_000, now)).toBe('1 h ago');
    expect(formatAge(now - 24 * 60 * 60_000, now)).toBe('1 day ago');
  });
  // Failed at review (L25, fixed): a corrupt saved timestamp (parseInt -> NaN) showed "NaN days ago".
  it('an invalid timestamp does not print NaN', () => {
    expect(formatAge(NaN, now)).not.toMatch(/NaN/);
  });
});

describe('E: recent searches', () => {
  it('caps at 5, dedupes ignoring case/spacing, newest first', () => {
    let l: string[] = [];
    for (const q of ['a', 'b', 'c', 'd', 'e', 'f']) l = addRecent(l, q);
    expect(l).toEqual(['f', 'e', 'd', 'c', 'b']);
    expect(addRecent(l, '  C  ')).toEqual(['C', 'f', 'e', 'd', 'b']);
    expect(addRecent(l, '   ')).toBe(l);
  });
  it('clearing removes the key; bad saved data loads empty; loads at most 5', async () => {
    await saveRecentSearches(['x']);
    expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).not.toBeNull();
    await saveRecentSearches([]);
    expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, '{bad');
    expect(await loadRecentSearches()).toEqual([]);
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['1', 2, '3', '4', '5', '6', '7']));
    expect(await loadRecentSearches()).toEqual(['1', '3', '4', '5', '6']);
  });
  it('badges', () => {
    const idx = ownersIndex([
      { username: 'sam', games: [{ bggId: '1' }, { bggId: '1' }] },
      { username: 'kim', games: [{ bggId: '1' }, { bggId: '2' }] },
    ]);
    expect(ownershipBadge('1', new Set(), idx)).toBe('sam +1 have it');
    expect(ownershipBadge('2', new Set(), idx)).toBe('kim has it');
    expect(ownershipBadge('2', new Set(['2']), idx)).toBe('Owned');
    expect(ownershipBadge('3', new Set(), idx)).toBeNull();
  });
});

describe('E: share text has no private data', () => {
  it('game share: name, BGG link, app link only', () => {
    expect(gameShareMessage('Cascadia', '295947')).toBe(
      'Tonight: Cascadia\nhttps://boardgamegeek.com/boardgame/295947\nOpen in Roll For Game: rollforgame://game/295947'
    );
    expect(gameShareMessage('My Game', 'custom-123')).toBe('Tonight: My Game');
    expect(gameShareMessage('  ', '1')).toMatch(/^Tonight: a board game\n/);
  });
  it('friend share carries only my own username', () => {
    expect(friendShareMessage('me')).toBe('Add me as a friend on Roll For Game: rollforgame://friend/me\n(My BGG username is me)');
  });
});

describe('E: friend link parsing (hostile input)', () => {
  it.each([
    ['../x'],
    ['..%2F..%2Fx'],
    ['%2E%2E%2F'],
    ['@rfg/settings'],
    ['a\u0000b'],
    ['sam\n'],
    ['LONG'],
    ['🙂'],
  ])('rejects %j', (rawIn) => {
    const raw = rawIn === 'LONG' ? 'x'.repeat(10_000) : rawIn;
    const r = parseFriendParam(raw);
    expect(r === null || /^[A-Za-z0-9_.\- ]{1,50}$/.test(r)).toBe(true);
    if (raw.includes('/') || raw.includes('%2F') || raw.includes('@')) expect(r).toBeNull();
  });
  it('dot-only names pass the pattern (documents: they still need a confirm, and BGG then refuses)', () => {
    expect(parseFriendParam('..')).toBe('..');
    expect(friendLinkStatus('..', { friends: [], myUsername: 'me' })).toEqual({ kind: 'ask', name: '..' });
  });
});

describe('E: suggestExpansion', () => {
  const catan = game('1', { title: 'Catan', expansionIds: ['5', '6'] });
  it('picks an owned, enabled expansion and shortens its name', () => {
    const owned = [catan, game('5', { title: 'Catan: Seafarers', isExpansion: true, parentGameId: '1' }), game('6', { title: 'Catan: Cities', isExpansion: true, parentGameId: '1', enabled: false })];
    expect(suggestExpansion(catan, owned, () => 0)).toBe('Seafarers');
    expect(suggestExpansion(catan, owned, () => 0.999)).toBe('Seafarers');
  });
  // Changed Dec 11 (David): callers pass only the games of people playing, so
  // a friend's base game or expansion now counts.
  it('none for expansions or when no expansion is owned; friend copies count', () => {
    expect(suggestExpansion({ ...catan, source: 'friend' }, [catan], () => 0)).toBeNull();
    expect(suggestExpansion(game('5', { isExpansion: true }), [catan], () => 0)).toBeNull();
    expect(suggestExpansion(catan, [game('5', { title: 'Catan: Seafarers', isExpansion: true, parentGameId: '1', source: 'friend' })], () => 0)).toBe('Seafarers');
  });
});

describe('E: Players chips', () => {
  it('8+ lights for 8, 9, 12; not for 7 or Any', () => {
    expect([8, 9, 12].every((n) => playerChipActive(8, n))).toBe(true);
    expect(playerChipActive(8, 7)).toBe(false);
    expect(playerChipActive(8, null)).toBe(false);
    expect(playerChipActive(null, null)).toBe(true);
    expect(playerChipLabel(8)).toBe('8+');
  });
});

describe('E: vote', () => {
  const pool = ['1', '2', '3', '4'].map((id) => game(id));
  it('pool of 2 gives 2 distinct, pool with duplicate ids gives distinct ids', () => {
    expect(drawShortlist(pool.slice(0, 2), EMPTY_SESSION, 3).games.map((g) => g.bggId).sort()).toEqual(['1', '2']);
    const dup = [game('1'), game('1'), game('2')];
    const got = drawShortlist(dup, EMPTY_SESSION, 3).games.map((g) => g.bggId);
    expect(new Set(got).size).toBe(got.length);
    expect(got.sort()).toEqual(['1', '2']);
  });
  it('three distinct even when the session has seen most of the pool and vetoed one', () => {
    for (let i = 0; i < 50; i++) {
      const r = drawShortlist(pool, { seen: ['1', '2', '3'], vetoed: ['4'] }, 3);
      expect(new Set(r.games.map((g) => g.bggId)).size).toBe(3);
    }
  });
  it('ballot: heart and veto on the same game cancel the older', () => {
    const b = toggleBallot(toggleBallot(EMPTY_BALLOT, 'heart', '1'), 'veto', '1');
    expect(b).toEqual({ heart: null, veto: '1' });
  });
  it('tally: vetoed by all is out; ties go to fewer vetoes then random', () => {
    const r = tallyVotes(['1', '2', '3'], [{ heart: '1', veto: '3' }, { heart: '2', veto: '3' }], () => 0);
    expect(r.tally.find((t) => t.id === '3')?.out).toBe(true);
    expect(r.winner).toBe('1');
    expect(r.tiedWith).toEqual(['2']);
    const f = tallyVotes(['1', '2', '3'], [{ heart: '1', veto: null }, { heart: '2', veto: '1' }], () => 0);
    expect(f).toMatchObject({ winner: '2', tiedWith: [] });
    const all = tallyVotes(['1'], [{ heart: null, veto: '1' }], () => 0);
    expect(all).toMatchObject({ winner: '1', allOut: true });
  });
  it('voter names', () => {
    expect(voterNames({ meIsPlaying: false, playingFriends: ['sam'] }, 5)).toEqual(['sam']);
    expect(voterNames({ meIsPlaying: true, playingFriends: [] }, 0)).toEqual(['Player 1']);
    expect(voterNames({ meIsPlaying: true, playingFriends: [] }, 99)).toHaveLength(12);
  });
});

describe('E: Restore all excluded friend games (forEach of restoreFriendGame)', () => {
  it('restores every game across friends, in memory and on disk', async () => {
    const sam = [game('1', { source: 'friend', friendUsername: 'sam' })];
    const removedSam = ['2', '3', '4'].map((id) => game(id, { source: 'friend', friendUsername: 'sam' }));
    const removedKim = [game('9', { source: 'friend', friendUsername: 'kim' })];
    await saveFriendCollection('sam', sam);
    await saveFriendCollection('kim', []);
    await saveRemovedFriendGames({ sam: removedSam, kim: removedKim });
    useFriendsStore.setState({
      friends: [
        { username: 'sam', games: sam, lastUpdated: 1, fetchStatus: 'idle' },
        { username: 'kim', games: [], lastUpdated: 1, fetchStatus: 'idle' },
      ],
      removedFriendGames: { sam: removedSam, kim: removedKim },
    });
    const entries = Object.entries(useFriendsStore.getState().removedFriendGames).flatMap(([u, gs]) => gs.map((g) => ({ u, id: g.bggId })));
    await Promise.all(entries.map(({ u, id }) => useFriendsStore.getState().restoreFriendGame(u, id)));
    expect(useFriendsStore.getState().friends.find((f) => f.username === 'sam')?.games.map((g) => g.bggId).sort()).toEqual(['1', '2', '3', '4']);
    expect((await loadFriendCollection('sam'))?.map((g) => g.bggId).sort()).toEqual(['1', '2', '3', '4']);
    expect((await loadFriendCollection('kim'))?.map((g) => g.bggId)).toEqual(['9']);
    const removed = await loadRemovedFriendGames();
    expect(Object.values(removed).flat()).toEqual([]);
  });
});
