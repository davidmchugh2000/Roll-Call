import { complexityLabel } from '@/services/xmlParser';
import {
  BANDS,
  DOT_SIDES,
  GAME_SIDES,
  bandFor,
  chartSummary,
  climb,
  drawnHeight,
  STEEPNESS,
  VISUAL_LIFT,
  comparisonSentence,
  joinNames,
  crossesRamp,
  effort,
  neighbours,
  pickDots,
  placeRampLabels,
  rampPaths,
  rampHeight,
  rampX,
  rampY,
  sentenceText,
  sheetSubtitle,
  shelfGames,
  shortName,
  weightToFraction,
  type RampBox,
  type ShelfGame,
} from '@/services/complexityChart';
import { game } from './helpers/fixtures';

const shelf = (entries: [string, string, number][]): ShelfGame[] =>
  entries.map(([id, name, weight]) => ({ id, name, weight, userRated: false }));

describe('the effort ramp', () => {
  it('maps 1-5 onto 0-1 and clamps outside it', () => {
    expect(weightToFraction(1)).toBe(0);
    expect(weightToFraction(3)).toBe(0.5);
    expect(weightToFraction(5)).toBe(1);
    expect(weightToFraction(0.4)).toBe(0);
    expect(weightToFraction(7)).toBe(1);
    expect(weightToFraction(NaN)).toBe(0);
  });

  it('is (e^(k(w−1)) − 1) / (e^(4k) − 1) with k = 1.0, from 0 at weight 1 to 1 at weight 5', () => {
    expect(STEEPNESS).toBe(1.0);
    expect(effort(1)).toBe(1);
    expect(effort(3)).toBeCloseTo(Math.exp(2));
    for (const w of [1.5, 2.3, 3.2, 3.9, 4.6]) expect(rampHeight(w)).toBeCloseTo((Math.exp(w - 1) - 1) / (Math.exp(4) - 1), 10);
    expect(rampHeight(2.3)).toBeCloseTo(0.05, 2);
    expect(rampHeight(3.2)).toBeCloseTo(0.15, 2);
    expect(rampHeight(3.9)).toBeCloseTo(0.32, 2);
    expect(rampHeight(1)).toBe(0);
    expect(rampHeight(5)).toBeCloseTo(1);
    expect(rampHeight(9)).toBeCloseTo(1);
    expect(rampHeight(0)).toBe(0);
  });

  it('only rises, and rises faster the heavier it gets', () => {
    let last = -1;
    let lastStep = -1;
    for (let w = 1; w <= 5.0001; w += 0.25) {
      const h = rampHeight(w);
      expect(h).toBeGreaterThan(last);
      if (last >= 0) {
        expect(h - last).toBeGreaterThan(lastStep);
        lastStep = h - last;
      }
      last = h;
    }
    // 4 to 5 is a different world from 2 to 3.
    expect(climb(2, 3)).toBeCloseTo(0.087, 2);
    expect(climb(4, 5)).toBeCloseTo(0.644, 2);
    expect(climb(4, 5)).toBeGreaterThanOrEqual(7 * climb(2, 3));
    // Low at first: a medium-light game is still under a tenth of the way up.
    expect(rampHeight(2.45)).toBeLessThan(0.1);
  });

  it('always rises, and rises faster at every step, from 1 to 5 (drawn curve too)', () => {
    const box = { width: 340, pad: 12, top: 24, base: 170 };
    let prevH = -Infinity;
    let prevStep = 0;
    let prevY = Infinity;
    let prevDrop = 0;
    for (let i = 0; i <= 400; i++) {
      const w = 1 + i * 0.01;
      const h = rampHeight(w);
      const y = rampY(w, box);
      if (i > 0) {
        expect(h).toBeGreaterThan(prevH);
        expect(y).toBeLessThan(prevY);
        if (i > 1) {
          expect(h - prevH).toBeGreaterThan(prevStep);
          expect(prevY - y).toBeGreaterThan(prevDrop - 1e-9);
        }
        prevStep = h - prevH;
        prevDrop = prevY - y;
      }
      prevH = h;
      prevY = y;
    }
    // No plateau at the start: the first step is already a real rise.
    expect(rampHeight(1.5)).toBeGreaterThan(0.01);
  });

  it('gets steep from about 3.6: from there it climbs faster than its average slope', () => {
    const slope = (w: number) => (rampHeight(w + 0.001) - rampHeight(w - 0.001)) / 0.002;
    const average = 1 / 4;
    expect(slope(3.5)).toBeLessThan(average);
    expect(slope(3.7)).toBeGreaterThan(average);
    // Heavy games (3.6 up) take over three quarters of the climb.
    expect(1 - rampHeight(3.6)).toBeGreaterThan(0.75);
  });

  it('draws the ramp as vector paths: a curve rising left to right, and its area closed on the baseline', () => {
    const box = { width: 340, pad: 12, top: 24, base: 170 };
    const { line, area } = rampPaths(box, 8);
    const pts = line.slice(1).split('L').map((p) => p.split(',').map(Number));
    expect(pts).toHaveLength(9);
    expect(pts[0]).toEqual([12, Math.round(rampY(1, box) * 100) / 100]);
    expect(pts[8][0]).toBe(328);
    expect(pts[8][1]).toBeCloseTo(rampY(5, box), 1);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i][0]).toBeGreaterThan(pts[i - 1][0]);
      expect(pts[i][1]).toBeLessThan(pts[i - 1][1]); // y grows down: rising
    }
    expect(area.startsWith(line)).toBe(true);
    expect(area.endsWith(`L${rampX(5, box)},170L12,170Z`)).toBe(true);
    expect(rampPaths({ ...box, width: 0 })).toEqual({ line: '', area: '' });
  });

  it('draws a lift under light games without breaking order or the top', () => {
    expect(drawnHeight(0)).toBe(VISUAL_LIFT);
    expect(drawnHeight(1)).toBeCloseTo(1);
    expect(drawnHeight(0.03)).toBeGreaterThan(drawnHeight(0));
    const box: RampBox = { width: 340, pad: 12, top: 24, base: 170 };
    expect(box.base - rampY(1, box)).toBeGreaterThanOrEqual(6);
    // Catan and Codenames dots (13 across) don't sit on top of each other.
    expect(rampY(1.27, box) - rampY(2.29, box)).toBeGreaterThan(0);
    expect(rampY(1, box)).toBeGreaterThan(rampY(1.5, box));
  });
});

describe('bands', () => {
  it("uses the Roll chips' five labels and cutoffs, a boundary going to the heavier band", () => {
    expect(BANDS.map((b) => `${b.label}: ${b.words}`)).toEqual([
      'Light: quick teach',
      'Medium Light: a short teach',
      'Medium: one rules read',
      'Medium Heavy: a long teach',
      'Heavy: an evening to learn',
    ]);
    expect(BANDS.map((b) => [b.from, b.to])).toEqual([[1, 2], [2, 2.5], [2.5, 3.1], [3.1, 3.8], [3.8, 5]]);
    expect(bandFor(1).label).toBe('Light');
    expect(bandFor(1.99).label).toBe('Light');
    expect(bandFor(2).label).toBe('Medium Light');
    expect(bandFor(3.09).label).toBe('Medium');
    expect(bandFor(3.6).label).toBe('Medium Heavy');
    expect(bandFor(3.8).label).toBe('Heavy');
    expect(bandFor(5).label).toBe('Heavy');
    expect(bandFor(0.5).label).toBe('Light');
    expect(bandFor(6).label).toBe('Heavy');
  });

  it('every weight gets the same word on the chart as on the Roll chips and badges', () => {
    for (let w = 0.5; w <= 5.5; w += 0.01) expect(bandFor(w).label).toBe(complexityLabel(w));
  });
});

describe('shelfGames', () => {
  it("uses the player's own complexity when set, skips expansions, friends' and unrated games", () => {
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

  it('with spacing, skips a dot crowding another (or this game) and takes the next best instead', () => {
    const box = { width: 340, pad: 12, top: 24, base: 170 };
    const crowd = shelf([
      ['p', 'Top', 3.0],
      ['q', 'Twin of Top', 3.02], // right on top of Top
      ['r', 'Next to this game', 2.21], // on this game's marker
      ['s', 'Far', 4.2],
      ['t', 'Light', 1.4],
      ['u', 'Mid', 2.6],
      ['v', 'Spare', 1.9],
    ]);
    const order: Record<string, number> = { p: 1, q: 2, r: 3, s: 4, t: 5, u: 6, v: 7 };
    const picked = pickDots(crowd, 'f', (id) => order[id], 5, { box, gameWeight: 2.2, minGap: 19.5 });
    expect(picked.map((g) => g.id)).toEqual(['p', 's', 't', 'u', 'v']);
    const pts = [[rampX(2.2, box), rampY(2.2, box)], ...picked.map((g) => [rampX(g.weight, box), rampY(g.weight, box)])];
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])).toBeGreaterThanOrEqual(19.5);
    // Before the chart has a width, it falls back to rank order.
    expect(pickDots(crowd, 'f', (id) => order[id], 3, { box: { ...box, width: 0 }, gameWeight: 2.2, minGap: 19.5 }).map((g) => g.id)).toEqual(['p', 'q', 'r']);
  });
});

describe('neighbours and the sentence', () => {
  const mine = shelf([
    ['178900', 'Codenames', 1.27],
    ['230802', 'Azul', 1.76],
    ['13', 'Catan', 2.29],
    ['167791', 'Terraforming Mars', 3.26],
    ['174430', 'Gloomhaven', 3.91],
  ]);
  const say = (weight: number, s = mine, id = 'x') => sentenceText(comparisonSentence(weight, neighbours(weight, s, id)));

  it('Wingspan: a small step up from Catan, Terraforming Mars much bigger', () => {
    expect(neighbours(2.45, mine, '266192')).toMatchObject({ lighter: { name: 'Catan' }, heavier: { name: 'Terraforming Mars' } });
    const parts = comparisonSentence(2.45, neighbours(2.45, mine, '266192'));
    expect(sentenceText(parts)).toBe('A small step up from Catan. Terraforming Mars is a much bigger climb.');
    expect(parts.filter((p) => p.strong).map((p) => p.text)).toEqual(['Catan', 'Terraforming Mars']);
  });

  it('Terraforming Mars between Catan and Gloomhaven: a small step up, then a much bigger climb', () => {
    const two = shelf([['13', 'Catan', 2.3], ['174430', 'Gloomhaven', 3.9]]);
    // Catan to 3.2 is 0.10 of the ramp, 3.2 to Gloomhaven 0.17: over 1.6x, and over the 0.12 big line.
    expect(climb(2.3, 3.2)).toBeLessThan(0.12);
    expect(climb(3.2, 3.9)).toBeGreaterThanOrEqual(0.12);
    expect(say(3.2, two)).toBe('A small step up from Catan. Gloomhaven is a much bigger climb.');
  });

  it('measures steps up the ramp, so the same weight gap is bigger among heavy games', () => {
    // 0.5 between light games is small; 0.5 between heavy ones is big.
    expect(say(1.8, shelf([['1', 'A', 1.3]]))).toBe('A small step up from A. Nothing on your shelf is heavier.');
    expect(say(4.3, shelf([['1', 'B', 3.8]]))).toBe('A big step up from B. Nothing on your shelf is heavier.');
  });

  it('heaviest and lightest on the shelf', () => {
    expect(say(4.5)).toBe('A big step up from Gloomhaven. Nothing on your shelf is heavier.');
    expect(say(1.1)).toBe('About as hard to learn as Codenames, the lightest game on your shelf.');
    expect(say(1.1, shelf([['1', 'Brass', 3.9]]))).toBe('Lighter than anything on your shelf. Brass is a big climb up.');
  });

  it('the same weight, the same climb, and another big climb', () => {
    expect(say(2.29, mine, 'x')).toBe('About as hard to learn as Catan. Terraforming Mars is a much bigger climb.');
    expect(say(2.25)).toBe('A small step up from Azul, and about as hard to learn as Catan.');
    expect(say(2, shelf([['1', 'Low', 1.8], ['2', 'High', 2.3]]))).toBe('About as hard to learn as Low. High is a small step further.');
    expect(say(3.6)).toBe('A small step up from Terraforming Mars. Gloomhaven is a small step further.');
    // A big step up (0.13 of the ramp), then 0.22 more: big, but under twice as big.
    const high = shelf([['1', 'Low', 3.3], ['2', 'High', 4.4]]);
    expect(say(3.9, high)).toBe('A big step up from Low. High is another big climb.');
    // Up 0.09 from Low, then 0.15 more: over 1.6 times as big, so "much bigger".
    const near = shelf([['1', 'Low', 3], ['2', 'High', 4]]);
    expect(climb(3, 3.5)).toBeCloseTo(0.089, 2);
    expect(climb(3.5, 4)).toBeCloseTo(0.148, 2);
    expect(say(3.5, near)).toBe('A small step up from Low. High is a much bigger climb.');
  });

  it('says games that are about the same once, as one sentence', () => {
    const two = shelf([['1', 'Creature Caravan', 2.98], ['2', 'Star Wars: X-Wing Miniatures Game', 3.0]]);
    // One lighter and one heavier, both within "about the same".
    expect(say(2.99, two)).toBe('About as hard to learn as Creature Caravan and Star Wars: X-Wing Miniatures Game.');
    expect(sentenceText(comparisonSentence(2.99, neighbours(2.99, two, 'x')))).not.toMatch(/\.\s/);
    // One game only.
    expect(say(2.99, shelf([['1', 'Creature Caravan', 2.98]]))).toBe('About as hard to learn as Creature Caravan, the heaviest game on your shelf.');
    // Three or more.
    const three = shelf([['1', 'A', 2.98], ['2', 'B', 3.0], ['3', 'C', 2.99]]);
    expect(neighbours(2.99, three, 'x').alsoSame).toHaveLength(1);
    expect(say(2.99, three)).toMatch(/^About as hard to learn as \w, \w and \w\.$/);
    // Same on one side only, a step on the other.
    expect(say(2.99, shelf([['1', 'Low', 2.0], ['2', 'Near', 3.0]]))).toBe('A small step up from Low, and about as hard to learn as Near.');
  });

  it('joins names with commas and "and"', () => {
    expect(sentenceText(joinNames(['A']))).toBe('A');
    expect(sentenceText(joinNames(['A', 'B']))).toBe('A and B');
    expect(sentenceText(joinNames(['A', 'B', 'C']))).toBe('A, B and C');
    expect(joinNames(['A', 'B']).filter((p) => p.strong)).toHaveLength(2);
  });

  it('leaves the game itself out, and breaks ties by BGG rank', () => {
    expect(neighbours(2.29, mine, '13').lighter?.name).toBe('Azul');
    const twins = shelf([
      ['1', 'Ticket to Ride', 1.8],
      ['2', 'Azul', 1.8],
    ]);
    const ranks: Record<string, number> = { '1': 200, '2': 80 };
    expect(neighbours(2, twins, 'x', (id) => ranks[id]).lighter?.name).toBe('Azul');
  });

  it('with nothing on the shelf, describes the band', () => {
    expect(say(2.45, [])).toBe('Medium Light: a short teach.');
    expect(say(4.2, shelf([['x', 'Only me', 4.2]]), 'x')).toBe('Heavy: an evening to learn.');
  });
});

describe('labels and text', () => {
  it('subtitles the sheet', () => {
    expect(sheetSubtitle('Wingspan', 2.45)).toBe('Wingspan · 2.45 of 5 · Medium Light');
  });

  it('summarises the chart for screen readers', () => {
    expect(chartSummary('Wingspan', 2.45, shelf([['13', 'Catan', 2.29]]))).toBe(
      'Effort to learn rises steeply with BGG complexity. Wingspan sits at 2.45, low on the curve: a short teach. Your games: Catan 2.3.'
    );
    expect(chartSummary('Brass', 3.87, [])).toMatch(/partway up the curve: an evening to learn\.$/);
    expect(chartSummary('Mage Knight', 4.3, [])).toMatch(/high on the curve/);
  });

  it('shortens names to the part that tells the game apart', () => {
    expect(shortName('Catan')).toBe('Catan');
    expect(shortName('Star Wars: X-Wing Miniatures Game')).toBe('X-Wing');
    expect(shortName('Twilight Imperium: Fourth Edition')).toBe('Twilight Imper…');
    expect(shortName('Twilight Imperium: Fourth Edition', 20)).toBe('Twilight Imperium');
    expect(shortName('Pandemic Legacy: Season 1')).toBe('Pandemic Legacy');
    expect(shortName('The Lord of the Rings: The Card Game', 20)).toBe('Lord of the Rings');
    expect(shortName('Ticket to Ride: Europe')).toBe('Ticket to Ride');
    expect(shortName('Brass: Birmingham')).toBe('Brass');
    expect(shortName('Heat: Pedal to the Metal')).toBe('Heat');
    expect(shortName('Brass: Birmingham', 15, ['Brass: Birmingham', 'Brass: Lancashire'])).toBe('Birmingham');
    expect(shortName('Catan (2015 Edition)')).toBe('Catan');
    expect(shortName('Carcassonne – The Board Game')).toBe('Carcassonne');
    expect(shortName('Wingspan - Oceania')).toBe('Wingspan');
    expect(shortName('Dominion: Big Box Edition')).toBe('Dominion');
  });

  it('prefers the part after the colon when another chart name shares the prefix', () => {
    expect(shortName('Ticket to Ride: Europe', 15, ['Ticket to Ride: Europe', 'Ticket to Ride: Nordic Countries'])).toBe('Europe');
    expect(shortName('Ticket to Ride: Europe', 15, ['Ticket to Ride: Europe', 'Catan'])).toBe('Ticket to Ride');
  });

  it('truncates with an ellipsis only as a last resort', () => {
    expect(shortName('Terraforming Mars Ares Expedition Deluxe')).toBe('Terraforming M…');
    expect(shortName('Gloomhaven')).toBe('Gloomhaven');
  });
});

describe('placeRampLabels', () => {
  const box: RampBox = { width: 340, pad: 12, top: 24, base: 170 };
  const dotAt = (w: number, size = 13) => ({ left: rampX(w, box) - size / 2, top: rampY(w, box) - size / 2, width: size, height: size });
  const overlap = (a: { left: number; top: number; width: number; height: number }, b: typeof a) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

  it('puts the ramp at the right place: low and flat at the left, high at the right', () => {
    expect(rampX(1, box)).toBe(12);
    expect(rampX(5, box)).toBe(328);
    expect(rampY(1, box)).toBeCloseTo(170 - VISUAL_LIFT * 146);
    expect(rampY(1, box)).toBeLessThan(170);
    expect(rampY(5, box)).toBeCloseTo(24);
  });

  it("places the mockup's five games with no overlaps, off the ramp line, inside the chart", () => {
    const ws = { codenames: 1.27, azul: 1.76, catan: 2.29, tm: 3.26, gloom: 3.91 };
    const dots = Object.values(ws).map((w) => dotAt(w));
    const [g] = placeRampLabels([{ key: 'game', weight: 2.45, width: 100, height: 16, sides: GAME_SIDES }], box, [dotAt(2.45), ...dots]);
    expect(g.side).toBe('mast');
    expect(g.leader).toMatchObject({ left: rampX(2.45, box) - 1, top: g.top + g.height + 1 });
    const placed = placeRampLabels(
      Object.entries(ws).map(([key, weight]) => ({ key, weight, width: key.length * 7 + 4, height: 15 })),
      box,
      [dotAt(2.45), ...dots, g, g.leader!]
    );
    const all = [g, ...placed];
    const leaders = all.flatMap((l) => (l.leader ? [l.leader] : []));
    for (const a of all) for (const l of leaders) if (l !== a.leader) expect(overlap(a, l)).toBe(false);
    for (const a of all) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.left + a.width).toBeLessThanOrEqual(box.width);
      expect(a.top).toBeGreaterThanOrEqual(0);
      expect(a.top + a.height).toBeLessThanOrEqual(box.base);
      expect(crossesRamp(a, box)).toBe(false);
      for (const b of all) if (a !== b) expect(overlap(a, b)).toBe(false);
      for (const d of [dotAt(2.45), ...dots]) expect(overlap(a, d)).toBe(false);
    }
    // Catan sits right beside Wingspan's mast and Azul's label: no room, so its label goes (the dot stays).
    expect(placed.map((p) => p.key)).toEqual(['codenames', 'azul', 'tm', 'gloom']);
  });

  it('tries the next side when one is taken, and drops a label with no free side', () => {
    const blocker = { left: 0, top: 0, width: box.width, height: box.base };
    expect(placeRampLabels([{ key: 'a', weight: 2, width: 40, height: 15 }], box, [blocker])).toEqual([]);
    const first = placeRampLabels([{ key: 'a', weight: 2, width: 40, height: 15 }], box)[0];
    expect(first.side).toBe(DOT_SIDES[0]);
    const both = placeRampLabels(
      [
        { key: 'a', weight: 2, width: 40, height: 15 },
        { key: 'b', weight: 2.3, width: 40, height: 15 },
      ],
      box
    );
    expect(both.map((p) => p.key)).toEqual(['a', 'b']);
    expect(both[1].side).not.toBe('above');
    expect(overlap(both[0], both[1])).toBe(false);
    // Labels stacked high get a line down to their point; ones beside it don't.
    const stacked = placeRampLabels([{ key: 'a', weight: 2, width: 40, height: 15, sides: ['aboveHigher'] }], box)[0];
    expect(stacked.leader?.height).toBeGreaterThan(20);
    expect(first.leader).toBeNull();
  });

  it('keeps labels inside the chart at the ends of the ramp', () => {
    const [left] = placeRampLabels([{ key: 'a', weight: 1, width: 60, height: 15 }], box);
    expect(left.left).toBeGreaterThanOrEqual(0);
    const [right] = placeRampLabels([{ key: 'b', weight: 5, width: 60, height: 15 }], box);
    expect(right.left + right.width).toBeLessThanOrEqual(box.width);
    expect(crossesRamp(right, box)).toBe(false);
  });

  it('places nothing before the chart has a width', () => {
    expect(placeRampLabels([{ key: 'a', weight: 2, width: 10, height: 10 }], { ...box, width: 0 })).toEqual([]);
  });
});
