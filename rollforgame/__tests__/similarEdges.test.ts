/** Review (prefix D): services/similar.ts edge cases. */
import { pickSimilar, rankSimilar, similarityScore, canFindSimilar, type SimilarSource } from '@/services/similar';
import { game } from './helpers/fixtures';

const src = (over: Partial<SimilarSource> = {}): SimilarSource => ({
  id: 'S',
  mechanisms: ['Deck Building', 'Hand Management'],
  weight: 2.5,
  minPlaytime: 45,
  maxPlaytime: 60,
  ...over,
});

describe('D: pickSimilar basics', () => {
  it('empty pool -> empty-pool', () => {
    expect(pickSimilar(src(), []).kind).toBe('empty-pool');
  });

  it('pool with only the game itself (own and a friend copy) -> empty-pool, never picks itself', () => {
    const pool = [game('S'), game('S', { source: 'friend', friendUsername: 'bob' })];
    expect(pickSimilar(src(), pool).kind).toBe('empty-pool');
  });

  it('never picks the source even when it is the best match', () => {
    const pool = [game('S', { mechanisms: ['Deck Building', 'Hand Management'] }), game('A', { mechanisms: ['Deck Building'], averageWeight: 2.5, minPlaytime: 45, maxPlaytime: 60 })];
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const p = pickSimilar(src(), pool, { random: () => r });
      expect(p.kind === 'pick' && p.game.bggId).toBe('A');
    }
  });

  it('deterministic for an injected RNG; out-of-range random values do not crash', () => {
    const pool = ['A', 'B', 'C', 'D'].map((id) => game(id, { mechanisms: ['Deck Building'], averageWeight: 2.5 }));
    const a = pickSimilar(src(), pool, { random: () => 0.42 });
    const b = pickSimilar(src(), pool, { random: () => 0.42 });
    expect(a).toEqual(b);
    for (const r of [-1, 1, 2, NaN]) expect(pickSimilar(src(), pool, { random: () => r }).kind).toBe('pick');
  });

  it('ties are ordered by title (stable top-N cut)', () => {
    const pool = ['Zeta', 'Alpha', 'Mid'].map((t, i) => game(String(i), { title: t, mechanisms: ['Deck Building'], averageWeight: 2.5 }));
    expect(rankSimilar(src(), pool).map((m) => m.game.title)).toEqual(['Alpha', 'Mid', 'Zeta']);
  });

  it('a game with no mechanisms/weight on either side: source hidden, candidate scores low', () => {
    expect(canFindSimilar({ mechanisms: [], weight: 0 })).toBe(false);
    const bare = game('X', { mechanisms: undefined, averageWeight: 0, minPlaytime: 0, maxPlaytime: 0 });
    expect(similarityScore(src(), bare)).toBe(0);
    expect(pickSimilar(src(), [bare]).kind).toBe('none-close');
  });
});

describe('D: threshold edge', () => {
  it('a game sharing NO mechanics is not "similar" to a game that has mechanics', () => {
    // Same weight (e.g. both rated 3 by the player) and same length, nothing in common in how it plays.
    const s = src({ weight: 3, minPlaytime: 60, maxPlaytime: 90 });
    const wargame = game('W', { title: 'Wargame', mechanisms: ['Hex-and-Counter', 'Dice Rolling'], averageWeight: 3, minPlaytime: 60, maxPlaytime: 90 });
    const score = similarityScore(s, wargame);
    expect(score).toBeLessThan(0.4);
    expect(pickSimilar(s, [wargame]).kind).toBe('none-close');
  });
});
