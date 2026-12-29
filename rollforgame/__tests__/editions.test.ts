import AsyncStorage from '@react-native-async-storage/async-storage';
import { editionFromLabel, editionOf, matchEdition, normalizeTitle, splitEdition } from '@/services/editionNames';
import { EDITION_MATCH_TTL_MS, editionOptions, editionSearchUrl, findEditions, parseEditionSearch, unexpectedEdition } from '@/services/editions';
import {
  abroadCount,
  bestDeals,
  defaultEditionKey,
  isPriceInfo,
  itemEdition,
  parsePriceResponse,
  PRICES_TTL_MS,
  regionForCountry,
} from '@/services/prices';
import { entryFromInfo, priceCollection, resetCollectionWorthCache } from '@/services/collectionWorth';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { brassItems, castlesItems, castlesSearch, everdellItems, hit, item, offer, response, search } from './helpers/editionsFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const US = regionForCountry('US');
const SPECIAL = 'The Castles of Burgundy: Special Edition';

describe('splitEdition', () => {
  it.each([
    ["Everdell: Collector's Edition", 'Everdell', "Collector's"],
    ['Everdell: Collector’s Edition', 'Everdell', "Collector's"],
    ['Everdell: Collectors Edition', 'Everdell', "Collector's"],
    ['Everdell: Essential Edition', 'Everdell', 'Essential'],
    ['Everdell: Essentials Edition', 'Everdell', 'Essential'],
    ['Everdell: The Complete Collection', 'Everdell', 'Complete Collection'],
    [SPECIAL, 'The Castles of Burgundy', 'Special'],
    ['The Castles of Burgundy Special Edition', 'The Castles of Burgundy', 'Special'],
    ['The Castles of Burgundy – Limited Edition', 'The Castles of Burgundy', 'Limited'],
    ['The Castles of Burgundy: 20th Anniversary Edition', 'The Castles of Burgundy', '20th Anniversary'],
    ['Viticulture Essential Edition', 'Viticulture', 'Essential'],
    ['Brass: Birmingham Deluxe', 'Brass: Birmingham', 'Deluxe'],
    ['Brass: Birmingham (Deluxe Edition)', 'Brass: Birmingham', 'Deluxe'],
    ['Foo: Tenth Anniversary', 'Foo', '10th Anniversary'],
    ['Friedrich: Anniversary Edition', 'Friedrich', 'Anniversary'],
    ['Foo Deluxe Edition (2nd Edition)', 'Foo', 'Deluxe'],
    ['Foo: Deluxe Edition (English)', 'Foo', 'Deluxe'],
    ['Foo: Deluxe Edition (EN)', 'Foo', 'Deluxe'],
    ['Foo: Deluxe Edition 2019', 'Foo', 'Deluxe'],
    ['Foo: Second Edition Deluxe', 'Foo: Second Edition', 'Deluxe'],
    ['La Granja: Deluxe Master Set', 'La Granja', 'Deluxe Master Set'],
    ['Carcassonne Big Box', 'Carcassonne', 'Big Box'],
    ['Small World 10 Year Anniversary Edition', 'Small World', '10 Year Anniversary'],
    ['Rising Sun (Kickstarter)', 'Rising Sun', 'Kickstarter'],
    ['Ultimate Werewolf: Ultimate Edition', 'Ultimate Werewolf', 'Ultimate'],
    ['Ultimate: Deluxe Edition', 'Ultimate', 'Deluxe'],
    ['Splendor: Royal Edition', 'Splendor', 'Royal'],
  ])('%s', (title, core, label) => expect(splitEdition(title)).toEqual({ core, label }));

  it.each([
    'Everdell',
    'Brass: Birmingham',
    'Gloomhaven (1st edition)',
    'Twilight Imperium: Fourth Edition',
    'War of the Ring: Second Edition',
    'Axis & Allies 1942: Second Edition',
    'Betrayal at House on the Hill 3rd Ed.',
    'Talisman: Revised 4th Edition',
    'Agricola (Revised Edition)',
    'Foo (Retail Edition)',
    'Foo: Standard Edition',
    'Foo (English)',
    '20th Century Limited: Second Edition',
    'Monopoly Deluxe America',
    '20th Century Limited',
    'Star Wars: Unlimited',
    'One Night Ultimate Werewolf',
    'Ultimate Werewolf',
    'Deluxe',
    'Deluxe Edition',
    'The Deluxe Edition',
    'Big Box',
    'Orléans: Deluxe Upgrade',
    "Orléans: Collector's Upgrade Set",
    'Everdell: Essentials Upgrade Pack',
    'Catan: Seafarers',
    'Edition',
    'Monster Truck First',
    'Hive Royal',
    '',
  ])('leaves "%s" whole', (title) => expect(splitEdition(title)).toEqual({ core: title, label: null }));
});

describe('edition labels', () => {
  it('shortens and groups them', () => {
    expect(editionFromLabel("Collector's Edition").label).toBe("Collector's");
    expect(editionFromLabel('collector’s edition').key).toBe(editionFromLabel('Collectors').key);
    expect(editionFromLabel('Essentials').key).toBe(editionFromLabel('The Essential Edition').key);
    expect(editionFromLabel('20 Year Anniversary').key).toBe(editionFromLabel('20th Anniversary Edition').key);
    expect(editionFromLabel('Deluxe Kickstarter').key).toBe(editionFromLabel('Kickstarter Deluxe').key);
    expect(editionFromLabel('English Deluxe Edition 2019')).toEqual({ key: 'deluxe', label: 'Deluxe' });
    // Not understood in full: kept as it is.
    expect(editionFromLabel('New York Edition').label).toBe('New York');
    expect(editionFromLabel('An extraordinarily long name for an edition').label.length).toBeLessThanOrEqual(28);
  });

  const PRINTINGS = [
    '2019', '2nd edition', '(1st edition)', 'Second Edition', 'Revised', 'Revised Edition', 'Retail', 'Retail Edition', 'Standard',
    'Regular Edition', 'English', 'English Edition', 'English/German', 'Multilingual', 'USA', 'US', 'en', 'gb', 'United Kingdom',
    'Germany', '3rd printing', 'English second edition 2020', 'Edition',
  ];
  it.each(PRINTINGS)('takes "%s" for a printing of the standard edition', (label) => {
    expect(editionFromLabel(label)).toEqual({ key: '', label: 'Standard' });
    // As before editions were told apart: every item in one list, no chips, no note.
    const labelled = [
      item(1, 'Foo', [], '9', [offer(50), offer(30, { stock: 'N' })]),
      item(2, 'Foo', [label], '9', [offer(40)]),
      item(3, `Foo (${label})`, { version: [label], lang: ['GB'] }, '9', [offer(45), offer(20, { country: 'DE' })]),
    ];
    for (const items of [labelled, labelled.slice(1), labelled.slice(1, 2)]) {
      const info = parsePriceResponse(response(items), '9');
      const plain = parsePriceResponse(response(items.map((i) => ({ ...i, name: 'Foo', versions: [] }))), '9');
      const totals = (i: typeof info) => bestDeals(i, ['GB'], 10, 'US', 'withShipping', false, 'US', 'Foo').map((d) => d.total);
      expect(totals(info)).toEqual(totals(plain));
      expect(entryFromInfo(info, US, 1)).toEqual(entryFromInfo(plain, US, 1));
      expect(entryFromInfo(info, US, 1, 'Foo')).toEqual(entryFromInfo(plain, US, 1, 'Foo'));
      expect(editionOptions(info, [], 'Foo', US, 'withShipping', true)).toEqual([]);
      expect(unexpectedEdition(info, 'Foo', US)).toBeNull();
    }
  });

  it('goes by the name when the label is only a printing, or another edition', () => {
    expect(editionOf({ name: 'Foo: Special Edition', edition: '2019' }).label).toBe('Special');
    expect(editionOf({ name: 'Foo: Special Edition', edition: 'Deluxe' }).label).toBe('Special');
    expect(editionOf({ name: 'Foo: 10th Anniversary Edition', edition: '10 Year Anniversary' }).label).toBe('10 Year Anniversary');
    expect(editionOf({ name: 'Foo (2nd edition)', edition: 'Deluxe' }).label).toBe('Deluxe');
    expect(matchEdition({ name: 'Foo: Deluxe Edition', edition: 'English' }, 'Foo')?.label).toBe('Deluxe');
    expect(editionOf({ name: 'Foo: Special Edition' }).label).toBe('Special');
    expect(editionOf({ name: 'Foo' }).key).toBe('');
    // A damaged cache entry
    expect(editionOf({}).key).toBe('');
  });
});

describe('versions', () => {
  it.each([
    [['Deluxe'], 'Deluxe'],
    [{ version: ["Collector's Edition"] }, "Collector's Edition"],
    [{ version: ['2019'], lang: ['DE', 'GB'] }, '2019'],
    [{ version: 'Deluxe' }, 'Deluxe'],
    [{ lang: ['GB'] }, undefined],
    [['GB', 'DE'], undefined],
    [[], undefined],
    [null, undefined],
    [undefined, undefined],
    [[5, null, ' '], undefined],
    ['x', undefined],
  ])('%j', (versions, edition) => expect(itemEdition(versions)).toBe(edition));

  it('is kept on the item, and old cached items without it are still valid', () => {
    const info = parsePriceResponse(response(brassItems()), '224517');
    expect(info.items.map((i) => i.edition)).toEqual([undefined, undefined, 'Deluxe']);
    expect('edition' in info.items[0]).toBe(false);
    expect(isPriceInfo(info)).toBe(true);
    expect(isPriceInfo({ ...info, items: [{ ...info.items[2], edition: undefined }] })).toBe(true);
    expect(isPriceInfo({ ...info, items: [{ ...info.items[2], edition: 5 }] })).toBe(false);
  });
});

describe('matchEdition', () => {
  const names = (core: string, list: (string | [string, string])[]) =>
    list.map((n) => (typeof n === 'string' ? { name: n } : { name: n[0], edition: n[1] })).filter((i) => matchEdition(i, core));

  it.each([
    ['Everdell', ['Everdell: The Complete Collection', "Everdell: Collector's Edition", 'EVERDELL – Collector’s edition']],
    ['Viticulture', ['Viticulture: Essential Edition']],
    ['The Castles of Burgundy', [SPECIAL, 'Castles of Burgundy: Limited Edition', 'The Castles of Burgundy: 20th Anniversary Edition']],
    ['Orléans', ['Orleans: Deluxe Edition']],
  ])('takes the editions of %s', (core, list) => expect(names(core, list)).toHaveLength(list.length));

  it.each([
    [
      'Everdell',
      [
        "Everdell: Silverfrost - Collector's Edition",
        "Everdell Emerland: Collector's Edition",
        'Everdell: Essentials Upgrade Pack',
        'Everdell: Big Ol’ Box of Storage',
        'Everdell: Pearlbrook',
        'Welcome to Everdell',
        'Everdell Duo',
      ],
    ],
    [
      'Viticulture',
      [
        'Viticulture Essential Edition: Upgrade Pack',
        'Folded Space: Viticulture Essential Edition (FS-VIT)',
        'Tuscany Essential Edition',
        'Viticulture: Bordeaux',
      ],
    ],
    [
      'The Castles of Burgundy',
      [
        'The Castles of Burgundy: The Dice Game',
        'The Castles of Burgundy - Special Edition: 3D Terrain Pack',
        'Folded Space: Castles of Burgundy (FS-COBv2)',
        'Laserox: Burgundy Organizer (LCOB)',
        'Les Châteaux de Bourgogne - Special Edition',
      ],
    ],
    ['Brass: Birmingham', ['ReDrewno Insert - Brass: Birmingham Deluxe Edition', 'Brass: Lancashire Deluxe Edition']],
    ['Orléans', ['Orléans: Deluxe Upgrade', "Orléans: Collector's Upgrade Set"]],
    ['', ['Deluxe Edition']],
  ])('refuses add-ons and other games for "%s"', (core, list) => expect(names(core, list)).toEqual([]));

  it('uses the API label for a name that is just the game, or that repeats it', () => {
    expect(matchEdition({ name: 'Viticulture', edition: "Collector's Edition" }, 'Viticulture')?.label).toBe("Collector's");
    expect(matchEdition({ name: "Viticulture: Winemaker's Edition", edition: "Winemaker's Edition" }, 'Viticulture')?.label).toBe("Winemaker's");
    expect(matchEdition({ name: "Viticulture: Winemaker's Edition" }, 'Viticulture')).toBeNull();
    expect(matchEdition({ name: 'Viticulture: Bordeaux', edition: 'Deluxe' }, 'Viticulture')).toBeNull();
    expect(matchEdition({ name: 'Viticulture' }, 'Viticulture')?.key).toBe('');
  });

  it('normalizes titles', () => expect(normalizeTitle('The Château’s “End”!')).toBe('chateaus end'));
});

describe('default deals', () => {
  const brass = () => parsePriceResponse(response(brassItems()), '224517');
  const totals = (...args: Parameters<typeof bestDeals>) => bestDeals(...args).map((d) => d.total);
  const pick = (info: ReturnType<typeof brass>, title?: string) => totals(info, ['GB'], 10, 'US', 'withShipping', false, 'US', title);

  it('keeps a deluxe copy out of the standard game’s deals, even when it is cheaper', () => {
    expect(pick(brass())).toEqual([63.2, 71.5]);
    const cheap = brassItems();
    cheap[2].prices = [offer(10, { country: 'CA' })];
    const info = parsePriceResponse(response(cheap), '224517');
    expect(pick(info)).toEqual([63.2, 71.5]);
    expect(abroadCount(info, ['GB'], 'US')).toBe(0);
  });

  it('goes by the name when there is no label', () => {
    expect(pick(parsePriceResponse(response(everdellItems()), '199792'))).toEqual([55]);
  });

  it('shows every edition when the standard one is not sold', () => {
    const items = brassItems();
    items[0].prices = [];
    expect(pick(parsePriceResponse(response(items), '224517'), 'Brass: Birmingham')).toEqual([176.44]);
  });

  it('on the page of an edition, is that edition, else the unlabelled one, else all', () => {
    const own = castlesItems().filter((i) => i.external_id === '363622');
    const info = (items: typeof own) => parsePriceResponse(response(items), '363622');
    expect(pick(info(own), SPECIAL)).toEqual([150]);
    expect(pick(info(own))).toEqual([150, 210]);
    const plain = item(7, 'Castles SE', [], '363622', [offer(99)]);
    expect(pick(info([own[1], plain]), SPECIAL)).toEqual([99]);
    expect(pick(info([own[1]]), SPECIAL)).toEqual([210]);
    expect(defaultEditionKey(info(own).items, SPECIAL)).toBe('special');
  });

  it('collection worth counts the same edition', async () => {
    const entry = entryFromInfo(brass(), US, 1);
    expect(entry.p).toEqual({
      'withShipping|local': 63.2,
      'withShipping|all': 63.2,
      'withoutShipping|local': 63.2,
      'withoutShipping|all': 63.2,
    });

    await AsyncStorage.clear();
    resetCollectionWorthCache();
    const limitedFirst = castlesItems().filter((i) => i.external_id === '363622');
    limitedFirst[1].prices = [offer(20)];
    const info = parsePriceResponse(response(limitedFirst), '363622');
    const deps = { peek: async () => null, fetchBatch: async () => new Map([['363622', info]]), sleep: async () => undefined };
    const entries = await priceCollection(['363622'], US, () => undefined, () => false, deps, () => SPECIAL);
    expect(entries['363622'].p['withShipping|local']).toBe(150);
  });
});

describe('editionOptions', () => {
  const options = (items: ReturnType<typeof brassItems>, bggId: string, title: string | undefined, found = [] as ReturnType<typeof brassItems>, local = true) =>
    editionOptions(
      parsePriceResponse(response(items), bggId),
      found.flatMap((f) => parsePriceResponse(response([{ ...f, external_id: '1' }]), '1').items),
      title,
      US,
      'withShipping',
      local
    ).map((o) => [o.label, o.price, o.isDefault, o.abroadOnly]);

  it('lists the page’s own first, then the rest by price', () => {
    expect(options(brassItems(), '224517', 'Brass: Birmingham')).toEqual([
      ['Standard', 63.2, true, false],
      ['Deluxe', 176.44, false, false],
    ]);
    // Both "essential" spellings are one edition, at its cheapest.
    expect(options(everdellItems(), '199792', 'Everdell')).toEqual([
      ['Standard', 55, true, false],
      ['Essential', 32, false, false],
    ]);
    const c = castlesItems();
    expect(options([c[0]], '84876', 'The Castles of Burgundy', [c[3], c[2], c[4]])).toEqual([
      ['Standard', 40, true, false],
      ['Special', 150, false, false],
      ['Limited', 210, false, false],
    ]);
  });

  it('on the page of an edition, the standard one is an option', () => {
    const c = castlesItems();
    expect(options([c[3], c[2]], '363622', SPECIAL, [c[0]])).toEqual([
      ['Special', 150, true, false],
      ['Limited', 210, false, false],
      // Found by the later search, so last.
      ['Standard', 40, false, false],
    ]);
    // A translated name under the edition's own id is that edition.
    const translated = item(7, 'Die Burgen von Burgund', [], '363622', [offer(120)]);
    expect(options([translated], '363622', SPECIAL, [c[0], c[2]])).toEqual([
      ['Special', 120, true, false],
      ['Standard', 40, false, false],
    ]);
  });

  it('is empty with nothing to choose', () => {
    expect(options([brassItems()[0]], '224517', 'Brass: Birmingham')).toEqual([]);
    expect(options([brassItems()[2]], '224517', 'Brass: Birmingham')).toEqual([]);
    expect(options([], '224517', 'Brass: Birmingham')).toEqual([]);
    // No offers, or another language
    expect(options([brassItems()[0]], '224517', 'Brass: Birmingham', [item(9, 'Brass: Birmingham', ['Deluxe'], '1')])).toEqual([]);
    const german = item(9, 'Brass: Birmingham', { version: ['Deluxe'], lang: ['DE'] }, '1', [offer(9)]);
    expect(options([brassItems()[0]], '224517', 'Brass: Birmingham', [german])).toEqual([]);
  });

  it('keeps the page’s own without a price, and leaves out other editions only sold abroad', () => {
    const abroad = item(9, 'Brass: Birmingham', ['Deluxe'], '1', [offer(80, { country: 'GB' })]);
    const here = item(8, 'Brass: Birmingham', ['Special'], '1', [offer(90)]);
    const own = item(7, 'Brass: Birmingham', [], '224517', [offer(50, { country: 'GB' })]);
    expect(options([], '224517', 'Brass: Birmingham', [abroad, here])).toEqual([
      ['Standard', null, true, false],
      ['Special', 90, false, false],
    ]);
    expect(options([own], '224517', 'Brass: Birmingham', [abroad, here])).toEqual([
      ['Standard', null, true, true],
      ['Special', 90, false, false],
    ]);
    // With nothing else to choose, no chips.
    expect(options([own], '224517', 'Brass: Birmingham', [abroad])).toEqual([]);
    // With stores abroad wanted, all of them.
    expect(options([own], '224517', 'Brass: Birmingham', [abroad, here], false)).toEqual([
      ['Standard', 50, true, false],
      ['Deluxe', 80, false, false],
      ['Special', 90, false, false],
    ]);
  });

  it('offers All when the page’s items are several editions and none is its own', () => {
    const c = castlesItems();
    expect(options([c[2], c[3]], '363622', 'Burgundy')).toEqual([
      ['All', 150, true, false],
      ['Special', 150, false, false],
      ['Limited', 210, false, false],
    ]);
    // A year is no edition: it is the page's own.
    expect(options([c[1]], '271320', 'The Castles of Burgundy', [c[2]])).toEqual([
      ['Standard', 45, true, false],
      ['Special', 150, false, false],
    ]);
  });

  it('marks a sold-out edition, after the priced ones, and leaves out one only sold abroad', () => {
    const items = [
      brassItems()[0],
      item(2, 'Brass: Birmingham', ['Special'], '224517', [offer(10, { country: 'GB' })]),
      item(3, 'Brass: Birmingham', ['Limited'], '224517', [offer(20, { stock: 'N' })]),
      brassItems()[2],
    ];
    const got = editionOptions(parsePriceResponse(response(items), '224517'), [], 'Brass: Birmingham', US, 'withShipping', true);
    expect(got.map((o) => [o.label, o.price, o.soldOut, o.abroadOnly])).toEqual([
      ['Standard', 63.2, false, false],
      ['Deluxe', 176.44, false, false],
      ['Limited', null, true, false],
    ]);
  });

  it('says when the prices are for an edition the title doesn’t name', () => {
    const only = (items: ReturnType<typeof brassItems>, title?: string) =>
      unexpectedEdition(parsePriceResponse(response(items), '224517'), title, US)?.label ?? null;
    expect(only([brassItems()[2]], 'Brass: Birmingham')).toBe('Deluxe');
    expect(only([brassItems()[2]], 'Brass: Birmingham Deluxe Edition')).toBeNull();
    expect(only([brassItems()[2]])).toBeNull();
    expect(only(brassItems(), 'Brass: Birmingham')).toBeNull();
    expect(only([], 'Brass: Birmingham')).toBeNull();
  });
});

describe('findEditions', () => {
  const fetchMock = jest.fn();
  const realFetch = globalThis.fetch;
  const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  let onSearch: () => unknown;
  let onInfo: () => unknown;
  const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));
  let clock: jest.SpyInstance;
  let now = 1_800_000_000_000;

  beforeEach(async () => {
    await AsyncStorage.clear();
    fetchMock.mockReset();
    onSearch = castlesSearch;
    onInfo = () => response(castlesItems());
    fetchMock.mockImplementation(async (url: string) => answer(url.includes('/api/search') ? onSearch() : onInfo()));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    now = 1_800_000_000_000;
    clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    clock.mockRestore();
    globalThis.fetch = realFetch;
  });
  const find = (title = 'The Castles of Burgundy', id = '84876', own = [619]) => findEditions(id, title, US, own);

  it('searches once by name, then asks for the matches in one request', async () => {
    const res = await find();
    expect(res?.items.map((i) => i.id)).toEqual([44358, 52613, 136119]);
    expect(res).toMatchObject({ currency: 'USD', savedAt: now });
    expect(urls()).toHaveLength(2);
    expect(urls()[0]).toBe(
      'https://boardgameprices.com/api/search?sitename=Roll%20For%20Game&search=The%20Castles%20of%20Burgundy%20edition&currency=USD&destination=US'
    );
    // Not its own item, the add-ons, the Dutch copy, or the other game of that name.
    expect(new URL(urls()[1]).searchParams.get('id')).toBe('44358,52613,136119');
  });

  it('on the page of an edition, finds the standard game when it is one BGG game', async () => {
    const standards = async (id619: string | null, id41782: string | null) => {
      await AsyncStorage.clear();
      onInfo = () =>
        response(castlesItems().map((i) => (i.id === 619 ? { ...i, external_id: id619 } : i.id === 41782 ? { ...i, external_id: id41782 } : i)));
      const res = await find(SPECIAL, '363622', [44358, 52613]);
      return res?.items.map((i) => i.id);
    };
    expect(await standards('84876', '84876')).toEqual([619, 41782, 136119]);
    expect(urls()[0]).toContain('search=The%20Castles%20of%20Burgundy%20edition');
    // The 1st and the 2019 game: no telling which is "the" standard one.
    expect(await standards('84876', '271320')).toEqual([136119]);
    expect(await standards('84876', null)).toEqual([136119]);
    expect(await standards(null, null)).toEqual([136119]);
    // The page's own game isn't another one's standard.
    expect(await standards('84876', '363622')).toEqual([619, 136119]);
  });

  it('a numbered edition never gets the older game as its standard', async () => {
    onSearch = () => search([hit(77, 'War of the Ring'), hit(78, 'War of the Ring', ['2004']), hit(79, 'War of the Ring: Second Edition')]);
    expect(await find('War of the Ring: Second Edition', '115746', [79])).toBeNull();
    expect(new URL(urls()[0]).searchParams.get('search')).toBe('War of the Ring: Second Edition');
    onSearch = () => search([hit(80, 'Dune', { version: ['2019'], lang: ['GB'] }), hit(81, 'Dune (2nd edition)')]);
    expect(await find('Dune', '121', [1])).toBeNull();
    expect(urls()).toHaveLength(2);
  });

  it('shares requests that are already on their way', async () => {
    const both = await Promise.all([find(), find('Castles of Burgundy')]);
    expect(both[0]?.items).toHaveLength(3);
    expect(both[1]).toEqual(both[0]);
    expect(urls()).toHaveLength(2);
  });

  it('a failed shared request can be tried again', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    expect(await Promise.all([find(), find()])).toEqual([null, null]);
    expect((await find())?.items).toHaveLength(3);
  });

  it('does not ask for prices once cancelled', async () => {
    expect(await findEditions('84876', 'The Castles of Burgundy', US, [619], () => true)).toBeNull();
    expect(urls()).toHaveLength(1);
  });

  it('makes no second request when nothing matched, and remembers that', async () => {
    onSearch = () => search([hit(1, 'Everdell Duo'), null, { id: 'x' }]);
    expect(await find('Everdell', '199792', [])).toBeNull();
    expect(await find('Everdell', '199792', [])).toBeNull();
    expect(urls()).toHaveLength(1);
  });

  it('asks about 20 items at most', async () => {
    onSearch = () => search(Array.from({ length: 30 }, (_, i) => hit(i + 1, `Everdell: ${i + 1}th Anniversary Edition`)));
    await find('Everdell', '199792', []);
    expect(new URL(urls()[1]).searchParams.get('id')!.split(',')).toHaveLength(20);
  });

  it('ignores items it did not ask for', async () => {
    onInfo = () => response([...castlesItems(), item(5, 'The Castles of Burgundy', ['Deluxe'], null, [offer(1)])]);
    expect((await find())?.items.some((i) => i.id === 5)).toBe(false);
  });

  it('caches matches for a day and prices for three hours, under the keys a delete removes', async () => {
    await find();
    await find();
    expect(urls()).toHaveLength(2);
    now += PRICES_TTL_MS;
    await find();
    expect(urls().filter((u) => u.includes('/api/search'))).toHaveLength(1);
    expect(urls()).toHaveLength(3);
    now += EDITION_MATCH_TTL_MS;
    await find();
    expect(urls().filter((u) => u.includes('/api/search'))).toHaveLength(2);
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.length).toBeGreaterThan(0);
    keys.forEach((k) => expect(k.startsWith('@rfg/cache')).toBe(true));
  });

  it('keeps an answer without offers for an hour', async () => {
    onInfo = () => response([]);
    expect((await find())?.items).toEqual([]);
    now += 59 * 60 * 1000;
    await find();
    expect(urls()).toHaveLength(2);
    now += 60 * 1000;
    await find();
    expect(urls()).toHaveLength(3);
  });

  it('asks again over damaged cache entries', async () => {
    await find();
    for (const k of await AsyncStorage.getAllKeys()) {
      if (!k.endsWith('/index')) await AsyncStorage.setItem(k, JSON.stringify({ savedAt: now, value: [{ id: 'x' }] }));
    }
    expect((await find())?.items).toHaveLength(3);
    expect(urls()).toHaveLength(4);
  });

  it('keeps a game called Index off the cache’s own index', async () => {
    onSearch = () => search([hit(1, 'Index: Deluxe Edition')]);
    await find('Index', '5', []);
    await find('Index', '5', []);
    expect(urls().filter((u) => u.includes('/api/search'))).toHaveLength(1);
  });

  it.each([
    ['search', 'offline', () => Promise.reject(new TypeError('Network request failed'))],
    ['search', 'a 500', async () => ({ ok: false, status: 500, json: async () => ({}) })],
    ['search', 'an odd shape', async () => answer({ error: 'x' })],
    ['info', 'offline', () => Promise.reject(new TypeError('Network request failed'))],
    ['info', 'an odd shape', async () => answer([])],
  ])('is null, and caches nothing, when the %s request fails: %s', async (which, _why, fail) => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/api/search') === (which === 'search') ? (fail as () => Promise<unknown>)() : answer(url.includes('/api/search') ? onSearch() : onInfo())
    );
    expect(await find()).toBeNull();
    const kept = (await AsyncStorage.getAllKeys()).filter((k) => k.includes(which === 'search' ? 'editions/' : 'editionPrices/'));
    expect(kept).toEqual([]);
  });

  it('does not pass off old prices as today’s when it can’t refresh them', async () => {
    await find();
    now += PRICES_TTL_MS + 1;
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    expect(await find()).toBeNull();
  });

  it.each(['search', 'info'])('saves nothing when all data is deleted during the %s request', async (when) => {
    fetchMock.mockImplementation(async (url: string) => {
      const isSearch = url.includes('/api/search');
      if (isSearch === (when === 'search')) {
        await AsyncStorage.clear();
        startNewDataEpoch();
      }
      return answer(isSearch ? onSearch() : onInfo());
    });
    expect(await find()).toBeNull();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
    expect(urls()).toHaveLength(when === 'search' ? 1 : 2);
  });

  it('copes with odd titles', async () => {
    expect(await find('!!!')).toBeNull();
    expect(urls()).toHaveLength(0);
    expect(() => editionSearchUrl('🎲'.repeat(200), US)).not.toThrow();
    expect(() => parseEditionSearch({ items: 5 }, 'x')).toThrow();
    expect(parseEditionSearch({ items: null }, 'x')).toEqual([]);
  });
});

describe('short, foreign and abroad labels', () => {
  it.each([
    ['KS', 'Kickstarter'],
    ['CE', "Collector's"],
    ['XL', 'XL'],
  ])('reads "%s" as an edition', (label, shown) => {
    expect(editionFromLabel(label).label).toBe(shown);
  });

  it.each(['en', 'GB', 'Englisch', 'Deutsche Ausgabe', 'North American', 'Reissue'])('reads "%s" as the standard edition', (label) => {
    expect(editionFromLabel(label).key).toBe('');
  });

  it('looks past a language version named after the edition', () => {
    expect(splitEdition('Foo: Deluxe Edition (English Version)')).toEqual({ core: 'Foo', label: 'Deluxe' });
  });

  it('says sold out, not abroad, when only a store abroad has the edition in stock', () => {
    const info = parsePriceResponse(
      response([
        item(1, 'Foo', { lang: ['GB'] }, '5', [offer(40)]),
        item(2, 'Foo', ['KS'], '5', [offer(90, { stock: 'N' }), offer(99, { country: 'DE' })]),
      ]),
      '5'
    );
    const [, ks] = editionOptions(info, [], 'Foo', regionForCountry('US'), 'withShipping', true);
    expect(ks).toMatchObject({ label: 'Kickstarter', price: null, soldOut: true, abroadOnly: false, abroadPrice: null });
  });
});

it('adds editions found later to the end, leaving the chips already shown in place', () => {
  const info = parsePriceResponse(
    response([
      item(23597, 'Everdell', { lang: ['GB'] }, '199792', [offer(80)]),
      item(163840, 'Everdell: Essential Edition', { lang: ['GB'] }, '199792', [offer(68)]),
    ]),
    '199792'
  );
  const later = parsePriceResponse(
    response([
      item(42617, 'Everdell: The Complete Collection', { lang: ['GB'] }, null, [offer(350)]),
      item(117379, "Everdell: Collector's Edition", { lang: ['GB'] }, null, [offer(114)]),
      item(5, 'Everdell: Essential Edition', { lang: ['GB'] }, null, [offer(500)]),
    ]),
    '199792'
  ).items;
  const labels = (found: typeof later) => editionOptions(info, found, 'Everdell', US, 'withShipping', true).map((o) => o.label);
  expect(labels([])).toEqual(['Standard', 'Essential']);
  expect(labels(later)).toEqual(['Standard', 'Essential', "Collector's", 'Complete Collection']);
});
