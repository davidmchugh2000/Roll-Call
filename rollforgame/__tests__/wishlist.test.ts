import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseCollection } from '@/services/xmlParser';
import { fetchWishlistItems } from '@/services/bggApi';
import {
  getWishlist,
  groupByPriority,
  isWishlist,
  toPriority,
  toWishlistItems,
  type WishlistItem,
} from '@/services/wishlist';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { colItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/secrets', () => ({ BGG_API_TOKEN: 'test-token' }), { virtual: true });

const XML = `<?xml version="1.0"?><items totalitems="3">
<item objecttype="thing" objectid="174430" subtype="boardgame"><name sortindex="1">Gloomhaven</name><yearpublished>2017</yearpublished><thumbnail>https://cf.geekdo-images.com/g.jpg</thumbnail><status own="0" wishlist="1" wishlistpriority="1"/></item>
<item objecttype="thing" objectid="13" subtype="boardgame"><name sortindex="1">Catan</name><yearpublished>1995</yearpublished><status own="1" wishlist="0"/></item>
<item objecttype="thing" objectid="266192" subtype="boardgame"><name sortindex="1">Wingspan &amp;amp; Friends</name><status own="0" wishlist="1" wishlistpriority="4"/></item>
</items>`;

const it_ = (id: string, title: string, priority: 1 | 2 | 3 | 4 | 5): WishlistItem => ({ bggId: id, title, year: 2020, thumbnail: '', priority });

describe('parseCollection: wishlist status', () => {
  it('reads wishlist and wishlistpriority', () => {
    const rows = parseCollection(XML);
    expect(rows.map((r) => [r.objectid, r.wishlist, r.wishlistpriority])).toEqual([
      ['174430', true, 1],
      ['13', false, 0],
      ['266192', true, 4],
    ]);
  });
});

describe('fetchWishlistItems', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });
  it('asks BGG for the wishlist only and keeps only wishlisted rows', async () => {
    const fetchMock = jest.fn(async () => ({ status: 200, text: async () => XML }) as unknown as Response);
    global.fetch = fetchMock as unknown as typeof fetch;
    const rows = await fetchWishlistItems('Al ice');
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('/collection?username=Al%20ice&wishlist=1&stats=1');
    expect(url).not.toContain('own=1');
    expect(rows.map((r) => r.objectid)).toEqual(['174430', '266192']);
  });
});

describe('toPriority', () => {
  it('keeps 1-5 and falls back to 3 (BGG default)', () => {
    expect([1, 2, 5, '4'].map(toPriority)).toEqual([1, 2, 5, 4]);
    expect([0, 6, -1, 2.5, 'x', undefined, null, NaN].map(toPriority)).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
  });
});

describe('toWishlistItems', () => {
  it('maps rows, skips bad ids and duplicates, decodes titles', () => {
    const items = toWishlistItems([
      ...parseCollection(XML).filter((r) => r.wishlist),
      colItem('174430', { name: 'Dup' }),
      colItem('custom-1'),
      colItem('', { name: 'No id' }),
    ]);
    const noStats = { minPlayers: 0, maxPlayers: 0, minPlaytime: 0, maxPlaytime: 0, rating: undefined, rank: undefined };
    expect(items).toEqual([
      { bggId: '174430', title: 'Gloomhaven', year: 2017, thumbnail: 'https://cf.geekdo-images.com/g.jpg', priority: 1, ...noStats },
      { bggId: '266192', title: 'Wingspan & Friends', year: 0, thumbnail: '', priority: 4, ...noStats },
    ]);
  });
  it('gives an untitled game a name', () => {
    expect(toWishlistItems([colItem('5', { name: '' })])[0].title).toBe('Game 5');
  });
});

describe('wishlist stats (stats=1)', () => {
  const rankRow = (name: string, value: string) => `<rank type="x" id="1" name="${name}" value="${value}"/>`;
  const statsItem = (id: string, attrs: string, average: string, ranks: string) =>
    `<item objecttype="thing" objectid="${id}" subtype="boardgame"><name sortindex="1">G${id}</name>` +
    `<stats ${attrs}><rating value="N/A"><usersrated value="10"/><average value="${average}"/><ranks>${ranks}</ranks></rating></stats>` +
    `<status own="0" wishlist="1" wishlistpriority="2"/></item>`;
  const parse = (...rows: string[]) => toWishlistItems(parseCollection(`<items totalitems="${rows.length}">${rows.join('')}</items>`));
  const ALL = 'minplayers="1" maxplayers="4" minplaytime="60" maxplaytime="120"';

  it('reads players, play time, rating and the overall rank among several rank rows', () => {
    const [it0] = parse(statsItem('1', ALL, '8.61', rankRow('strategygames', '3') + rankRow('boardgame', '42') + rankRow('thematic', '1')));
    expect(it0).toMatchObject({ minPlayers: 1, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120, rating: 8.61, rank: 42 });
  });

  it('reads the rank from a single rank row', () => {
    expect(parse(statsItem('1', ALL, '7', rankRow('boardgame', '7')))[0].rank).toBe(7);
  });

  it('has no rank when "Not Ranked" or only in a sub list, and no rating for 0', () => {
    const items = parse(
      statsItem('1', ALL, '0', rankRow('boardgame', 'Not Ranked')),
      statsItem('2', ALL, '7', rankRow('familygames', '5'))
    );
    expect(items.map((i) => i.rank)).toEqual([undefined, undefined]);
    expect(items[0].rating).toBeUndefined();
  });

  it('gives 0, not 1, for players BGG leaves out', () => {
    const [it0] = parse(statsItem('1', 'maxplaytime="90"', '7', ''));
    expect(it0).toMatchObject({ minPlayers: 0, maxPlayers: 0, minPlaytime: 0, maxPlaytime: 90 });
  });

  it('uses the minimum when a maximum is missing', () => {
    const [it0] = parse(statsItem('1', 'minplayers="2" minplaytime="30"', '7', ''));
    expect(it0).toMatchObject({ minPlayers: 2, maxPlayers: 2, minPlaytime: 30, maxPlaytime: 30 });
  });
});

describe('groupByPriority', () => {
  it('orders Must have first, A-Z inside, leaves out empty groups', () => {
    const groups = groupByPriority([it_('1', 'Zoo', 3), it_('2', 'Azul', 3), it_('3', 'Brass', 1), it_('4', 'Nope', 5)]);
    expect(groups.map((g) => [g.title, g.items.map((i) => i.title)])).toEqual([
      ['Must have', ['Brass']],
      ['Like to have', ['Azul', 'Zoo']],
      ["Don't buy this", ['Nope']],
    ]);
  });
  it('is empty for no items', () => {
    expect(groupByPriority([])).toEqual([]);
  });
});

describe('isWishlist', () => {
  it('accepts good lists and rejects junk', () => {
    expect(isWishlist([])).toBe(true);
    expect(isWishlist([it_('1', 'A', 2)])).toBe(true);
    expect(isWishlist(null)).toBe(false);
    expect(isWishlist({})).toBe(false);
    expect(isWishlist([{ ...it_('1', 'A', 2), priority: 9 }])).toBe(false);
    expect(isWishlist([{ ...it_('x', 'A', 2) }])).toBe(false);
    expect(isWishlist([{ bggId: '1' }])).toBe(false);
  });
});

describe('getWishlist', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });
  const rows = () => parseCollection(XML).filter((r) => r.wishlist);

  it('fetches once, then serves the device cache; username case does not matter', async () => {
    const fetchRows = jest.fn(async () => rows());
    const a = await getWishlist('Alice', {}, { fetchRows });
    const b = await getWishlist(' alice ', {}, { fetchRows });
    expect(fetchRows).toHaveBeenCalledTimes(1);
    expect(a.value.map((i) => i.bggId)).toEqual(['174430', '266192']);
    expect(b.value).toEqual(a.value);
    expect(b.stale).toBe(false);
    const keys = await AsyncStorage.getAllKeys();
    expect(keys).toContain('@rfg/cache/wishlist/alice');
  });

  it('keeps users apart', async () => {
    await getWishlist('alice', {}, { fetchRows: async () => rows() });
    const bob = await getWishlist('bob', {}, { fetchRows: async () => [] });
    expect(bob.value).toEqual([]);
  });

  it('force asks BGG again', async () => {
    const fetchRows = jest.fn(async () => rows());
    await getWishlist('alice', {}, { fetchRows });
    await getWishlist('alice', { force: true }, { fetchRows });
    expect(fetchRows).toHaveBeenCalledTimes(2);
  });

  it('falls back to the saved copy, marked stale, when BGG fails', async () => {
    await getWishlist('alice', {}, { fetchRows: async () => rows() });
    const got = await getWishlist('alice', { force: true }, { fetchRows: async () => Promise.reject(new Error('down')) });
    expect(got.stale).toBe(true);
    expect(got.value).toHaveLength(2);
  });

  const saveFresh = (value: unknown[]) =>
    AsyncStorage.setItem('@rfg/cache/wishlist/alice', JSON.stringify({ savedAt: Date.now(), value }));
  const withStats: WishlistItem = { ...it_('1', 'Old', 2), minPlayers: 0, maxPlayers: 0, minPlaytime: 0, maxPlaytime: 0 };

  it('does not refetch a fresh list that has stats, even all unknown ones', async () => {
    await saveFresh([withStats]);
    const fetchRows = jest.fn(async () => rows());
    const got = await getWishlist('alice', {}, { fetchRows });
    expect(fetchRows).not.toHaveBeenCalled();
    expect(got.value.map((i) => i.title)).toEqual(['Old']);
  });

  it('throws with nothing saved', async () => {
    await expect(getWishlist('alice', {}, { fetchRows: async () => Promise.reject(new Error('down')) })).rejects.toThrow('down');
  });

  it('a corrupt saved copy is fetched again', async () => {
    await AsyncStorage.setItem('@rfg/cache/wishlist/alice', JSON.stringify({ savedAt: Date.now(), value: [{ junk: 1 }] }));
    const fetchRows = jest.fn(async () => rows());
    const got = await getWishlist('alice', {}, { fetchRows });
    expect(fetchRows).toHaveBeenCalledTimes(1);
    expect(got.value).toHaveLength(2);
  });

  it('saves nothing when "Delete all my data" runs during the fetch', async () => {
    let release: (r: ReturnType<typeof rows>) => void = () => undefined;
    const p = getWishlist('alice', {}, { fetchRows: () => new Promise((r) => (release = r)) });
    await new Promise((r) => setTimeout(r, 0));
    startNewDataEpoch();
    release(rows());
    await p;
    expect(await AsyncStorage.getItem('@rfg/cache/wishlist/alice')).toBeNull();
  });
});

describe('shared price cache', () => {
  it('two pricing runs at once keep each other’s prices', async () => {
    const { priceCollection, resetCollectionWorthCache, WORTH_CACHE_KEY } = require('@/services/collectionWorth');
    const { regionForCountry } = require('@/services/prices');
    await AsyncStorage.clear();
    resetCollectionWorthCache();
    const region = regionForCountry('US');
    const info = (id: string) => ({ bggId: id, currency: 'USD', items: [] });
    let releaseA: () => void = () => undefined;
    const a = priceCollection(['1'], region, () => undefined, () => false, {
      peek: async () => null,
      fetchBatch: () => new Promise((r) => (releaseA = () => r(new Map([['1', info('1')]])))),
    });
    const b = priceCollection(['2'], region, () => undefined, () => false, {
      peek: async () => null,
      fetchBatch: async () => new Map([['2', info('2')]]),
    });
    await b;
    releaseA();
    await a;
    const saved = JSON.parse((await AsyncStorage.getItem(WORTH_CACHE_KEY))!);
    expect(Object.keys(saved.entries).sort()).toEqual(['1', '2']);
  });
});
