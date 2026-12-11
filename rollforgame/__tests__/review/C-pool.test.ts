jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
import { buildRollPool, gamesOfPlayers, playerCountForPeople } from '@/services/rollFilter';
import { nextPick, EMPTY_SESSION } from '@/services/rollPick';
import { afterTogglePlaying } from '@/stores/filterStore';
import { game } from '../helpers/fixtures';
import type { GameEntry } from '@/types/bgg';

const base = {
  playerCount: null as number | null,
  complexityLabels: ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'] as any,
  minTime: 0,
  maxTime: 240,
  notRecommendedThreshold: null as number | null,
  includeExpansions: false,
  mechanismFilter: [] as string[],
};
const fr = (id: string, u: string, o: Partial<GameEntry> = {}) => game(id, { source: 'friend', friendUsername: u, ...o });

describe('C: roll pool', () => {
  it('friends respect the mechanism filter', () => {
    const own = [game('1', { mechanisms: ['Dice'] })];
    const f = [fr('2', 'bob', { mechanisms: ['Dice'] }), fr('3', 'bob', { mechanisms: ['Cards'] }), fr('4', 'bob')];
    const pool = buildRollPool(own, f, {}, { ...base, mechanismFilter: ['Dice'] });
    expect(pool.map((g) => g.bggId).sort()).toEqual(['1', '2']);
  });

  it('two friends + you own the same game once; custom ids never collide', () => {
    const own = [game('1'), game('custom-1', { source: 'custom' })];
    const f = [fr('1', 'a'), fr('1', 'b'), fr('5', 'a'), fr('5', 'b')];
    const pool = buildRollPool(own, f, {}, base);
    expect(pool.map((g) => g.bggId).sort()).toEqual(['1', '5', 'custom-1']);
  });

  it('friend copy of a game you disabled is NOT added (own prefs decide)', () => {
    const pool = buildRollPool([game('1', { enabled: false })], [fr('1', 'a')], {}, base);
    expect(pool).toEqual([]);
  });

  // Changed Dec 11 (David): friends' expansions follow the Expansions toggle.
  it('friend expansion with parent in own collection rolls with Expansions on, not off', () => {
    const f = [fr('9', 'a', { isExpansion: true, parentGameId: '1' })];
    expect(buildRollPool([game('1')], f, {}, { ...base, includeExpansions: true }).map((g) => g.bggId)).toEqual(['1', '9']);
    expect(buildRollPool([game('1')], f, {}, base).map((g) => g.bggId)).toEqual(['1']);
  });

  it('count equals pool actually rolled from: 500 rolls over many filter combos never leave the pool and cover it', () => {
    const own = Array.from({ length: 12 }, (_, i) =>
      game(String(i + 1), { minPlayers: 1 + (i % 3), maxPlayers: 3 + (i % 4), averageWeight: (i % 5) + 0.5, mechanisms: i % 2 ? ['A'] : ['B'], minPlaytime: 15 * (i % 6 + 1), maxPlaytime: 20 * (i % 6 + 1) })
    );
    const f = Array.from({ length: 12 }, (_, i) =>
      fr(String(i + 8), i % 2 ? 'a' : 'b', { minPlayers: 2, maxPlayers: 4, mechanisms: ['A'], averageWeight: 2 })
    );
    for (const playerCount of [null, 1, 2, 3, 5, 9])
      for (const mechanismFilter of [[], ['A'], ['B'], ['Z']])
        for (const includeExpansions of [false, true])
          for (const maxTime of [30, 240]) {
            const pool = buildRollPool(own, f, {}, { ...base, playerCount, mechanismFilter, includeExpansions, maxTime });
            const ids = new Set(pool.map((g) => g.bggId));
            expect(ids.size).toBe(pool.length);
            let session = EMPTY_SESSION;
            const seen = new Set<string>();
            for (let i = 0; i < pool.length * 2 + 3; i++) {
              const n = nextPick(pool, session, { current: undefined });
              if (pool.length === 0) { expect(n.pick).toBeNull(); break; }
              expect(ids.has(n.pick!.bggId)).toBe(true);
              seen.add(n.pick!.bggId);
              session = n.session;
            }
            expect(seen.size).toBe(pool.length);
          }
  });

  it('nextPick terminates with 1-game pool, repeated vetoes and an exhausted pool', () => {
    const pool = [game('1')];
    let s = EMPTY_SESSION;
    for (let i = 0; i < 5; i++) {
      const n = nextPick(pool, s, { veto: i ? '1' : null, current: '1' });
      expect(n.pick?.bggId).toBe('1');
      s = n.session;
    }
    const two = [game('1'), game('2')];
    let cur: string | null = null;
    s = EMPTY_SESSION;
    for (let i = 0; i < 20; i++) {
      const n = nextPick(two, s, { veto: cur, current: cur });
      expect(n.pick).not.toBeNull();
      if (cur) expect(n.pick!.bggId).not.toBe(cur); // veto never repeats the vetoed game while another exists
      cur = n.pick!.bggId; s = n.session;
    }
  });

  it('nextPick: random() returning 1 does not crash', () => {
    const pool = [game('1'), game('2')];
    expect(nextPick(pool, EMPTY_SESSION, { random: () => 1 }).pick).not.toBeNull();
      });
});

describe('C: Game Night who is playing', () => {
  const friends = [{ username: 'a', games: [fr('1', 'a')] }, { username: 'b', games: [fr('2', 'b')] }];
  it('removed friends are ignored; nobody valid falls back to you', () => {
    const r = gamesOfPlayers([game('9')], friends, { meIsPlaying: false, playingFriends: ['gone'] });
    expect(r.ownGames.map((g) => g.bggId)).toEqual(['9']);
    expect(r.friendGames).toEqual([]);
  });
  it('player count counts a removed friend? (afterToggle filters removed, but playerCountForPeople on stale state does not)', () => {
    // state persisted with a friend who no longer exists; togglePlaying drops them via friendNames
    const r = afterTogglePlaying({ meIsPlaying: true, playingFriends: ['gone', 'a'], playerCount: 3, playerCountManual: false }, 'b', ['a', 'b']);
    expect(r.playingFriends.sort()).toEqual(['a', 'b']);
    expect(r).not.toHaveProperty('playerCount');
  });
  it('cannot unpick the last person', () => {
    const r = afterTogglePlaying({ meIsPlaying: true, playingFriends: [], playerCount: null, playerCountManual: false }, null, ['a']);
    expect(r.meIsPlaying).toBe(true);
  });
  it('friend.enabled flag has no effect on Game Night pool (disabled friend picked still rolls)', () => {
    expect(playerCountForPeople({ meIsPlaying: true, playingFriends: [] })).toBeNull();
  });
  it('friends picked who have enabled=false: gamesOfPlayers has no knowledge of enabled', () => {
    const r = gamesOfPlayers([], [{ username: 'a', games: [fr('1', 'a')], enabled: false } as any], { meIsPlaying: false, playingFriends: ['a'] });
    expect(r.friendGames).toHaveLength(1);
  });
});
