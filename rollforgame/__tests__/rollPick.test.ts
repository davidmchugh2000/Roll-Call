import { EMPTY_SESSION, nextPick, type RollSession } from '@/services/rollPick';
import { game } from './helpers/fixtures';

const pool = ['a', 'b', 'c'].map((id) => game(id));
const first = () => 0; // always the first candidate

describe('nextPick (I3)', () => {
  it('returns nothing for an empty pool', () => {
    expect(nextPick([], EMPTY_SESSION)).toEqual({ pick: null, session: EMPTY_SESSION, restarted: false });
  });

  it('never repeats a game within a session until the pool runs out', () => {
    let session: RollSession = EMPTY_SESSION;
    const picks: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = nextPick(pool, session, { random: Math.random });
      expect(r.restarted).toBe(false);
      picks.push(r.pick!.bggId);
      session = r.session;
    }
    expect(picks.sort()).toEqual(['a', 'b', 'c']);
  });

  it('starts over once everything was seen, without repeating the last pick', () => {
    const session = { seen: ['a', 'b', 'c'], vetoed: [] };
    const r = nextPick(pool, session, { current: 'a', random: first });
    expect(r.restarted).toBe(true);
    expect(r.pick!.bggId).toBe('b');
    expect(r.session).toEqual({ seen: ['b'], vetoed: [] });
  });

  it('"Not this one" vetoes the current game and picks another', () => {
    const r = nextPick(pool, { seen: ['a'], vetoed: [] }, { veto: 'a', random: first });
    expect(r.pick!.bggId).toBe('b');
    expect(r.session).toEqual({ seen: ['a', 'b'], vetoed: ['a'] });
  });

  it('keeps vetoed games out after a restart', () => {
    const r = nextPick(pool, { seen: ['a', 'b', 'c'], vetoed: ['a'] }, { current: 'c', random: first });
    expect(r.restarted).toBe(true);
    expect(r.pick!.bggId).toBe('b');
    expect(r.session.vetoed).toEqual(['a']);
  });

  it('when every game was vetoed, clears the vetoes too', () => {
    const r = nextPick(pool, { seen: ['a', 'b', 'c'], vetoed: ['a', 'b'] }, { veto: 'c', random: first });
    expect(r.restarted).toBe(true);
    expect(r.pick!.bggId).toBe('a');
    expect(r.session).toEqual({ seen: ['a'], vetoed: [] });
  });

  it('a one-game pool keeps returning that game', () => {
    const one = [game('x')];
    let r = nextPick(one, EMPTY_SESSION);
    expect(r.pick!.bggId).toBe('x');
    r = nextPick(one, r.session, { veto: 'x' });
    expect(r.pick!.bggId).toBe('x');
    expect(r.restarted).toBe(true);
  });

  it('ignores session ids that are no longer in the pool', () => {
    const r = nextPick(pool, { seen: ['zzz'], vetoed: ['yyy'] }, { random: first });
    expect(r.pick!.bggId).toBe('a');
    expect(r.restarted).toBe(false);
  });

  it('a random() of 1 stays in range', () => {
    expect(nextPick(pool, EMPTY_SESSION, { random: () => 1 }).pick!.bggId).toBe('c');
  });
});
