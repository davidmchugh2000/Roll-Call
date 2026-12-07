import {
  barHeights,
  binIndex,
  binWeights,
  compareToShelf,
  curveCaption,
  isWeightCurve,
  pickDots,
  placeLabels,
  sheetTitle,
  shelfGames,
  shelfSentence,
  shortName,
  weightToFraction,
  type ShelfGame,
} from '@/services/complexityChart';
import { game } from './helpers/fixtures';

const shelf = (entries: [string, string, number][]): ShelfGame[] =>
  entries.map(([id, name, weight]) => ({ id, name, weight, userRated: false }));

describe('binning', () => {
  it('maps 1-5 onto 0-1 and clamps outside it', () => {
    expect(weightToFraction(1)).toBe(0);
    expect(weightToFraction(3)).toBe(0.5);
    expect(weightToFraction(5)).toBe(1);
    expect(weightToFraction(0.4)).toBe(0);
    expect(weightToFraction(7)).toBe(1);
    expect(weightToFraction(NaN)).toBe(0);
  });

  it('puts weights in 0.1-wide bins, 5.0 in the last', () => {
    expect(binIndex(1, 40)).toBe(0);
    expect(binIndex(1.09, 40)).toBe(0);
    expect(binIndex(2.45, 40)).toBe(14);
    expect(binIndex(5, 40)).toBe(39);
  });

  it('counts weights per bin and skips unrated games', () => {
    const bins = binWeights([1.05, 1.08, 2.45, 0, 5, NaN], 40);
    expect(bins).toHaveLength(40);
    expect(bins[0]).toBe(2);
    expect(bins[14]).toBe(1);
    expect(bins[39]).toBe(1);
    expect(bins.reduce((a, b) => a + b, 0)).toBe(4);
  });

  it('scales bars to the tallest', () => {
    expect(barHeights([0, 5, 10])).toEqual([0, 0.5, 1]);
    expect(barHeights([0, 0])).toEqual([0, 0]);
  });

  it('agrees with the build script', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const script = require('../scripts/build-weight-curve.js');
    const weights = [1, 1.5, 1.99, 2.0, 2.45, 3.14, 4.99, 5];
    expect(script.binWeights(weights, 40)).toEqual(binWeights(weights, 40));
  });

  it('accepts the bundled curve file', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const curve = require('../data/weightCurve.json');
    expect(isWeightCurve(curve)).toBe(true);
    expect(curve.bins).toHaveLength(40);
    expect(curve.bins.reduce((a: number, b: number) => a + b, 0)).toBe(curve.games);
    expect(isWeightCurve({ bins: [1, -1], games: 0 })).toBe(false);
    expect(isWeightCurve(null)).toBe(false);
  });
});

describe('shelfGames', () => {
  it('uses the player\'s own complexity when set, skips expansions, friends\' and unrated games', () => {
    const games = [
      game('1', { title: 'Catan', averageWeight: 2.3 }),
      game('2', { title: 'Garage Game', source: 'custom', averageWeight: 0 }),
      game('3', { title: 'Seafarers', isExpansion: true, averageWeight: 2.5 }),
      game('4', { title: 'Friend Game', source: 'friend', averageWeight: 3 }),
      game('5', { title: 'Unrated', averageWeight: 0 }),
    ];
    expect(shelfGames(games, { '1': { manualWeight: 3 }, '2': { manualWeight: 1.5 } })).toEqual([
      { id: '1', name: 'Catan', weight: 3, userRated: true },
      { id: '2', name: 'Garage Game', weight: 1.5, userRated: true },
    ]);
    expect(shelfGames(games)).toEqual([{ id: '1', name: 'Catan', weight: 2.3, userRated: false }]);
  });
});

describe('pickDots', () => {
  const ranks: Record<string, number> = { a: 50, b: 3, c: 400, d: 10, e: 7, f: 1 };
  const rankOf = (id: string) => ranks[id];
  const s = shelf([
    ['a', 'A', 2],
    ['b', 'B', 3],
    ['c', 'C', 1.5],
    ['d', 'D', 4],
    ['e', 'E', 2.5],
    ['f', 'This game', 2.2],
    ['x', 'Unranked', 1.8],
  ]);

  it('takes the 5 best-ranked games, never the game itself', () => {
    expect(pickDots(s, 'f', rankOf).map((g) => g.id)).toEqual(['b', 'e', 'd', 'a', 'c']);
  });

  it('puts unranked games last', () => {
    expect(pickDots(s, 'f', rankOf, 10).map((g) => g.id)).toEqual(['b', 'e', 'd', 'a', 'c', 'x']);
  });
});

describe('compareToShelf and shelfSentence', () => {
  const ten = shelf([
    ['1', 'Ticket to Ride', 1.8],
    ['2', 'Codenames', 1.3],
    ['3', 'Catan', 2.3],
    ['4', 'Azul', 1.8],
    ['5', 'Pandemic', 2.4],
    ['6', 'Terraforming Mars', 3.3],
    ['7', 'Brass', 3.9],
    ['8', 'Spirit Island', 4.1],
    ['9', 'Scythe', 3.4],
    ['10', 'Gloomhaven', 3.9],
  ]);

  it('counts lighter games and names the two closest', () => {
    const cmp = compareToShelf(2.45, ten, 'wingspan');
    expect(cmp).toMatchObject({ heavier: 5, lighter: 5, total: 10 });
    expect(cmp.closest.map((g) => g.name)).toEqual(['Pandemic', 'Catan']);
    expect(shelfSentence(cmp, false)).toBe('Heavier than 5 of your 10 games. Closest on your shelf: Pandemic and Catan.');
  });

  it('leaves the game itself out when it is on the shelf', () => {
    const cmp = compareToShelf(2.3, ten, '3');
    expect(cmp.total).toBe(9);
    expect(cmp.closest.map((g) => g.name)).toEqual(['Pandemic', 'Azul']);
    expect(shelfSentence(cmp, true)).toBe('Heavier than 3 of your 9 other games. Closest on your shelf: Pandemic and Azul.');
  });

  it('breaks distance ties by BGG rank', () => {
    const ranks: Record<string, number> = { '1': 200, '4': 80 };
    const cmp = compareToShelf(1.8, ten, 'x', (id) => ranks[id]);
    expect(cmp.closest.map((g) => g.name)).toEqual(['Azul', 'Ticket to Ride']);
  });

  it('heaviest, lightest, ties and a single game', () => {
    expect(shelfSentence(compareToShelf(4.5, ten, 'x'), false)).toMatch(/^Heavier than all 10 games on your shelf\./);
    expect(shelfSentence(compareToShelf(1.0, ten, 'x'), true)).toMatch(/^Lighter than all 10 other games on your shelf\./);
    const tie = shelf([
      ['1', 'A', 2],
      ['2', 'B', 3],
    ]);
    expect(shelfSentence(compareToShelf(2, tie, 'x'), false)).toBe('Not heavier than any of your 2 games. Closest on your shelf: A and B.');
    const one = shelf([['1', 'Catan', 2.3]]);
    expect(shelfSentence(compareToShelf(3, one, 'x'), false)).toBe('Heavier than the one game on your shelf. Closest on your shelf: Catan.');
    expect(shelfSentence(compareToShelf(2, one, 'x'), true)).toBe('Lighter than the other game on your shelf. Closest on your shelf: Catan.');
  });

  it('says nothing with no other games', () => {
    expect(shelfSentence(compareToShelf(2.5, [], 'x'), false)).toBe('');
    expect(shelfSentence(compareToShelf(2.5, shelf([['x', 'Only me', 2.5]]), 'x'), true)).toBe('');
  });
});

describe('labels and text', () => {
  it('titles the sheet', () => {
    expect(sheetTitle('Wingspan', 2.45)).toBe('Complexity · Wingspan · 2.45 of 5 · Medium Light');
  });

  it('captions a measured curve with a rounded count, and a guessed one honestly', () => {
    expect(curveCaption({ games: 4987, guess: false })).toBe('Curve: about 5,000 top-ranked BGG games.');
    expect(curveCaption({ games: 312, guess: false })).toBe('Curve: about 310 top-ranked BGG games.');
    expect(curveCaption({ games: 5000, guess: true })).toMatch(/estimated/);
  });

  it('shortens long names at a subtitle or with an ellipsis', () => {
    expect(shortName('Catan')).toBe('Catan');
    expect(shortName('Twilight Imperium: Fourth Edition')).toBe('Twilight Imper…');
    expect(shortName('Pandemic Legacy: Season 1')).toBe('Pandemic Legacy');
    expect(shortName('Spirit Island')).toBe('Spirit Island');
  });

  it('drops a label that would overlap one already placed, keeping its order', () => {
    const placed = placeLabels(
      [
        { key: 'a', x: 100, lines: ['Catan'] },
        { key: 'b', x: 110, lines: ['Pandemic'] },
        { key: 'c', x: 250, lines: ['Brass'] },
      ],
      300
    );
    expect(placed.map((p) => p.key)).toEqual(['a', 'c']);
  });

  it('keeps labels inside the chart', () => {
    const [left] = placeLabels([{ key: 'a', x: 0, lines: ['Codenames'] }], 300);
    expect(left.left).toBe(0);
    const [right] = placeLabels([{ key: 'b', x: 300, lines: ['Gloomhaven', 'your rating'] }], 300);
    expect(right.left + right.width).toBe(300);
    expect(right.width).toBe(11 * 6 + 4);
  });

  it('places nothing before the chart has a width', () => {
    expect(placeLabels([{ key: 'a', x: 0, lines: ['A'] }], 0)).toEqual([]);
  });
});

describe('build script', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { parseWeights, guessCurve } = require('../scripts/build-weight-curve.js');

  it('reads averageweight per item from a /thing?stats=1 answer', () => {
    const xml = `<items termsofuse="x">
      <item type="boardgame" id="266192"><name type="primary" value="Wingspan"/>
        <statistics page="1"><ratings><averageweight value="2.4523" /></ratings></statistics></item>
      <item type="boardgame" id="13"><statistics><ratings><averageweight value="0" /></ratings></statistics></item>
      <item type="boardgame" id="99"><name value="no stats"/></item>
    </items>`;
    const w = parseWeights(xml);
    expect(w.get(266192)).toBeCloseTo(2.4523);
    expect(w.get(13)).toBe(0);
    expect(w.has(99)).toBe(false);
  });

  it('makes a right-skewed guess peaking around 1.8-2.2', () => {
    const bins: number[] = guessCurve(5000, 40);
    const peak = bins.indexOf(Math.max(...bins));
    expect(1 + peak * 0.1).toBeGreaterThanOrEqual(1.8);
    expect(1 + peak * 0.1).toBeLessThanOrEqual(2.2);
    expect(bins[39]).toBeLessThan(bins[0] + 10);
    expect(bins.slice(20).reduce((a, b) => a + b, 0)).toBeLessThan(bins.slice(0, 20).reduce((a, b) => a + b, 0));
  });
});
