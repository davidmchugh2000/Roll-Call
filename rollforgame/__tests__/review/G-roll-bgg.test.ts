/** Review G: roll weights, BGG queue/parsing, pull to refresh. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { nextPick, weightedPick, EMPTY_SESSION } from '@/services/rollPick';
import { drawShortlist } from '@/services/vote';
import { rollWeight, type RollStyle } from '@/services/rollStyle';
import { addPlay, type PlayLog } from '@/services/plays';
import { parseCollection, parseThings } from '@/services/xmlParser';
import * as bgg from '@/services/bggApi';
import { createRequestQueue, fetchThingDetails, fetchCollection } from '@/services/bggApi';
import { getBggToken } from '@/services/bggToken';
import { game } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('G weights', () => {
  it('weightedPick: NaN/negative/zero/Infinity/undefined weights never rule a game out', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];
    const ws: Record<string, number> = { a: NaN, b: -5, c: 0, d: Infinity, e: 1, f: undefined as any };
    const hit = new Set<string>();
    for (let k = 0; k < 20000; k++) hit.add(weightedPick(items, () => (k + 0.5) / 20000, (t) => ws[t]));
    expect([...hit].sort()).toEqual(items);
  });
  it('every style, hostile data: each game reachable', () => {
    const now = Date.now();
    const games = [
      game('1', { userRating: NaN as any }), game('2', { userRating: 10 }), game('3', { userRating: 1 }),
      game('4', { bggRating: '8' as any }), game('5', { source: 'friend' }), game('6'),
    ];
    let plays: PlayLog = addPlay({}, '1', now + 400 * DAYS); // future play
    plays = addPlay(plays, '2', now);
    plays = { ...plays, '3': { count: 1, last: null, recent: [] } };
    for (const style of ['random', 'unplayed', 'topRated', 'notRolled'] as RollStyle[]) {
      const w = rollWeight(style, { plays, myRatings: new Map(), history: games.map((g) => g.bggId), now });
      const hit = new Set<string>();
      for (let k = 0; k < 40000; k++) hit.add(weightedPick(games, () => (k + 0.5) / 40000, w).bggId);
      expect(hit.size).toBe(games.length);
      if (w) for (const g of games) { const x = w(g); expect(Number.isFinite(x)).toBe(true); expect(x).toBeGreaterThan(0); }
    }
  });
  it('empty history: notRolled weights all 1', () => {
    const w = rollWeight('notRolled', { plays: {}, myRatings: new Map(), history: [], now: 0 })!;
    expect(w(game('1'))).toBe(1);
  });
  it('veto and the live pool are respected with weights; Roll 3 returns 3 distinct', () => {
    const pool = ['1', '2', '3', '4'].map((i) => game(i));
    const w = () => 1000;
    for (let k = 0; k < 200; k++) {
      const r = nextPick(pool, EMPTY_SESSION, { veto: '1', current: '1', weight: w, random: () => k / 200 });
      expect(r.pick!.bggId).not.toBe('1');
    }
    const sl = drawShortlist(pool, EMPTY_SESSION, 3, Math.random, (g) => (g.bggId === '1' ? 1e9 : 0.0001));
    expect(new Set(sl.games.map((g) => g.bggId)).size).toBe(3);
    const only = nextPick([pool[0]], EMPTY_SESSION, { weight: () => 0 });
    expect(only.pick!.bggId).toBe('1');
  });
});
const DAYS = 86400000;

describe('G XML text stays text', () => {
  const titles = ['1830', '7 Wonders', '1960: The Making of the President', '007', '1e5', '0x10', 'Infinity', 'true', '12.50', '-1', '1,000'];
  it('collection names and ids', () => {
    const xml = `<items>${titles.map((t, i) => `<item objectid="00${i}" subtype="boardgame"><name sortindex="1">${t}</name><yearpublished>0${1990 + i}</yearpublished><status own="1"/></item>`).join('')}</items>`;
    const items = parseCollection(xml);
    expect(items.map((i) => i.name)).toEqual(titles);
    expect(items.map((i) => i.objectid)).toEqual(titles.map((_, i) => `00${i}`));
    expect(items[0].yearpublished).toBe('01990');
  });
  it('thing names (attr) and description digits', () => {
    const xml = `<items><item type="boardgame" id="0123"><name type="primary" value="1830"/><description>0042</description><yearpublished value="0"/></item></items>`;
    const [t] = parseThings(xml);
    expect(t.id).toBe('0123'); expect(t.name).toBe('1830'); expect(t.description).toBe('0042');
  });
  it('a title that is only a number with a sortindex-less name element', () => {
    const [i] = parseCollection(`<items><item objectid="1"><name>1830</name><status own="1"/></item></items>`);
    expect(i.name).toBe('1830');
  });
});

describe('G BGG queue and requests', () => {
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
  it('a throwing/never-ending-then-failing task does not block the queue', async () => {
    const q = createRequestQueue(0);
    await expect(q(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(q(async () => 5)).resolves.toBe(5);
    await expect(q(() => { throw new Error('sync throw'); })).rejects.toThrow('sync throw');
    await expect(q(async () => 6)).resolves.toBe(6);
  });
  it('/thing batches are at most 20 ids; 45 ids = 3 requests; token only in header to BGG, never logged', async () => {
    const urls: string[] = []; const hdrs: any[] = [];
    (global as any).fetch = jest.fn(async (u: string, o: any) => { urls.push(u); hdrs.push(o.headers); return { status: 200, text: async () => '<items></items>' }; });
    const spy = [jest.spyOn(console, 'log'), jest.spyOn(console, 'warn'), jest.spyOn(console, 'error')].map((s) => s.mockImplementation(() => undefined));
    jest.useFakeTimers();
    const p = fetchThingDetails(Array.from({ length: 45 }, (_, i) => String(i + 1)));
    await jest.advanceTimersByTimeAsync(10000);
    await p;
    const lens = urls.map((u) => new URL(u).searchParams.get('id')!.split(',').length);
    expect(lens).toEqual([20, 20, 5]);
    expect(urls.every((u) => u.startsWith('https://boardgamegeek.com/'))).toBe(true);
    const tok = getBggToken();
    for (const s of spy) expect(JSON.stringify(s.mock.calls)).not.toContain(tok);
    expect(hdrs[0].Authorization).toBe(`Bearer ${tok}`);
  });
  it.each([429, 503])('%s is retried with backoff', async (status) => {
    let n = 0;
    (global as any).fetch = jest.fn(async () => (++n < 3 ? { status, text: async () => '' } : { status: 200, text: async () => '<items totalitems="1"><item objectid="1" subtype="boardgame"><name>A</name><status own="1"/></item></items>' }));
    jest.useFakeTimers();
    const p = fetchCollection('bob');
    await jest.advanceTimersByTimeAsync(120000);
    expect((await p).length).toBe(1);
    expect(n).toBe(3);
    const url = ((global as any).fetch as jest.Mock).mock.calls[0][0] as string;
    expect(url).toContain('own=1');
  });
  it('202 is retried', async () => {
    let n = 0;
    (global as any).fetch = jest.fn(async () => (++n < 2 ? { status: 202, text: async () => 'Your request for this collection has been accepted' } : { status: 200, text: async () => '<items totalitems="0"></items>' }));
    jest.useFakeTimers();
    const p = fetchCollection('bob');
    await jest.advanceTimersByTimeAsync(60000);
    await expect(p).resolves.toEqual([]);
  });
  it('own=1 guard: items with own=0 in the answer are still dropped', async () => {
    (global as any).fetch = jest.fn(async () => ({ status: 200, text: async () => '<items><item objectid="1"><name>A</name><status own="0" wishlist="1"/></item><item objectid="2"><name>B</name><status own="1"/></item></items>' }));
    expect((await fetchCollection('bob')).map((i) => i.objectid)).toEqual(['2']);
  });
});
void bgg; void AsyncStorage;
