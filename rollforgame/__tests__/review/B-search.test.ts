/**
 * Review B: as-you-type search over the bundled index.
 * Perf numbers are printed (console.log) and recorded in findings-B.md.
 */
import { performance } from 'perf_hooks';
import { getCatalogIndex, getCatalogGame, normalize, searchCatalog, searchIndex, buildSearchIndex } from '@/services/search';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const file = require('@/data/search-index.json') as { v: number; count: number; source: string; games: [number, string, number, number][] };

const names = (q: string, n = 5) => searchCatalog(q, 40).slice(0, n).map((r) => r.name);

describe('B search index file', () => {
  it('is well formed: count matches, unique positive ids, ranks 1..N ascending, credits BGG', () => {
    expect(file.games.length).toBe(file.count);
    const ids = new Set<number>();
    file.games.forEach((g, i) => {
      expect(g).toHaveLength(4);
      expect(Number.isInteger(g[0]) && g[0] > 0).toBe(true);
      expect(typeof g[1]).toBe('string');
      expect(g[1].trim()).toBe(g[1]);
      expect(g[1].length).toBeGreaterThan(0);
      expect(g[3]).toBe(i + 1);
      ids.add(g[0]);
    });
    expect(ids.size).toBe(file.count);
    expect(file.source).toMatch(/BoardGameGeek/);
  });

  it('builds the index in reasonable time (node; Hermes will be slower)', () => {
    const t0 = performance.now();
    buildSearchIndex(file.games);
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[B perf] buildSearchIndex(20k) = ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(2000);
  });
});

describe('B search behaviour', () => {
  beforeAll(() => getCatalogIndex());

  it('empty, whitespace and punctuation-only queries find nothing', () => {
    expect(searchCatalog('')).toEqual([]);
    expect(searchCatalog('   ')).toEqual([]);
    expect(searchCatalog('!!! ::: ---')).toEqual([]);
    expect(searchCatalog('🎲')).toEqual([]);
  });

  it('1-char queries return results without throwing', () => {
    for (const q of ['a', 'z', '7', 'é', 'ß']) {
      expect(() => searchCatalog(q, 40)).not.toThrow();
    }
    expect(searchCatalog('a', 40).length).toBe(40);
  });

  it('diacritics fold both ways: "pokemon" and "Pokémon"', () => {
    const plain = searchCatalog('pokemon', 40).map((r) => r.id);
    const accented = searchCatalog('Pokémon', 40).map((r) => r.id);
    expect(accented).toEqual(plain);
    expect(normalize('Pokémon')).toBe('pokemon');
    expect(normalize('Wieża Białozłota')).toBe('wieza bialozlota');
  });

  it('"Ticket to Ride: Europe" finds that exact game first, with and without punctuation', () => {
    expect(names('Ticket to Ride: Europe', 1)).toEqual(['Ticket to Ride: Europe']);
    expect(names('ticket to ride europe', 1)).toEqual(['Ticket to Ride: Europe']);
    expect(names('Ticket To Ride - Europe!!', 1)).toEqual(['Ticket to Ride: Europe']);
  });

  it('popular games come first for their prefixes', () => {
    expect(names('catan', 1)).toEqual(['Catan']);
    expect(names('brass', 2)).toContain('Brass: Birmingham');
  });

  // Failed at review (M11, fixed): the whole-title-typo tier (TIER_NEAR) outranked
  // real prefix matches, so a half-typed query showed an unrelated short title first.
  it.each([
    ['gloomh', 'Gloomhaven'],
    ['terraf', 'Terraforming Mars'],
    ['star wars', 'Star Wars'],
    ['the cast', 'The Castles of Burgundy'],
    ['great wes', 'Great Western Trail'],
  ])('as-you-type "%s" puts a game starting with %s first, not a typo match', (q, expected) => {
    const top = searchCatalog(q, 40)[0];
    expect(top.name.startsWith(expected)).toBe(true);
  });

  it('typos still find the game', () => {
    expect(names('glomhaven', 3)).toContain('Gloomhaven');
    expect(names('terrafroming mars', 1)).toEqual(['Terraforming Mars']);
  });

  it('a 10,000 char pasted query is capped and fast', () => {
    const q = 'twilight imperium '.repeat(600);
    const t0 = performance.now();
    const r = searchCatalog(q, 40);
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[B perf] 10k-char query = ${ms.toFixed(1)} ms, ${r.length} results`);
    expect(ms).toBeLessThan(500);
  });

  it('typing char by char: worst keystroke stays under 100 ms in node', () => {
    const phrases = ['twilight imperium fourth edition', 'terrafroming mars', 'the lord of the rings', 'xqzvbn kwrtpl'];
    const times: { q: string; ms: number }[] = [];
    for (const p of phrases) {
      for (let i = 1; i <= p.length; i++) {
        const q = p.slice(0, i);
        const t0 = performance.now();
        searchCatalog(q, 40);
        times.push({ q, ms: performance.now() - t0 });
      }
    }
    times.sort((a, b) => b.ms - a.ms);
    // eslint-disable-next-line no-console
    console.log(`[B perf] slowest keystrokes: ${times.slice(0, 5).map((t) => `"${t.q}" ${t.ms.toFixed(1)}ms`).join(', ')}`);
    expect(times[0].ms).toBeLessThan(100);
  });

  it('results are stable and capped at the limit', () => {
    expect(searchCatalog('war', 40)).toEqual(searchCatalog('war', 40));
    expect(searchCatalog('war', 40).length).toBeLessThanOrEqual(40);
    expect(searchIndex(getCatalogIndex(), 'war', NaN).length).toBe(30);
  });

  it('getCatalogGame finds indexed ids only', () => {
    expect(getCatalogGame('13')?.name).toBe('Catan');
    expect(getCatalogGame('999999999')).toBeUndefined();
    expect(getCatalogGame('')).toBeUndefined();
  });
});
