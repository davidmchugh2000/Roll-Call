import {
  canFindSimilar,
  isSameFamily,
  jaccard,
  MIN_SIMILARITY,
  pickSimilar,
  playtimeSimilarity,
  rankSimilar,
  similarityScore,
  similarReason,
  SIMILAR_TOP_N,
  typicalPlaytime,
  weightSimilarity,
  type SimilarSource,
} from '@/services/similar';
import { game } from './helpers/fixtures';

const EB = 'Engine Building';
const HM = 'Hand Management';
const CD = 'Card Drafting';
const SC = 'Set Collection';
const DR = 'Dice Rolling';
const AP = 'Area Majority / Influence';

// Wingspan-like: engine building, hand management, 40–70 min, 2.4.
const source: SimilarSource = {
  id: '266192',
  mechanisms: [EB, HM, CD, SC],
  weight: 2.4,
  minPlaytime: 40,
  maxPlaytime: 70,
};

const close = game('10', { title: 'Close', mechanisms: [EB, HM, CD], averageWeight: 2.5, minPlaytime: 45, maxPlaytime: 60 });
const medium = game('11', { title: 'Medium', mechanisms: [EB, HM], averageWeight: 2.9, minPlaytime: 60, maxPlaytime: 90 });
const far = game('12', { title: 'Far', mechanisms: [DR, AP], averageWeight: 4.2, minPlaytime: 180, maxPlaytime: 240 });

describe('parts of the score', () => {
  it('jaccard is shared over union, and 0 for empty sets', () => {
    expect(jaccard([EB, HM], [EB, HM])).toBe(1);
    expect(jaccard([EB, HM], [EB, CD])).toBeCloseTo(1 / 3);
    expect(jaccard([EB], [DR])).toBe(0);
    expect(jaccard([], [EB])).toBe(0);
    expect(jaccard([EB, EB], [EB])).toBe(1);
  });

  it('weight similarity falls from 1 to 0 over 1.5 and is null when unknown', () => {
    expect(weightSimilarity(2.4, 2.4)).toBe(1);
    expect(weightSimilarity(2, 2.75)).toBeCloseTo(0.5);
    expect(weightSimilarity(1, 4)).toBe(0);
    expect(weightSimilarity(0, 2)).toBeNull();
  });

  it('play time is compared on a log scale, null when unknown', () => {
    expect(typicalPlaytime(40, 70)).toBe(55);
    expect(typicalPlaytime(0, 60)).toBe(60);
    expect(typicalPlaytime(0, 0)).toBe(0);
    expect(playtimeSimilarity(60, 60)).toBe(1);
    expect(playtimeSimilarity(30, 60)).toBeCloseTo(playtimeSimilarity(120, 240)!);
    expect(playtimeSimilarity(30, 120)).toBe(0);
    expect(playtimeSimilarity(0, 60)).toBeNull();
  });

  it('needs mechanics or a weight to look for similar games', () => {
    expect(canFindSimilar({ mechanisms: [EB], weight: 0 })).toBe(true);
    expect(canFindSimilar({ mechanisms: [], weight: 2 })).toBe(true);
    expect(canFindSimilar({ mechanisms: [], weight: 0 })).toBe(false);
  });
});

describe('similarityScore', () => {
  it('orders games by how much they have in common', () => {
    const a = similarityScore(source, close);
    const b = similarityScore(source, medium);
    const c = similarityScore(source, far);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(a).toBeLessThanOrEqual(1);
    expect(c).toBeGreaterThanOrEqual(0);
  });

  it('a candidate with no mechanics scores 0 on that part', () => {
    const noMechs = game('20', { averageWeight: 2.4, minPlaytime: 40, maxPlaytime: 70 });
    expect(similarityScore(source, noMechs)).toBeCloseTo(0.4);
  });

  it('a source without mechanics is compared by weight and time only', () => {
    const weightOnly: SimilarSource = { ...source, mechanisms: [] };
    const same = game('21', { averageWeight: 2.4, minPlaytime: 40, maxPlaytime: 70 });
    expect(similarityScore(weightOnly, same)).toBe(1);
  });

  it('time alone is never enough', () => {
    const timeOnly: SimilarSource = { ...source, mechanisms: [], weight: 0 };
    expect(similarityScore(timeOnly, game('22', { minPlaytime: 40, maxPlaytime: 70 }))).toBe(0);
  });

  it('uses a weight passed in (the player’s own rating)', () => {
    const g = game('23', { mechanisms: [EB], averageWeight: 4.5 });
    expect(similarityScore(source, g, 2.4)).toBeGreaterThan(similarityScore(source, g));
  });
});

describe('exclusions', () => {
  it('leaves out the game itself, its expansions, its base and sibling expansions', () => {
    const base = game('1', { expansionIds: ['2', '3'] });
    const exp: SimilarSource = { ...source, id: '2', baseId: '1' };
    expect(isSameFamily(exp, game('2'))).toBe(true); // itself
    expect(isSameFamily(exp, base)).toBe(true); // its base
    expect(isSameFamily(exp, game('3', { isExpansion: true, parentGameId: '1' }))).toBe(true); // sibling
    expect(isSameFamily({ ...source, id: '1' }, game('4', { isExpansion: true, parentGameId: '1' }))).toBe(true);
    expect(isSameFamily({ ...source, id: '1', expansionIds: ['5'] }, game('5'))).toBe(true);
    expect(isSameFamily({ ...source, id: '6' }, game('7', { expansionIds: ['6'] }))).toBe(true); // base listing it
    expect(isSameFamily(source, close)).toBe(false);
  });

  it('rankSimilar skips family, duplicates and games under the minimum', () => {
    const self = game(source.id, { mechanisms: source.mechanisms, averageWeight: 2.4 });
    const expansion = game('30', { isExpansion: true, parentGameId: source.id, mechanisms: [EB, HM, CD, SC], averageWeight: 2.4 });
    const ranked = rankSimilar(source, [self, expansion, far, medium, close, close]);
    expect(ranked.map((m) => m.game.title)).toEqual(['Close', 'Medium']);
    expect(ranked.every((m) => m.score >= MIN_SIMILARITY)).toBe(true);
  });
});

describe('pickSimilar', () => {
  const pool = Array.from({ length: 8 }, (_, i) =>
    game(String(100 + i), {
      title: `G${i}`,
      mechanisms: [EB, HM, CD, SC].slice(0, 4 - (i % 4)),
      averageWeight: 2.4 + i * 0.1,
      minPlaytime: 40,
      maxPlaytime: 70,
    })
  );

  it('says when the pool is empty, or only holds this game and its family', () => {
    expect(pickSimilar(source, [])).toEqual({ kind: 'empty-pool' });
    expect(pickSimilar(source, [game(source.id), game('9', { parentGameId: source.id })])).toEqual({ kind: 'empty-pool' });
  });

  it('says when nothing is close enough', () => {
    expect(pickSimilar(source, [far])).toEqual({ kind: 'none-close' });
  });

  it('picks only among the top N, whatever the random number', () => {
    const top = rankSimilar(source, pool).slice(0, SIMILAR_TOP_N).map((m) => m.game.bggId);
    const picked = new Set<string>();
    for (let i = 0; i <= 100; i++) {
      const r = pickSimilar(source, pool, { random: () => i / 100 });
      if (r.kind !== 'pick') throw new Error('expected a pick');
      expect(top).toContain(r.game.bggId);
      picked.add(r.game.bggId);
    }
    // Not always the same game.
    expect(picked.size).toBeGreaterThan(1);
    // The ends of the range land on the closest and the fifth closest.
    const first = pickSimilar(source, pool, { random: () => 0 });
    const last = pickSimilar(source, pool, { random: () => 1 });
    expect(first.kind === 'pick' && first.game.bggId).toBe(top[0]);
    expect(last.kind === 'pick' && last.game.bggId).toBe(top[top.length - 1]);
  });

  it('closer games come up more often', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 1000; i++) {
      const r = pickSimilar(source, pool, { random: () => (i + 0.5) / 1000 });
      if (r.kind === 'pick') counts.set(r.game.bggId, (counts.get(r.game.bggId) ?? 0) + 1);
    }
    const top = rankSimilar(source, pool).slice(0, SIMILAR_TOP_N).map((m) => m.game.bggId);
    expect(counts.get(top[0])!).toBeGreaterThan(counts.get(top[top.length - 1])!);
  });

  it('skips games already shown, then starts over without repeating the last one', () => {
    const top = rankSimilar(source, pool).slice(0, SIMILAR_TOP_N).map((m) => m.game.bggId);
    const avoidAllButOne = top.slice(1);
    const r = pickSimilar(source, pool, { random: () => 0.99, avoid: avoidAllButOne });
    expect(r.kind === 'pick' && r.game.bggId).toBe(top[0]);

    const all = [...top];
    for (let i = 0; i <= 10; i++) {
      const again = pickSimilar(source, pool, { random: () => i / 10, avoid: all });
      expect(again.kind === 'pick' && again.game.bggId).not.toBe(all[all.length - 1]);
    }
  });

  it('keeps the only similar game even when it was just shown', () => {
    const r = pickSimilar(source, [close, far], { avoid: [close.bggId] });
    expect(r.kind === 'pick' && r.game.bggId).toBe(close.bggId);
  });

  it('gives a reason line', () => {
    const r = pickSimilar(source, [close], { random: () => 0 });
    expect(r.kind === 'pick' && r.reason).toBe('Shares Engine Building, Hand Management and 1 more · similar weight · similar length');
  });

  it('uses the player’s own weight from prefs', () => {
    const heavy = game('40', { title: 'Heavy', mechanisms: [EB], averageWeight: 4.5, minPlaytime: 40, maxPlaytime: 70 });
    expect(pickSimilar(source, [heavy]).kind).toBe('none-close');
    const r = pickSimilar(source, [heavy], { prefs: { '40': { manualWeight: 2.5 } } });
    expect(r.kind === 'pick' && r.reason).toBe('Shares Engine Building · similar weight · similar length');
  });
});

describe('similarReason', () => {
  it('names one or two shared mechanics, then "and N more"', () => {
    expect(similarReason(source, game('1', { mechanisms: [EB], averageWeight: 4, minPlaytime: 200, maxPlaytime: 200 }))).toBe(
      'Shares Engine Building'
    );
    expect(similarReason(source, game('1', { mechanisms: [HM, EB], averageWeight: 0, minPlaytime: 0, maxPlaytime: 0 }))).toBe(
      'Shares Engine Building and Hand Management'
    );
    expect(similarReason(source, game('1', { mechanisms: [EB, HM, CD, SC], averageWeight: 4 }))).toBe(
      'Shares Engine Building, Hand Management and 2 more · similar length'
    );
  });

  it('starts with a capital when no mechanics are shared', () => {
    expect(similarReason(source, game('1', { averageWeight: 2.2, minPlaytime: 200, maxPlaytime: 200 }))).toBe('Similar weight');
    expect(similarReason(source, game('1', { averageWeight: 4, minPlaytime: 200, maxPlaytime: 200 }))).toBe(
      'The closest match in your games'
    );
  });
});
