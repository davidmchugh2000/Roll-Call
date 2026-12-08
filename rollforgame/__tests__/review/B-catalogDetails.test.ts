/** Review B: BGG details for the game page: entity decoding, text edits, /thing batching. */
import { decodeEntities, toCatalogDetails } from '@/services/catalogDetails';
import { parseThings } from '@/services/xmlParser';
import { fetchThingDetails } from '@/services/bggApi';
import { thingItem } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const thingXml = (desc: string) =>
  `<?xml version="1.0" encoding="utf-8"?><items termsofuse="https://boardgamegeek.com/xmlapi/termsofuse">` +
  `<item type="boardgame" id="25669"><name type="primary" sortindex="1" value="Qwirkle" />` +
  `<description>${desc}</description><yearpublished value="2006" /></item></items>`;

describe('B description decoding (BGG text must be shown as-is, entities decoded)', () => {
  it('decodes the entities BGG double-encodes, end to end through the XML parser', () => {
    const [thing] = parseThings(thingXml('Line&amp;#10;&amp;#10;Two &amp;mdash; &amp;quot;q&amp;quot; Pok&amp;eacute;mon'));
    expect(toCatalogDetails(thing).description).toBe('Line\n\nTwo — "q" Pokémon');
  });

  // FAILS: names are looked up lower-cased, so capital letters lose their case.
  it.each([
    ['&Eacute;tienne', 'Étienne'],
    ['&Uuml;ber', 'Über'],
    ['&Auml;rger', 'Ärger'],
  ])('keeps capital letters: %s -> %s', (raw, out) => {
    expect(decodeEntities(raw)).toBe(out);
  });

  // FAILS: only ~20 named entities are known; others are shown raw.
  it.each([
    ['Espa&ntilde;a', 'España'],
    ['Fran&ccedil;ais', 'Français'],
    ['Le&oacute;n', 'León'],
    ['&agrave; la carte', 'à la carte'],
    ['&euro;10 &pound;5', '€10 £5'],
    ['G&ouml;teborg &szlig;', 'Göteborg ß'],
    ['&laquo;Jeu&raquo;', '«Jeu»'],
    ['10&deg; &frac12;', '10° ½'],
  ])('decodes %s', (raw, out) => {
    expect(decodeEntities(raw)).toBe(out);
  });

  // FAILS: descriptions over 4,000 chars are cut and get a "…" (BGG text edited).
  // Review L11, not fixed yet.
  it.failing('does not shorten a long BGG description', () => {
    const long = 'word '.repeat(1500).trim(); // 7,499 chars
    expect(toCatalogDetails(thingItem('1', { description: long })).description).toBe(long);
  });

  it('copes with a thing missing most fields', () => {
    const d = toCatalogDetails({ id: '5', name: 'X' } as never);
    expect(d).toMatchObject({ id: '5', name: 'X', minPlayers: 0, maxPlayers: 0, description: '', complexity: null, designers: [] });
  });
});

describe('B /thing batching', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('asks for at most 20 ids per request and sends the token only to BGG', async () => {
    jest.useFakeTimers();
    const urls: string[] = [];
    const hosts: { url: string; auth: boolean }[] = [];
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      hosts.push({ url, auth: !!(init?.headers as Record<string, string>)?.Authorization });
      return { ok: true, status: 200, text: async () => '<items></items>' } as unknown as Response;
    }) as unknown as typeof fetch;
    const ids = Array.from({ length: 45 }, (_, i) => String(i + 1));
    const p = fetchThingDetails(ids);
    for (let i = 0; i < 10; i++) await jest.advanceTimersByTimeAsync(1000);
    await p;
    jest.useRealTimers();
    expect(urls).toHaveLength(3);
    for (const u of urls) {
      const n = new URL(u).searchParams.get('id')!.split(',').length;
      expect(n).toBeLessThanOrEqual(20);
      expect(u).toMatch(/^https:\/\/boardgamegeek\.com\/xmlapi2\/thing\?/);
    }
    expect(hosts.every((h) => h.auth)).toBe(true);
  });
});
