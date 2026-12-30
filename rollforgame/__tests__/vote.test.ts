import {
  EMPTY_BALLOT,
  ballotReady,
  drawShortlist,
  startingVoters,
  tallyVotes,
  tieNote,
  toggleBallot,
  voterNames,
  type Ballot,
} from '@/services/vote';
import { EMPTY_SESSION } from '@/services/rollPick';
import { game } from './helpers/fixtures';

const pool = ['1', '2', '3', '4', '5'].map((id) => game(id));
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('drawShortlist', () => {
  it('draws three different games and marks them seen', () => {
    const { games, session } = drawShortlist(pool, EMPTY_SESSION, 3, seq(0));
    expect(games.map((g) => g.bggId)).toEqual(['1', '2', '3']);
    expect(session.seen).toEqual(['1', '2', '3']);
  });

  it('skips games already shown this session', () => {
    const { games } = drawShortlist(pool, { seen: ['1', '2'], vetoed: [] }, 3, seq(0));
    expect(games.map((g) => g.bggId)).toEqual(['3', '4', '5']);
  });

  it('still gives three different games when the session runs out', () => {
    for (let r = 0; r < 1; r += 0.1) {
      const { games } = drawShortlist(pool, { seen: ['1', '2', '3', '4'], vetoed: [] }, 3, seq(r));
      expect(new Set(games.map((g) => g.bggId)).size).toBe(3);
    }
  });

  it('a small pool running out never forgets what Roll has shown or passed on', () => {
    const before = { seen: ['1', '2', '8', '9'], vetoed: ['3', '7'] };
    const { games, session } = drawShortlist(pool.slice(0, 3), before, 3, seq(0));
    expect(games).toHaveLength(3);
    expect(session.vetoed).toEqual(['3', '7']);
    expect(session.seen).toEqual(['1', '2', '8', '9', '3']);
  });

  it('gives as many as the pool has', () => {
    expect(drawShortlist(pool.slice(0, 2), EMPTY_SESSION).games).toHaveLength(2);
    expect(drawShortlist([], EMPTY_SESSION).games).toHaveLength(0);
  });
});

describe('toggleBallot', () => {
  it('sets, clears and moves a heart', () => {
    let b = toggleBallot(EMPTY_BALLOT, 'heart', 'a');
    expect(b).toEqual({ heart: 'a', veto: null });
    b = toggleBallot(b, 'heart', 'b');
    expect(b).toEqual({ heart: 'b', veto: null });
    expect(toggleBallot(b, 'heart', 'b')).toEqual(EMPTY_BALLOT);
  });

  it('keeps one heart and one veto on different games', () => {
    let b = toggleBallot(EMPTY_BALLOT, 'heart', 'a');
    b = toggleBallot(b, 'veto', 'b');
    expect(b).toEqual({ heart: 'a', veto: 'b' });
    expect(toggleBallot(b, 'veto', 'a')).toEqual({ heart: null, veto: 'a' });
    expect(toggleBallot(b, 'heart', 'b')).toEqual({ heart: 'b', veto: null });
  });

  it('is ready once something is chosen', () => {
    expect(ballotReady(EMPTY_BALLOT)).toBe(false);
    expect(ballotReady({ heart: null, veto: 'x' })).toBe(true);
  });
});

describe('tallyVotes', () => {
  const ids = ['a', 'b', 'c'];
  const B = (heart: string | null, veto: string | null = null): Ballot => ({ heart, veto });

  it('picks the most hearts', () => {
    const r = tallyVotes(ids, [B('a'), B('b'), B('b')]);
    expect(r.winner).toBe('b');
    expect(r.tiedWith).toEqual([]);
    expect(r.tally.find((t) => t.id === 'b')?.hearts).toBe(2);
  });

  it('rules out a game vetoed by everyone, even with hearts', () => {
    const r = tallyVotes(ids, [B('a', 'c'), B(null, 'a')], seq(0));
    // a has a heart but only one of two vetoed it, so it is still in.
    expect(r.winner).toBe('a');
    const r2 = tallyVotes(ids, [B('a', 'b'), B('a', 'b'), B('c', 'b')]);
    expect(r2.tally.find((t) => t.id === 'b')?.out).toBe(true);
    expect(r2.winner).toBe('a');
  });

  it('a game everyone vetoed cannot win on hearts', () => {
    const r = tallyVotes(['a', 'b'], [B('b', 'a'), B(null, 'a')]);
    expect(r.winner).toBe('b');
  });

  it('breaks a hearts tie by fewer vetoes before chance', () => {
    const r = tallyVotes(ids, [B('a', 'b'), B('b', 'c')], seq(0.99));
    // a: 1 heart 0 vetoes; b: 1 heart 1 veto.
    expect(r.winner).toBe('a');
    expect(r.tiedWith).toEqual([]);
  });

  it('draws a full tie at random and says which games tied', () => {
    const first = tallyVotes(ids, [B('a'), B('b')], seq(0));
    expect(first.winner).toBe('a');
    expect(first.tiedWith).toEqual(['b']);
    const second = tallyVotes(ids, [B('a'), B('b')], seq(0.99));
    expect(second.winner).toBe('b');
    expect(second.tiedWith).toEqual(['a']);
  });

  it('only vetoes: the last ones standing tie', () => {
    const r = tallyVotes(ids, [B(null, 'a'), B(null, 'a')], seq(0));
    expect(r.winner).toBe('b');
    expect(r.tiedWith).toEqual(['c']);
  });

  it('a lone game vetoed by everyone still comes back', () => {
    const r = tallyVotes(['a'], [B(null, 'a')]);
    expect(r).toMatchObject({ winner: 'a', allOut: true });
  });

  it('no candidates, no winner', () => {
    expect(tallyVotes([], [B('a')]).winner).toBeNull();
  });
});

describe('startingVoters', () => {
  it('is 2 on Any, else the Players filter, at most 12', () => {
    expect(startingVoters(null)).toBe(2);
    expect(startingVoters(1)).toBe(1);
    expect(startingVoters(4)).toBe(4);
    expect(startingVoters(99)).toBe(12);
  });
});

describe('voterNames', () => {
  it('numbers the players, 1 to 12', () => {
    expect(voterNames(3)).toEqual(['Player 1', 'Player 2', 'Player 3']);
    expect(voterNames(0)).toEqual(['Player 1']);
    expect(voterNames(99)).toHaveLength(12);
  });
});

describe('tieNote', () => {
  it('names the games it tied with', () => {
    expect(tieNote([])).toBeNull();
    expect(tieNote(['Catan'])).toBe('Tied with Catan; picked at random.');
    expect(tieNote(['Catan', 'Azul'])).toBe('Tied with Catan and Azul; picked at random.');
  });
});
