import { isMinorExpansion, mergeExpansions, orderExpansions, ownedBaseIds, stripBasePrefix } from '@/services/expansions';
import { game } from './helpers/fixtures';

const exp = (id: string, title: string, over = {}) => game(id, { title, isExpansion: true, parentGameId: '13', ...over });

describe('stripBasePrefix', () => {
  it('removes the base name prefix only', () => {
    expect(stripBasePrefix('Catan: Seafarers', 'Catan')).toBe('Seafarers');
    expect(stripBasePrefix('catan: Cities', 'Catan')).toBe('Cities');
    expect(stripBasePrefix('Seafarers of Catan', 'Catan')).toBe('Seafarers of Catan');
    expect(stripBasePrefix('Catan: ', 'Catan')).toBe('Catan:');
    expect(stripBasePrefix('Anything', '')).toBe('Anything');
  });
});

describe('mergeExpansions', () => {
  const base = { baseId: '13', baseName: 'Catan' };

  it('marks owned, dedupes by id, and sorts owned first, then newest, then by name', () => {
    const rows = mergeExpansions({
      ...base,
      ownGames: [exp('3', 'Catan: Seafarers', { yearPublished: 1997 }), game('9', { title: 'Other' })],
      friendGames: [exp('3', 'Catan: Seafarers'), exp('4', 'Catan: Cities & Knights', { yearPublished: 1998 })],
      links: [
        { id: '4', name: 'Catan: Cities & Knights' },
        { id: '5', name: 'Catan: Barbarians' },
        { id: '6', name: 'Another Add-on' },
      ],
    });
    expect(rows.map((r) => [r.id, r.name, r.year, r.owned])).toEqual([
      ['3', 'Seafarers', 1997, true],
      ['4', 'Cities & Knights', 1998, false],
      ['6', 'Another Add-on', 0, false],
      ['5', 'Barbarians', 0, false],
    ]);
  });

  it('ignores expansions of other games and the base itself, and marks a linked owned one', () => {
    const rows = mergeExpansions({
      ...base,
      ownGames: [exp('7', 'Elsewhere', { parentGameId: '99' }), exp('8', 'Linked')],
      friendGames: [],
      links: [{ id: '13', name: 'Catan' }, { id: '7', name: 'Elsewhere' }],
    });
    expect(rows.map((r) => r.id).sort()).toEqual(['7', '8']);
    expect(rows.find((r) => r.id === '7')).toMatchObject({ owned: true });
  });

  it("decodes entities in BGG's link names", () => {
    const rows = mergeExpansions({ ...base, ownGames: [], friendGames: [], links: [{ id: '2', name: 'Catan: Thunder&#039;s Edge &amp;amp; More' }] });
    expect(rows[0].name).toBe("Thunder's Edge & More");
  });

  it('is empty with no data', () => {
    expect(mergeExpansions({ ...base, ownGames: [], friendGames: [] })).toEqual([]);
  });
});

describe('isMinorExpansion', () => {
  it.each([
    'Twilight Imperium: Fourth Edition – Promo Card',
    'Catan: Mini Expansion – Oil Springs',
    'Discordant Stars (Fan expansion to Twilight Imperium: Fourth Edition)',
    'Wingspan: German Language Pack',
    'Gloomhaven: Removable Sticker Set',
    'Root: Card Sleeves',
    'Scythe: Legendary Box Insert',
    'Ark Nova: Playmat',
  ])('%s is minor', (name) => expect(isMinorExpansion(name)).toBe(true));

  it.each([
    'Twilight Imperium: Fourth Edition – Prophecy of Kings',
    "Twilight Imperium: Fourth Edition – Thunder's Edge",
    'Twilight Imperium: Fourth Edition – Twilight Codex Volume I: Ordinian',
    'Catan: Cities & Knights',
    'Wingspan: European Expansion',
    'Gloomhaven: Forgotten Circles',
  ])('%s is a real expansion', (name) => expect(isMinorExpansion(name)).toBe(false));
});

describe('orderExpansions', () => {
  const row = (id: string, over: Partial<ReturnType<typeof mergeExpansions>[number]> = {}) => ({
    id,
    name: `Exp ${id}`,
    year: 0,
    owned: false,
    thumbnail: '',
    minor: false,
    ...over,
  });

  it('owned first, then real expansions by popularity, minor ones last', () => {
    const rows = [row('a', { minor: true }), row('b'), row('c'), row('d', { owned: true }), row('e')];
    const info = { a: { ratings: 9000, year: 0 }, b: { ratings: 100, year: 0 }, c: { ratings: 5000, year: 0 } };
    expect(orderExpansions(rows, info).map((r) => r.id)).toEqual(['d', 'c', 'b', 'e', 'a']);
  });

  it('ties on popularity go newest first', () => {
    const rows = [row('old', { year: 2015 }), row('new', { year: 2024 })];
    expect(orderExpansions(rows, {}).map((r) => r.id)).toEqual(['new', 'old']);
    expect(orderExpansions([row('x'), row('y')], { x: { ratings: 0, year: 2010 }, y: { ratings: 0, year: 2020 } }).map((r) => r.id)).toEqual(['y', 'x']);
  });
});

describe('ownedBaseIds', () => {
  const base = (id: string, over = {}) => game(id, over);
  const ex = (id: string, over = {}) => game(id, { isExpansion: true, ...over });

  it('uses the saved parent when it is owned, else a base game that lists the expansion', () => {
    const m = ownedBaseIds([base('13'), base('14', { expansionIds: ['2'] }), ex('1', { parentGameId: '13' }), ex('2', { parentGameId: '99' }), ex('3', { parentGameId: '99' }), ex('4')]);
    expect([...m]).toEqual([['1', '13'], ['2', '14']]);
  });
  it('puts an expansion of an expansion under the base game, and survives a loop', () => {
    const m = ownedBaseIds([base('13'), ex('1', { parentGameId: '13' }), ex('2', { parentGameId: '1' }), ex('5', { parentGameId: '6' }), ex('6', { parentGameId: '5' })]);
    expect([...m]).toEqual([['1', '13'], ['2', '13']]);
  });
  it('copes with rows saved without expansionIds', () => {
    expect(ownedBaseIds([base('13', { expansionIds: undefined }), ex('1', { expansionIds: undefined })]).size).toBe(0);
  });
});
