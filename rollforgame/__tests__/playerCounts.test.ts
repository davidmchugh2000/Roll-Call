import { BAR_DOWN, BAR_UP, MAX_COLUMNS, MIN_SEGMENT, columnDetail, countState, formatBestList, percentSplit, playerCountCard } from '@/services/playerCounts';
import type { PlayerPollEntry } from '@/types/bgg';

const p = (numPlayers: string, best: number, recommended: number, notRecommended: number): PlayerPollEntry => ({
  numPlayers,
  best,
  recommended,
  notRecommended,
});

const states = (m: ReturnType<typeof playerCountCard>) => m?.columns.map((c) => `${c.label}:${c.state}`);
const col = (m: ReturnType<typeof playerCountCard>, label: string) => m!.columns.find((c) => c.label === label)!;

// Shaped like BGG's real polls (the mockup's numbers).
const wingspan = [p('1', 120, 640, 400), p('2', 520, 980, 160), p('3', 1240, 600, 60), p('4', 900, 820, 90), p('5', 210, 760, 420), p('5+', 2, 5, 400)];
const codenames = [
  p('2', 40, 380, 860),
  p('3', 50, 520, 700),
  p('4', 780, 560, 70),
  p('5', 480, 760, 140),
  p('6', 820, 480, 60),
  p('7', 400, 780, 150),
  p('8', 690, 600, 90),
  p('8+', 260, 560, 480),
];

describe('formatBestList', () => {
  it('joins gaps with "or" and keeps runs as ranges', () => {
    expect(formatBestList(['4', '6', '8'])).toBe('4, 6 or 8');
    expect(formatBestList(['3', '4'])).toBe('3–4');
    expect(formatBestList(['2', '4', '5'])).toBe('2 or 4–5');
    expect(formatBestList(['4'])).toBe('4');
    expect(formatBestList([])).toBe('');
    expect(formatBestList(['8', '4', '4'])).toBe('4 or 8');
  });

  it('carries a run on into BGG\'s "8+"', () => {
    expect(formatBestList(['4', '5', '6', '7', '8', '8+'])).toBe('4–8+');
    expect(formatBestList(['8', '8+'])).toBe('8+');
    expect(formatBestList(['4', '6', '8', '8+'])).toBe('4, 6 or 8+');
    expect(formatBestList(['3', '5+'])).toBe('3 or 5+');
    expect(formatBestList(['2', '3', 'x'])).toBe('2–3 or x');
  });
});

describe('countState', () => {
  it('best wins ties, good needs more yes than no, a tie is not recommended', () => {
    expect(countState({ best: 10, recommended: 10, notRecommended: 10 })).toBe('best');
    expect(countState({ best: 5, recommended: 10, notRecommended: 14 })).toBe('good');
    expect(countState({ best: 5, recommended: 10, notRecommended: 15 })).toBe('no');
    expect(countState({ best: 1, recommended: 2, notRecommended: 1 })).toBe('thin');
    expect(countState({ best: 3, recommended: 1, notRecommended: 1 })).toBe('best');
  });
});

describe('playerCountCard from the poll', () => {
  it('Wingspan 1–5: best 3–4, the rest good, the disliked 5+ left out', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 5, poll: wingspan });
    expect(m?.mode).toBe('poll');
    expect(m?.title).toBe('Players · 1–5');
    expect(m?.bestText).toBe('Best 3–4');
    expect(states(m)).toEqual(['1:good', '2:good', '3:best', '4:best', '5:good']);
    expect(m?.accessibilityLabel).toBe('1 to 5 players. Best with 3 to 4. Recommended with 1 to 5.');
  });

  it('scales every bar to the biggest yes total, the same up and down', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 5, poll: wingspan });
    const three = col(m, '3');
    expect(three.bestUp + three.goodUp).toBeCloseTo(BAR_UP);
    expect(three.bestUp / three.goodUp).toBeCloseTo(1240 / 600);
    const scale = BAR_UP / 1840;
    expect(col(m, '5').noDown).toBeCloseTo(420 * scale);
    expect(col(m, '2').goodUp).toBeCloseTo(980 * scale);
    for (const c of m!.columns) {
      expect(c.bestUp + c.goodUp).toBeLessThanOrEqual(BAR_UP + 1e-9);
      expect(c.noDown).toBeLessThanOrEqual(BAR_DOWN + 1e-9);
    }
  });

  it('keeps a small Best or Good segment visible without growing the column', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 5, poll: wingspan });
    const scale = BAR_UP / 1840;
    const one = col(m, '1'); // 120 best next to 640 good
    expect(one.bestUp).toBe(MIN_SEGMENT);
    expect(one.bestUp + one.goodUp).toBeCloseTo((120 + 640) * scale);
    // A Best-heavy count (A War of Whispers at 4) still shows its Good part.
    const heavy = playerCountCard({ minPlayers: 2, maxPlayers: 4, poll: [p('2', 10, 60, 200), p('3', 150, 300, 30), p('4', 900, 40, 5)] });
    expect(col(heavy, '4').goodUp).toBe(MIN_SEGMENT);
    expect(col(heavy, '4').bestUp + col(heavy, '4').goodUp).toBeCloseTo(BAR_UP);
  });

  it('lets a big no vote set the scale so it fits below the line', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 3, poll: [p('2', 1, 9, 500), p('3', 60, 40, 10)] });
    expect(col(m, '2').noDown).toBeCloseTo(BAR_DOWN);
    expect(col(m, '3').bestUp).toBeCloseTo(60 * (BAR_DOWN / 500));
    // One vote still shows.
    expect(col(m, '2').bestUp).toBe(1);
  });

  it('Codenames 2–8: gappy best, 2 and 3 not recommended, the liked 8+ kept', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 8, poll: codenames });
    expect(m?.bestText).toBe('Best 4, 6 or 8');
    expect(states(m)).toEqual(['2:no', '3:no', '4:best', '5:good', '6:best', '7:good', '8:best', '8+:good']);
    expect(m?.accessibilityLabel).toBe(
      '2 to 8 players. Best with 4, 6 or 8. Recommended with 4 to 8+. Not recommended with 2 to 3.'
    );
    expect(col(m, '2').noDown).toBeGreaterThan(col(m, '4').noDown);
  });

  it('fades counts with too few votes, and box counts missing from the poll', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 5, poll: [p('2', 1, 1, 0), p('3', 30, 10, 2), p('4', 3, 1, 0)] });
    expect(m?.bestText).toBe('Best 3');
    expect(states(m)).toEqual(['2:thin', '3:best', '4:thin', '5:thin']);
    expect(col(m, '5')).toMatchObject({ bestUp: 0, goodUp: 0, noDown: 0 });
    expect(m?.accessibilityLabel).toBe('2 to 5 players. Best with 3. Recommended with 3.');
  });

  it('treats a poll where no count has enough votes as no poll', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 3, poll: [p('2', 1, 1, 0), p('3', 2, 0, 1)] });
    expect(m?.mode).toBe('none');
    expect(m?.columns).toEqual([]);
    expect(m?.bestText).toBe('');
  });

  it('prefers the raw poll over the lists when both are given', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 5, poll: wingspan, bestWith: ['1'], recommendedWith: ['1'] });
    expect(m?.mode).toBe('poll');
    expect(m?.bestText).toBe('Best 3–4');
  });

  it('cuts a long party-game range short with one N+ column, drawn as its most liked count', () => {
    const poll = Array.from({ length: 20 }, (_, i) => p(String(i + 4), i === 15 ? 90 : 1, 5, 40));
    const m = playerCountCard({ minPlayers: 4, maxPlayers: 99, poll });
    expect(m?.columns).toHaveLength(MAX_COLUMNS);
    expect(m!.columns[MAX_COLUMNS - 1]).toMatchObject({ label: '13+', state: 'best' });
    expect(m?.bestText).toBe('Best 13+');
  });
});

describe('playerCountCard from the lists (details cached before the poll was kept)', () => {
  it('best as a full solid bar, good as a full outline, the rest faded with no bar', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 6, bestWith: ['4'], recommendedWith: ['3', '4', '5'] });
    expect(m?.mode).toBe('lists');
    expect(m?.bestText).toBe('Best 4');
    expect(states(m)).toEqual(['2:thin', '3:good', '4:best', '5:good', '6:thin']);
    expect(col(m, '4')).toMatchObject({ bestUp: BAR_UP, goodUp: 0, noDown: 0 });
    expect(col(m, '3')).toMatchObject({ bestUp: 0, goodUp: BAR_UP, noDown: 0 });
    expect(col(m, '2')).toMatchObject({ bestUp: 0, goodUp: 0, noDown: 0 });
    // Nothing is known to be not recommended, so nothing is struck through.
    expect(m?.accessibilityLabel).toBe('2 to 6 players. Best with 4. Recommended with 3 to 5.');
  });

  it('adds liked counts outside the box, in order', () => {
    const m = playerCountCard({ minPlayers: 3, maxPlayers: 4, bestWith: ['4'], recommendedWith: ['2', '3', '4', '5+'] });
    expect(states(m)).toEqual(['2:good', '3:good', '4:best', '5+:good']);
  });

  it('builds columns from the lists alone when the box range is unknown', () => {
    const m = playerCountCard({ minPlayers: 0, maxPlayers: 0, bestWith: ['3'], recommendedWith: ['2', '3'] });
    expect(m?.title).toBe('Players');
    expect(states(m)).toEqual(['2:good', '3:best']);
  });
});

describe('playerCountCard without a poll', () => {
  it('custom game: just "Players · 2–5", no bars', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 5 });
    expect(m).toEqual({ mode: 'none', title: 'Players · 2–5', bestText: '', columns: [], accessibilityLabel: '2 to 5 players.' });
  });

  it('a single-count game, a missing max and a backwards range', () => {
    expect(playerCountCard({ minPlayers: 2, maxPlayers: 2 })?.title).toBe('Players · 2');
    expect(playerCountCard({ minPlayers: 1, maxPlayers: 1 })?.accessibilityLabel).toBe('1 player.');
    expect(playerCountCard({ minPlayers: 3, maxPlayers: 0 })?.title).toBe('Players · 3');
    expect(playerCountCard({ minPlayers: 4, maxPlayers: 2 })?.title).toBe('Players · 2–4');
  });

  it('returns null with no data at all', () => {
    expect(playerCountCard({ minPlayers: 0, maxPlayers: 0 })).toBeNull();
    expect(playerCountCard({ minPlayers: 0, maxPlayers: 0, poll: [], bestWith: [], recommendedWith: [] })).toBeNull();
    expect(playerCountCard({ minPlayers: 0, maxPlayers: 0, poll: [p('3', 1, 0, 0)] })).toBeNull();
  });
});

describe('column detail (tap a bar)', () => {
  const poll: PlayerPollEntry[] = [
    { numPlayers: '3', best: 255, recommended: 124, notRecommended: 33 },
    { numPlayers: '4', best: 1, recommended: 1, notRecommended: 0 },
  ];
  const cols = playerCountCard({ minPlayers: 2, maxPlayers: 4, poll })!.columns;
  const col = (l: string) => cols.find((c) => c.label === l)!;

  it('carries raw votes on poll columns, none for counts outside the poll', () => {
    expect(col('3').votes).toEqual({ best: 255, recommended: 124, notRecommended: 33, total: 412 });
    expect(col('2').votes).toBeUndefined();
  });

  it('gives whole percentages summing to 100, the vote count and the label', () => {
    const d = columnDetail(col('3'), 'poll');
    expect(d.label).toBe('3 players');
    expect(d.votesText).toBe('412 votes');
    expect(d.percents).toEqual({ best: 62, recommended: 30, notRecommended: 8 });
    expect(d.few).toBe(false);
    expect(d.accessibilityLabel).toBe('3 players: best 62 percent, recommended 30 percent, not recommended 8 percent, 412 votes');
  });

  it('flags few votes and says "1 vote"', () => {
    const one = columnDetail({ ...col('4'), votes: { best: 1, recommended: 0, notRecommended: 0, total: 1 } }, 'poll');
    expect(one.votesText).toBe('1 vote');
    expect(one.few).toBe(true);
    expect(columnDetail(col('4'), 'poll').few).toBe(true);
  });

  it('says so when a count has no votes, and reads singular and N+ labels', () => {
    expect(columnDetail(col('2'), 'poll').note).toBe('No votes for 2 players');
    expect(columnDetail({ ...col('2'), label: '1' }, 'poll').label).toBe('1 player');
    expect(columnDetail({ ...col('2'), label: '8+' }, 'poll').label).toBe('8+ players');
  });

  it('keeps the draft of the N+ column votes', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ numPlayers: String(i + 1), best: 10, recommended: 0, notRecommended: 0 }));
    const plus = playerCountCard({ minPlayers: 1, maxPlayers: 12, poll: many })!.columns.find((c) => c.label.endsWith('+'))!;
    expect(plus.votes?.total).toBe(10);
  });

  it('in lists mode explains there are no vote counts; thin gets nothing', () => {
    const lc = playerCountCard({ minPlayers: 2, maxPlayers: 4, bestWith: ['3'], recommendedWith: ['4'] })!.columns;
    expect(columnDetail(lc[1], 'lists').note).toBe("Best with 3 players (from BGG's summary; no vote counts)");
    expect(columnDetail(lc[0], 'lists').note).toBe('');
  });

  it('percentSplit uses largest remainder', () => {
    expect(percentSplit([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentSplit([0, 0, 0])).toEqual([0, 0, 0]);
    expect(percentSplit([5, 0, 0])).toEqual([100, 0, 0]);
  });
});
