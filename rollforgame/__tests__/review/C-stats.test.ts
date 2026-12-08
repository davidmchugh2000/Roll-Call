jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
import { playerCountCard, formatBestList, countState, MAX_COLUMNS, BAR_UP, BAR_DOWN } from '@/services/playerCounts';
import { cleanPlayerPoll, toCatalogDetails } from '@/services/catalogDetails';
import {
  rampHeight, rampColumns, weightToFraction, shelfGames, neighbours, comparisonSentence, sentenceText,
  shortName, placeRampLabels, bandFor, sheetSubtitle, chartSummary, pickDots, effort, STEEPNESS,
} from '@/services/complexityChart';
import { game, thingItem } from '../helpers/fixtures';

const P = (numPlayers: string, best: number, recommended: number, notRecommended: number) => ({ numPlayers, best, recommended, notRecommended });
const finite = (n: number) => Number.isFinite(n);

describe('C: playerCountCard edge cases', () => {
  it('zero votes everywhere -> no poll mode, no NaN', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 4, poll: [P('2', 0, 0, 0), P('3', 0, 0, 0)] });
    expect(m).not.toBeNull();
    expect(m!.mode).toBe('none');
  });
  it('missing poll / null / junk', () => {
    expect(playerCountCard({ minPlayers: 0, maxPlayers: 0 })).toBeNull();
    expect(playerCountCard({ minPlayers: 2, maxPlayers: 4, poll: null as any })!.mode).toBe('none');
    expect(() => playerCountCard({ minPlayers: NaN, maxPlayers: Infinity, poll: [null as any, {} as any] })).not.toThrow();
  });
  it('huge counts keep heights finite and within bars', () => {
    const m = playerCountCard({ minPlayers: 1, maxPlayers: 4, poll: [P('1', 1e9, 1e9, 1e9), P('2', 1, 0, 5e9), P('3', 5, 5, 5), P('4', Number.MAX_SAFE_INTEGER, 0, 0)] })!;
    for (const c of m.columns) {
      for (const h of [c.bestUp, c.goodUp, c.noDown]) expect(finite(h)).toBe(true);
      expect(c.bestUp + c.goodUp).toBeLessThanOrEqual(BAR_UP + 1e-6);
      expect(c.noDown).toBeLessThanOrEqual(BAR_DOWN + 1e-6);
    }
  });
  it('one huge column squashes a 6-vote column to 1pt but still visible', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 3, poll: [P('2', 100000, 0, 0), P('3', 6, 0, 0)] })!;
    expect(m.columns[1].bestUp).toBeGreaterThanOrEqual(1);
  });
  it('"8+" style counts and range cut', () => {
    const m = playerCountCard({ minPlayers: 2, maxPlayers: 8, poll: [P('2', 0, 1, 20), P('8', 20, 3, 0), P('8+', 15, 2, 0)] })!;
    expect(m.columns.map((c) => c.label)).toContain('8+');
    const wide = playerCountCard({ minPlayers: 2, maxPlayers: 99, poll: [P('4', 50, 5, 0), P('99', 1, 0, 0)] })!;
    expect(wide.columns.length).toBeLessThanOrEqual(MAX_COLUMNS + 1);
    expect(wide.columns[wide.columns.length - 1].label).toMatch(/\+$/);
  });
  it('formatBestList copes with junk and duplicates', () => {
    expect(formatBestList(['4', '4', ' 4 ', ''])).toBe('4');
    expect(formatBestList(['abc', '3'])).toBe('3 or abc');
    expect(formatBestList(['8', '8+'])).toBe('8+');
  });
  it('countState with negative/NaN votes', () => {
    expect(countState({ best: -5, recommended: NaN, notRecommended: 100 })).toBe('no');
    expect(countState({ best: -5, recommended: NaN, notRecommended: 2 })).toBe('thin');
  });
  it('cleanPlayerPoll drops junk and caps entries', () => {
    const many = Array.from({ length: 100 }, (_, i) => P(String(i + 1), 1, 1, 1));
    expect(cleanPlayerPoll(many)).toHaveLength(40);
    expect(cleanPlayerPoll([P('2', -1, 0, 0), P('', 1, 1, 1), { numPlayers: '3', best: '5' }])).toEqual([]);
    expect(cleanPlayerPoll(undefined)).toEqual([]);
    expect(toCatalogDetails(thingItem('1', { playerPollData: undefined as any })).playerPollData).toEqual([]);
  });
});

describe('C: complexityChart edge cases', () => {
  it('ramp: weights 0 / missing / 5 / NaN / negative / huge', () => {
    expect(rampHeight(0)).toBe(0);
    expect(rampHeight(1)).toBe(0);
    expect(rampHeight(5)).toBeCloseTo(1, 10);
    expect(rampHeight(99)).toBeCloseTo(1, 10);
    expect(rampHeight(NaN)).toBe(0);
    expect(rampHeight(-3)).toBe(0);
    expect(rampHeight(undefined as any)).toBe(0);
    expect(weightToFraction(Infinity)).toBe(0); // Infinity -> 0 (junk-in) documented
  });
  it('k = 1.3 math: step sizes quoted in the docs', () => {
    const step = (a: number, b: number) => rampHeight(b) - rampHeight(a);
    expect(STEEPNESS).toBe(1.3);
    expect(step(2, 3)).toBeCloseTo(0.054, 2);
    expect(step(3, 4)).toBeCloseTo(0.1966, 2); // docs say 0.18
    expect(step(4, 5)).toBeCloseTo(0.73, 2);
    expect(effort(5) / effort(1)).toBeCloseTo(Math.exp(5.2), 5);
  });
  it('ramp columns strictly rising, n=0/1/negative', () => {
    expect(rampColumns(0)).toEqual([]);
    expect(rampColumns(-4)).toEqual([]);
    expect(rampColumns(1)).toHaveLength(1);
    const c = rampColumns(50);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThan(c[i - 1]);
  });
  it('empty collection / one game / all same weight', () => {
    expect(shelfGames([])).toEqual([]);
    expect(shelfGames([game('1', { averageWeight: 0 })])).toEqual([]);
    const nb0 = neighbours(2.5, [], 'x');
    expect(sentenceText(comparisonSentence(2.5, nb0))).toMatch(/^Medium/);
    const same = shelfGames([game('1', { averageWeight: 2.5, title: 'A' }), game('2', { averageWeight: 2.5, title: 'B' }), game('3', { averageWeight: 2.5, title: 'C' })]);
    const s = sentenceText(comparisonSentence(2.5, neighbours(2.5, same, 'zz')));
    expect(s).toMatch(/About as hard to learn as/);
    expect(s).not.toMatch(/undefined|NaN/);
    // the game itself on the shelf is excluded
    const one = shelfGames([game('1', { averageWeight: 2.5, title: 'Zork' })]);
    expect(sentenceText(comparisonSentence(2.5, neighbours(2.5, one, '1')))).not.toContain('Zork');
    expect(pickDots(one, '1', () => undefined)).toEqual([]);
  });
  it('manualWeight overrides; manualWeight 0 ignored', () => {
    const s = shelfGames([game('1', { averageWeight: 2 }), game('2', { averageWeight: 3 })], { '1': { manualWeight: 4 } as any, '2': { manualWeight: 0 } as any });
    expect(s.map((g) => [g.id, g.weight, g.userRated])).toEqual([['1', 4, true], ['2', 3, false]]);
  });
  it('bands boundary + subtitle + summary never NaN', () => {
    expect(bandFor(2).label).toBe('Medium');
    expect(bandFor(3.5).label).toBe('Heavy');
    expect(bandFor(NaN).label).toBe('Heavy'); // NaN falls to last band
    expect(sheetSubtitle('', 0)).not.toMatch(/NaN/);
    expect(chartSummary('G', 5, [])).not.toMatch(/NaN/);
  });
  it('shortName: short labels, collisions, empties', () => {
    expect(shortName('')).toBe('');
    expect(shortName('Catan')).toBe('Catan');
    expect(shortName('Star Wars: X-Wing Miniatures Game')).toBe('X-Wing');
    expect(shortName('The')).toBe('The');
    expect(shortName(':::')).toBeDefined();
    expect(shortName('A: B')).toBe('A');
    expect(shortName('Ticket to Ride: Europe', 15, ['Ticket to Ride: Asia'])).toBe('Europe');
    expect(shortName('x'.repeat(40)).length).toBeLessThanOrEqual(15);
    expect(shortName('Brass: Birmingham', 15, ['Brass: Lancashire'])).toBe('Birmingham');
  });
  it('shortName: two seasons on one shelf get different labels (review L17, fixed: both used to read "Pandemic Legacy")', () => {
    const a = 'Pandemic Legacy: Season 1', b = 'Pandemic Legacy: Season 2';
    expect(shortName(a, 15, [a, b])).not.toBe(shortName(b, 15, [a, b]));
  });
  it('label placement: no overlaps, zero/negative width box, 20 labels same weight', () => {
    const box = { width: 300, pad: 14, top: 10, base: 120 };
    expect(placeRampLabels([{ key: 'a', weight: 2, width: 40, height: 12 }], { ...box, width: 0 })).toEqual([]);
    expect(placeRampLabels([{ key: 'a', weight: NaN, width: 40, height: 12 }], box).length).toBeLessThanOrEqual(1);
    const items = Array.from({ length: 20 }, (_, i) => ({ key: String(i), weight: 2, width: 50, height: 12 }));
    const placed = placeRampLabels(items, box);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i], b = placed[j];
        const ov = a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
        expect(ov).toBe(false);
      }
    for (const p of placed) { expect(p.left).toBeGreaterThanOrEqual(0); expect(p.left + p.width).toBeLessThanOrEqual(box.width); }
  });
  it('label wider than the chart is dropped, not crashed', () => {
    expect(placeRampLabels([{ key: 'a', weight: 3, width: 999, height: 12 }], { width: 300, pad: 14, top: 10, base: 120 })).toEqual([]);
  });
});
