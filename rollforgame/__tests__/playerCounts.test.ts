// catalogDetails (for the shared poll rules) pulls in the device cache.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import { formatBestList, playerCountCard, MAX_RANGE_CHIPS } from '@/services/playerCounts';
import type { PlayerPollEntry } from '@/types/bgg';

const p = (numPlayers: string, best: number, recommended: number, notRecommended: number): PlayerPollEntry => ({
  numPlayers,
  best,
  recommended,
  notRecommended,
});

const states = (m: ReturnType<typeof playerCountCard>) => m?.chips.map((c) => `${c.label}:${c.state}`);

// Shapes like BGG's real polls for these games (numbers rounded).
const wingspan = [p('1', 100, 400, 200), p('2', 300, 900, 100), p('3', 1200, 600, 50), p('4', 900, 700, 60), p('5', 200, 700, 400), p('5+', 2, 5, 400)];
const codenames = [
  p('2', 10, 50, 300),
  p('3', 20, 150, 200),
  p('4', 500, 300, 50),
  p('5', 200, 400, 50),
  p('6', 450, 300, 40),
  p('7', 200, 400, 50),
  p('8', 500, 300, 40),
  p('8+', 100, 300, 80),
];

describe('formatBestList', () => {
  it('joins gaps with "or" and keeps runs as ranges', () => {
    expect(formatBestList(['4', '6', '8'])).toBe('4, 6 or 8');
    expect(formatBestList(['3', '4'])).toBe('3–4');
    expect(formatBestList(['2', '4', '5'])).toBe('2 or 4–5');
    expect(formatBestList(['4'])).toBe('4');
    expect(formatBestList([])).toBe('');
  });
});

describe('playerCountCard', () => {
  it('Wingspan 1–5: best 3–4, the rest good, the 5+ vote left out', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 5, poll: wingspan });
    expect(m?.bestText).toBe('Best 3–4');
    expect(m?.hasPoll).toBe(true);
    expect(states(m)).toEqual(['1:good', '2:good', '3:best', '4:best', '5:good']);
    expect(m?.accessibilityLabel).toBe('1 to 5 players. Best with 3 to 4. Recommended with 1 to 5.');
  });

  it('Codenames 2–8: gappy best counts, faded small counts, and the liked 8+ kept', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 8, poll: codenames });
    expect(m?.bestText).toBe('Best 4, 6 or 8');
    expect(states(m)).toEqual(['2:faded', '3:faded', '4:best', '5:good', '6:best', '7:good', '8:best', '8+:good']);
  });

  it('fades counts with too few votes', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 4, poll: [p('2', 1, 1, 0), p('3', 30, 10, 2), p('4', 3, 1, 0)] });
    expect(m?.bestText).toBe('Best 3');
    expect(states(m)).toEqual(['2:faded', '3:best', '4:faded']);
  });

  it('treats a poll where no count has enough votes as no poll', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 3, poll: [p('2', 1, 1, 0), p('3', 2, 0, 1)] });
    expect(m?.hasPoll).toBe(false);
    expect(m?.bestText).toBe('');
    expect(states(m)).toEqual(['2:good', '3:good']);
  });

  it('custom game: the range, all outlined, no Best text', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 5 });
    expect(m?.hasPoll).toBe(false);
    expect(m?.bestText).toBe('');
    expect(states(m)).toEqual(['2:good', '3:good', '4:good', '5:good']);
    expect(m?.accessibilityLabel).toBe('2 to 5 players.');
  });

  it('works from catalog lists alone: counts in neither list are faded', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 6, bestWith: ['4'], recommendedWith: ['3', '4', '5'] });
    expect(m?.bestText).toBe('Best 4');
    expect(states(m)).toEqual(['2:faded', '3:good', '4:best', '5:good', '6:faded']);
  });

  it('prefers the raw poll over the lists when both are given', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 5, poll: wingspan, bestWith: ['1'], recommendedWith: ['1'] });
    expect(m?.bestText).toBe('Best 3–4');
  });

  it('adds liked counts outside the box, in order', () => {
    const m = playerCountCard({ minPlayers: 3, maxPlayers: 4, bestWith: ['4'], recommendedWith: ['2', '3', '4', '5+'] });
    expect(states(m)).toEqual(['2:good', '3:good', '4:best', '5+:good']);
  });

  it('a single-count game', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 2 });
    expect(states(m)).toEqual(['2:good']);
    expect(m?.accessibilityLabel).toBe('2 players.');
  });

  it('reads a missing max as the min and a backwards range the right way round', () => {
    expect(states(playerCountCard({ minPlayers: 3, maxPlayers: 0 }))).toEqual(['3:good']);
    expect(states(playerCountCard({ minPlayers: 4, maxPlayers: 2 }))).toEqual(['2:good', '3:good', '4:good']);
  });

  it('cuts a long party-game range short with one N+ chip', () => {
    const m = playerCountCard({ minPlayers: 4, maxPlayers: 99, bestWith: ['6', '20'], recommendedWith: ['5', '6', '20'] });
    expect(m?.chips).toHaveLength(MAX_RANGE_CHIPS);
    expect(m?.chips[m.chips.length - 1]).toEqual({ label: '13+', state: 'best' });
    expect(m?.bestText).toBe('Best 6 or 20');
  });

  it('builds chips from the poll alone when the box range is unknown', () => {
    const m = playerCountCard({ minPlayers: 0, maxPlayers: 0, bestWith: ['3'], recommendedWith: ['2', '3'] });
    expect(states(m)).toEqual(['2:good', '3:best']);
  });

  it('returns null with no data at all', () => {
    expect(playerCountCard({ minPlayers: 0, maxPlayers: 0 })).toBeNull();
    expect(playerCountCard({ minPlayers: 0, maxPlayers: 0, poll: [], bestWith: [], recommendedWith: [] })).toBeNull();
  });
});
