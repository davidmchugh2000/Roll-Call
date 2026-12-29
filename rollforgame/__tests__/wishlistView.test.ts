import {
  DEFAULT_WISHLIST_SORT,
  NO_FILTERS,
  PRICE_BANDS,
  WISHLIST_SORTS,
  activeFilterCount,
  filterWishlist,
  priceBand,
  priceBandLabel,
  sortNote,
  sortWishlist,
  toWishlistSort,
  type WishlistFacts,
  type WishlistFilters,
  type WishlistSort,
} from '@/services/wishlistView';
import type { WishlistItem } from '@/services/wishlist';

const item = (id: string, title: string, over: Partial<WishlistItem> = {}): WishlistItem => ({
  bggId: id,
  title,
  year: 2020,
  thumbnail: '',
  priority: 3,
  minPlayers: 2,
  maxPlayers: 4,
  minPlaytime: 30,
  maxPlaytime: 60,
  ...over,
});

const facts = (over: Partial<WishlistFacts> = {}): WishlistFacts => ({
  prices: new Map(),
  own: new Set(),
  checked: new Set(),
  currency: 'USD',
  weights: new Map(),
  ...over,
});

const titles = (items: WishlistItem[]) => items.map((i) => i.title);
const filtered = (items: WishlistItem[], f: Partial<WishlistFilters>, fx: WishlistFacts = facts()) =>
  titles(filterWishlist(items, { ...NO_FILTERS, ...f }, fx));

describe('sortWishlist', () => {
  // Zed and Ark are equal in everything; Nil has nothing known.
  const items = [
    item('1', 'Nil', { priority: 5 }),
    item('2', 'Zed', { priority: 2, rating: 7, rank: 50 }),
    item('3', 'Mid', { priority: 1, rating: 8.5, rank: 3 }),
    item('4', 'Ark', { priority: 2, rating: 7, rank: 50 }),
  ];
  const fx = facts({
    prices: new Map([['2', 30], ['3', 80], ['4', 30]]),
    weights: new Map([['1', 0], ['2', 2.2], ['3', 1.4], ['4', 2.2]]),
  });

  it.each<[WishlistSort, string[]]>([
    ['priority', ['Mid', 'Ark', 'Zed', 'Nil']],
    ['name', ['Ark', 'Mid', 'Nil', 'Zed']],
    ['price', ['Ark', 'Zed', 'Mid', 'Nil']],
    ['rating', ['Mid', 'Ark', 'Zed', 'Nil']],
    ['complexity', ['Mid', 'Ark', 'Zed', 'Nil']],
    ['rank', ['Mid', 'Ark', 'Zed', 'Nil']],
  ])('sorts by %s', (sort, expected) => {
    expect(titles(sortWishlist(items, sort, fx))).toEqual(expected);
  });

  it.each<WishlistSort>(['price', 'rating', 'complexity', 'rank'])('%s: unknown values go last, A-Z among themselves', (sort) => {
    const list = [item('8', 'Yak'), item('9', 'Bee'), item('2', 'Zed', { rating: 7, rank: 50 })];
    expect(titles(sortWishlist(list, sort, fx))).toEqual(['Zed', 'Bee', 'Yak']);
  });

  it('a price of 0 is the cheapest, not unknown', () => {
    const got = sortWishlist([item('1', 'A'), item('2', 'B'), item('3', 'C')], 'price', facts({ prices: new Map([['2', 10], ['3', 0]]) }));
    expect(titles(got)).toEqual(['C', 'B', 'A']);
  });

  it('does not change the list it is given', () => {
    const list = [item('1', 'B'), item('2', 'A')];
    sortWishlist(list, 'name', facts());
    expect(titles(list)).toEqual(['B', 'A']);
  });
});

describe('filterWishlist', () => {
  it('keeps everything with no filters, unknown values included', () => {
    const unknown = item('2', 'Unknown', { minPlayers: 0, maxPlayers: 0, minPlaytime: 0, maxPlaytime: 0 });
    expect(filtered([item('1', 'A'), unknown], {})).toEqual(['A', 'Unknown']);
  });

  it('players: the count must be in the game’s range', () => {
    const list = [item('1', 'Duo', { minPlayers: 2, maxPlayers: 2 }), item('2', 'Solo', { minPlayers: 1, maxPlayers: 5 })];
    expect(filtered(list, { playerCount: 1 })).toEqual(['Solo']);
    expect(filtered(list, { playerCount: 2 })).toEqual(['Duo', 'Solo']);
    expect(filtered(list, { playerCount: 6 })).toEqual([]);
  });

  it('players: 8 means 8 or more', () => {
    const list = [
      item('1', 'Seven', { minPlayers: 2, maxPlayers: 7 }),
      item('2', 'Eight', { minPlayers: 3, maxPlayers: 8 }),
      item('3', 'Big', { minPlayers: 10, maxPlayers: 20 }),
    ];
    expect(filtered(list, { playerCount: 8 })).toEqual(['Eight', 'Big']);
  });

  it('complexity: keeps the chosen labels and leaves out unknown or not loaded weights', () => {
    const list = [item('1', 'Easy'), item('2', 'Hard'), item('3', 'NoWeight'), item('4', 'NotLoaded')];
    const fx = facts({ weights: new Map([['1', 1.5], ['2', 4], ['3', 0]]) });
    expect(filtered(list, { complexityLabels: ['Light'] }, fx)).toEqual(['Easy']);
    expect(filtered(list, { complexityLabels: ['Light', 'Heavy'] }, fx)).toEqual(['Easy', 'Hard']);
    expect(filtered(list, {}, fx)).toEqual(['Easy', 'Hard', 'NoWeight', 'NotLoaded']);
  });

  it('play time: a maximum counts the longest time, as on Roll', () => {
    const list = [
      item('1', 'Short', { minPlaytime: 15, maxPlaytime: 30 }),
      item('2', 'Long', { minPlaytime: 120, maxPlaytime: 180 }),
      item('3', 'Maybe', { minPlaytime: 60, maxPlaytime: 120 }),
    ];
    expect(filtered(list, { maxTime: 60 })).toEqual(['Short']);
    expect(filtered(list, { minTime: 90 })).toEqual(['Long', 'Maybe']);
    expect(filtered(list, { minTime: 150 })).toEqual(['Long']);
  });

  const priced = [item('1', 'P2449'), item('2', 'P25'), item('3', 'P50'), item('4', 'P100'), item('5', 'None'), item('6', 'Pending')];
  const fx = facts({
    prices: new Map([['1', 24.49], ['2', 25], ['3', 50], ['4', 100]]),
    checked: new Set(['1', '2', '3', '4', '5']),
  });

  it.each([
    [0, ['P2449']],
    [1, ['P25']],
    [2, ['P50']],
    [3, ['P100']],
    ['none', ['None']],
  ] as const)('price band %s', (band, expected) => {
    expect(filtered(priced, { priceBands: [band] }, fx)).toEqual(expected);
  });

  it('"No price" means looked up and not found; games not looked up match no band', () => {
    expect(filtered(priced, { priceBands: [...PRICE_BANDS] }, fx)).toEqual(['P2449', 'P25', 'P50', 'P100', 'None']);
    expect(filtered(priced, {}, fx)).toContain('Pending');
  });

  it('several bands together keep games in any of them', () => {
    expect(filtered(priced, { priceBands: [0, 3, 'none'] }, fx)).toEqual(['P2449', 'P100', 'None']);
  });

  it('an own price counts in its band without a lookup, and can be the only filter', () => {
    const list = [item('1', 'Mine'), item('2', 'Store')];
    const own = facts({ prices: new Map([['1', 0], ['2', 10]]), own: new Set(['1']), checked: new Set(['2']) });
    expect(filtered(list, { priceBands: [0] }, own)).toEqual(['Mine', 'Store']);
    expect(filtered(list, { ownPriceOnly: true }, own)).toEqual(['Mine']);
  });

  it('several filters must all match', () => {
    const list = [item('1', 'Both', { maxPlayers: 6 }), item('2', 'OnlyPlayers', { maxPlayers: 6 }), item('3', 'OnlyPrice')];
    const both = facts({ prices: new Map([['1', 10], ['2', 70], ['3', 10]]) });
    expect(filtered(list, { playerCount: 6, priceBands: [0] }, both)).toEqual(['Both']);
  });
});

describe('price bands in kroner', () => {
  it.each(['DKK', 'SEK'])('%s splits at 250, 500 and 1000', (currency) => {
    expect([0, 249, 250, 499, 500, 999, 1000].map((p) => priceBand(p, currency))).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });
  it('go by the price as the row shows it: $99.99 reads $100, but an own price keeps its cents', () => {
    expect([9.99, 24.99, 99.99].map((p) => priceBand(p, 'USD'))).toEqual([0, 1, 3]);
    expect([24.99, 99.99].map((p) => priceBand(p, 'USD', true))).toEqual([0, 2]);
  });
  it('others split at 25, 50 and 100', () => {
    for (const currency of ['USD', 'GBP', 'EUR']) {
      expect([24.49, 25, 49.49, 50, 99.49, 100].map((p) => priceBand(p, currency))).toEqual([0, 1, 1, 2, 2, 3]);
    }
  });
});

describe('priceBandLabel', () => {
  const format = (n: number) => `$${n}`;
  it('names each band', () => {
    expect(PRICE_BANDS.map((b) => priceBandLabel(b, 'USD', format))).toEqual(['Under $25', '$25–$50', '$50–$100', '$100+', 'No price']);
  });
  it('uses the kroner steps', () => {
    expect(priceBandLabel(0, 'DKK', String)).toBe('Under 250');
    expect(priceBandLabel(3, 'SEK', String)).toBe('1000+');
  });
});

describe('activeFilterCount', () => {
  it('is 0 with no filters', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
  });
  it.each<Partial<WishlistFilters>>([
    { playerCount: 1 },
    { complexityLabels: ['Light'] },
    { minTime: 30 },
    { maxTime: 60 },
    { minTime: 30, maxTime: 60 },
    { priceBands: [0, 1] },
    { ownPriceOnly: true },
  ])('counts %j once', (f) => {
    expect(activeFilterCount({ ...NO_FILTERS, ...f })).toBe(1);
  });
  it('counts each kind of filter', () => {
    expect(
      activeFilterCount({ playerCount: 8, complexityLabels: ['Heavy'], minTime: 30, maxTime: 60, priceBands: ['none'], ownPriceOnly: true })
    ).toBe(5);
  });
});

describe('toWishlistSort', () => {
  it('keeps every sort on offer', () => {
    for (const { key } of WISHLIST_SORTS) expect(toWishlistSort(key)).toBe(key);
  });
  it.each([undefined, null, '', 'Price', 'year', 3, {}, ['name']])('gives the default for %j', (v) => {
    expect(toWishlistSort(v)).toBe(DEFAULT_WISHLIST_SORT);
  });
});

describe('sortNote', () => {
  const it0 = item('1', 'A', { rating: 7.86, rank: 12 });
  const weights = new Map([['1', 2.66]]);
  it('adds nothing for priority, A-Z and price', () => {
    for (const sort of ['priority', 'name', 'price'] as const) expect(sortNote(it0, sort, weights)).toBeNull();
  });
  it('shows rating and rank, or says there is none', () => {
    expect(sortNote(it0, 'rating', weights)).toBe('rated 7.9');
    expect(sortNote(it0, 'rank', weights)).toBe('rank 12');
    expect(sortNote(item('2', 'B'), 'rating', weights)).toBe('not rated');
    expect(sortNote(item('2', 'B'), 'rank', weights)).toBe('not ranked');
  });
  it('shows complexity once loaded', () => {
    expect(sortNote(it0, 'complexity', weights)).toBe('Medium · 2.7');
    expect(sortNote(it0, 'complexity', new Map([['1', 0]]))).toBe('complexity unknown');
    expect(sortNote(it0, 'complexity', new Map())).toBeNull();
  });
});
