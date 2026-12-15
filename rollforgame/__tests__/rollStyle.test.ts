import AsyncStorage from '@react-native-async-storage/async-storage';
import { nextPick, weightedPick, EMPTY_SESSION, type RollSession } from '@/services/rollPick';
import { drawShortlist } from '@/services/vote';
import { addPlay, type PlayLog } from '@/services/plays';
import {
  ROLL_HISTORY_KEY,
  ROLL_HISTORY_MAX,
  addToRollHistory,
  loadRollHistory,
  notRolledWeight,
  ratingWeight,
  ratingsOf,
  rollStyleCaption,
  rollWeight,
  toRollStyle,
  unplayedWeight,
  type RollStyleContext,
} from '@/services/rollStyle';
import { parseCollection, parseRating } from '@/services/xmlParser';
import { mergeCollectionWithDetails } from '@/services/bggApi';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { colItem, game, thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const DAY = 86400000;
const NOW = new Date(2026, 11, 7, 20, 0).getTime();
const ctx = (over: Partial<RollStyleContext> = {}): RollStyleContext => ({
  plays: {},
  myRatings: new Map(),
  history: [],
  now: NOW,
  ...over,
});

/** A random() that walks evenly through [0, 1) so the counts are exact. */
function sweep(n: number) {
  let i = 0;
  return () => ((i++ % n) + 0.5) / n;
}

/** How often each game comes up as a first pick of a fresh session. */
function firstPickShares(pool: ReturnType<typeof game>[], weight?: (g: ReturnType<typeof game>) => number, n = 10000) {
  const random = sweep(n);
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const id = nextPick(pool, EMPTY_SESSION, { random, weight }).pick!.bggId;
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / n]));
}

describe('weightedPick', () => {
  it('without weights is the same uniform pick as before', () => {
    const items = ['a', 'b', 'c', 'd'];
    for (const r of [0, 0.1, 0.25, 0.49, 0.5, 0.74, 0.99, 1]) {
      expect(weightedPick(items, () => r)).toBe(items[Math.min(3, Math.floor(r * 4))]);
      expect(weightedPick(items, () => r, () => 1)).toBe(items[Math.min(3, Math.floor(r * 4))]);
    }
  });

  it('picks in proportion to the weights and never rules a game out', () => {
    const shares: Record<string, number> = {};
    const random = sweep(1000);
    const w: Record<string, number> = { a: 1, b: 3, c: 0 };
    for (let i = 0; i < 1000; i++) {
      const x = weightedPick(['a', 'b', 'c'], random, (t) => w[t]);
      shares[x] = (shares[x] ?? 0) + 1;
    }
    expect(shares.a / shares.b).toBeCloseTo(1 / 3, 1);
    expect(shares.c).toBeGreaterThanOrEqual(1);
    expect(shares.c).toBeLessThan(10);
  });

  it('treats junk weights as tiny', () => {
    expect(weightedPick(['a', 'b'], () => 0.5, (t) => (t === 'a' ? NaN : 1))).toBe('b');
  });
});

describe('roll styles (B4)', () => {
  const pool = ['1', '2', '3'].map((id) => game(id));

  it('Pure random has no weights and no caption', () => {
    expect(rollWeight('random', ctx())).toBeUndefined();
    expect(rollStyleCaption('random')).toBeNull();
    expect(rollStyleCaption('unplayed')).toBe('Favoring unplayed');
    const shares = firstPickShares(pool);
    for (const id of ['1', '2', '3']) expect(shares[id]).toBeCloseTo(1 / 3, 2);
  });

  it('unknown saved styles read as Pure random', () => {
    expect(toRollStyle('topRated')).toBe('topRated');
    expect(toRollStyle('chaos')).toBe('random');
    expect(toRollStyle(undefined)).toBe('random');
  });

  it('Favor unplayed: never played highest, then longest since played', () => {
    expect(unplayedWeight(0)).toBe(1);
    expect(unplayedWeight(28)).toBeCloseTo(3);
    expect(unplayedWeight(null)).toBeGreaterThan(unplayedWeight(10000));
    expect(unplayedWeight(10000)).toBe(unplayedWeight(365));
    let plays: PlayLog = addPlay({}, '1', NOW);
    plays = addPlay(plays, '2', NOW - 28 * DAY);
    const shares = firstPickShares(pool, rollWeight('unplayed', ctx({ plays })));
    expect(shares['3']).toBeGreaterThan(shares['2']);
    expect(shares['2']).toBeGreaterThan(shares['1']);
    // 1 : 3 : ~9.2
    expect(shares['2'] / shares['1']).toBeCloseTo(3, 1);
  });

  it('Favor top rated: your rating, else the BGG average; unrated counts as a 7', () => {
    expect(ratingWeight(7)).toBe(1);
    expect(ratingWeight(9)).toBe(4);
    expect(ratingWeight(undefined)).toBe(1);
    expect(ratingWeight(42)).toBe(8);
    const games = [
      game('1', { userRating: 9, bggRating: 6 }),
      game('2', { bggRating: 8 }),
      game('3'),
    ];
    const w = rollWeight('topRated', ctx({ myRatings: ratingsOf(games) }))!;
    expect(games.map(w)).toEqual([4, 2, 1]);
    // A friend's copy: your rating when you rated it, else the BGG average, never the friend's own.
    expect(w(game('1', { source: 'friend', userRating: 2 }))).toBe(4);
    expect(w(game('7', { source: 'friend', userRating: 2, bggRating: 8 }))).toBe(2);
    const shares = firstPickShares(games, w);
    expect(shares['1'] / shares['3']).toBeCloseTo(4, 1);
  });

  it('Favor not rolled lately: the latest roll is least likely, recovering with age', () => {
    expect(notRolledWeight([], 'x')).toBe(1);
    expect(notRolledWeight(['x'], 'x')).toBeCloseTo(0.1);
    expect(notRolledWeight(['a', 'b', 'x'], 'x')).toBeGreaterThan(notRolledWeight(['x', 'a'], 'x'));
    const shares = firstPickShares(pool, rollWeight('notRolled', ctx({ history: ['1', '2'] })));
    expect(shares['3']).toBeGreaterThan(shares['2']);
    expect(shares['2']).toBeGreaterThan(shares['1']);
  });

  it('keeps the no-repeats session rules with weights on', () => {
    const w = rollWeight('unplayed', ctx({ plays: addPlay({}, '3', NOW) }))!;
    let session: RollSession = EMPTY_SESSION;
    const picks: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = nextPick(pool, session, { random: Math.random, weight: w });
      expect(r.restarted).toBe(false);
      picks.push(r.pick!.bggId);
      session = r.session;
    }
    expect(picks.sort()).toEqual(['1', '2', '3']);
    // A veto stays out, weights or not.
    const r = nextPick(pool, { seen: ['1'], vetoed: [] }, { veto: '1', random: () => 0.99, weight: () => 1 });
    expect(r.pick!.bggId).not.toBe('1');
  });

  it('Roll 3 leans the same way', () => {
    const big = ['1', '2', '3', '4', '5', '6'].map((id) => game(id));
    const heavy = (g: ReturnType<typeof game>) => (['4', '5', '6'].includes(g.bggId) ? 1000 : 1);
    const ids = drawShortlist(big, EMPTY_SESSION, 3, sweep(7), heavy).games.map((g) => g.bggId).sort();
    expect(ids).toEqual(['4', '5', '6']);
  });

  it('history keeps each game once, newest first, capped', () => {
    let h: string[] = [];
    for (let i = 0; i < ROLL_HISTORY_MAX + 5; i++) h = addToRollHistory(h, String(i));
    h = addToRollHistory(h, '20');
    expect(h).toHaveLength(ROLL_HISTORY_MAX);
    expect(h[0]).toBe('20');
    expect(h.filter((x) => x === '20')).toHaveLength(1);
  });
});

describe('ratings from the collection (B4)', () => {
  it('reads your rating and the BGG average from collection stats', () => {
    const xml = `<items><item objecttype="thing" objectid="13" subtype="boardgame"><name sortindex="1">Catan</name>
      <stats minplayers="3" maxplayers="4"><rating value="8.5"><usersrated value="1234"/><average value="7.1"/><averageweight value="2.3"/></rating></stats>
      <status own="1"/></item>
      <item objecttype="thing" objectid="14" subtype="boardgame"><name sortindex="1">Azul</name>
      <stats><rating value="N/A"><average value="7.8"/></rating></stats><status own="1"/></item></items>`;
    const [catan, azul] = parseCollection(xml);
    expect(parseRating(catan.rating)).toBe(8.5);
    expect(parseRating(catan.average)).toBe(7.1);
    expect(parseRating(azul.rating)).toBeUndefined();
    expect(catan.usersrated).toBe("1234");
    expect(parseRating('0')).toBeUndefined();
    const [entry] = mergeCollectionWithDetails([colItem("13", { rating: "8.5", average: "7.1", usersrated: "1234" })], [thingItem('13')], 'own');
    expect(entry.userRating).toBe(8.5);
    expect(entry.bggRating).toBe(7.1);
    expect(entry.bggRatingCount).toBe(1234);
  });
});

describe('roll history store (B4)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useRollHistoryStore.setState({ history: [], loaded: false });
  });

  it('a roll before loading is merged on top of the saved history, then saved', async () => {
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, JSON.stringify(['a', 'b', 7, 'a']));
    useRollHistoryStore.getState().noteRoll('c');
    await useRollHistoryStore.getState().loadHistory();
    expect(useRollHistoryStore.getState().history).toEqual(['c', 'a', 'b']);
    expect(await loadRollHistory()).toEqual(['c', 'a', 'b']);
  });

  it('bad saved data loads as empty', async () => {
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, '{oops');
    expect(await loadRollHistory()).toEqual([]);
  });

  it('a reset (Delete all my data) during a load is not undone by that load', async () => {
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, JSON.stringify(['a', 'b']));
    useRollHistoryStore.getState().noteRoll('c'); // starts a load that would merge and save
    useRollHistoryStore.getState().resetHistory();
    await AsyncStorage.removeItem(ROLL_HISTORY_KEY);
    await new Promise((r) => setTimeout(r, 10));
    expect(await AsyncStorage.getItem(ROLL_HISTORY_KEY)).toBeNull();
    expect(useRollHistoryStore.getState().history).toEqual([]);
    useRollHistoryStore.getState().noteRoll('d');
    await new Promise((r) => setTimeout(r, 10));
    expect(await loadRollHistory()).toEqual(['d']);
  });
});

describe('roll history that fails to read', () => {
  it('is never written over; the next roll reads again and merges', async () => {
    await AsyncStorage.clear();
    useRollHistoryStore.setState({ history: [], loaded: false });
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, JSON.stringify(['a', 'b']));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await useRollHistoryStore.getState().loadHistory();
    expect(useRollHistoryStore.getState().loaded).toBe(false);
    useRollHistoryStore.getState().noteRoll('z');
    await new Promise((r) => setTimeout(r, 10));
    expect(JSON.parse((await AsyncStorage.getItem(ROLL_HISTORY_KEY))!)).toEqual(['z', 'a', 'b']);
    warn.mockRestore();
  });
});
