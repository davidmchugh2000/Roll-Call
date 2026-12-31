import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BATCH_DELAY_MS,
  BATCH_SIZE,
  WORTH_CACHE_KEY,
  WORTH_TTL_MS,
  computeWorth,
  entryFromInfo,
  ownedBggIds,
  parseWorthEntries,
  priceCollection,
  resetCollectionWorthCache,
  type WorthEntries,
  type WorthProgress,
} from '@/services/collectionWorth';
import {
  bestDeals,
  dealPrice,
  fetchPricesBatch,
  getPrices,
  parsePriceResponse,
  peekPrices,
  priceUrl,
  regionForCountry,
  PricesError,
  type PriceInfo,
} from '@/services/prices';
import { useSettingsStore } from '@/stores/settingsStore';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { rawPrices } from './helpers/pricesFixture';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const US = regionForCountry('US');
const DE = regionForCountry('DE');
const NOW = 1_800_000_000_000;

const go = (n: number | string) => `https://boardgameprices.com/item/go?storeitemid=${n}`;
type RawOfferIn = { price: number; product?: number; shipping?: string | number; stock?: string; country?: string; known?: boolean };
/** A raw API item for BGG id `ext` with one offer per entry. */
function rawItem(ext: string | null, offers: RawOfferIn[], id = Number(ext ?? 0) + 1000): Record<string, unknown> {
  return {
    id,
    name: `Item ${ext}`,
    url: `https://boardgameprices.com/item/show/${id}`,
    versions: { lang: ['GB'] },
    external_id: ext,
    prices: offers.map((o, i) => ({
      link: go(`${id}-${i}`),
      price: o.price,
      product: o.product ?? o.price,
      shipping: o.shipping ?? 0,
      stock: o.stock ?? 'Y',
      shipping_known: o.known ?? o.shipping !== undefined,
      country: o.country ?? 'US',
    })),
  };
}
const rawResponse = (items: unknown[], currency = 'USD') => ({
  currency,
  sitename: 'BoardGamePrices.com',
  url: 'https://boardgameprices.com',
  logo: 'https://boardgameprices.com/logo.png',
  items,
});
const infoFor = (ext: string, offers: RawOfferIn[], currency = 'USD'): PriceInfo =>
  parsePriceResponse(rawResponse([rawItem(ext, offers)], currency), ext, currency);

beforeEach(async () => {
  await AsyncStorage.clear();
  resetCollectionWorthCache();
});

describe('ownedBggIds', () => {
  it('takes own base games and expansions, enabled or not, once each', () => {
    const ids = ownedBggIds([
      game('1'),
      game('2', { enabled: false }),
      game('3', { isExpansion: true, parentGameId: '1' }),
      game('1'),
    ]);
    expect(ids.sort()).toEqual(['1', '2', '3']);
  });

  it("skips friends' games and custom games", () => {
    const ids = ownedBggIds([
      game('1'),
      game('2', { source: 'friend', friendUsername: 'sam' }),
      game('custom-1700000000000', { source: 'custom' }),
      game('3', { source: 'custom' }),
      game('abc'),
    ]);
    expect(ids).toEqual(['1']);
  });
});

describe('computeWorth', () => {
  // Catan (13): US stores 44.99 total / 39.99 product at best, in stock, known shipping.
  const catan = parsePriceResponse(rawPrices, '13');
  const gloom = parsePriceResponse(rawPrices, '174430'); // only a Swiss store
  const cheap = infoFor('7', [{ price: 20, product: 15, shipping: '5.00' }]);
  const entries = (): WorthEntries => ({
    '13': entryFromInfo(catan, US, NOW),
    '174430': entryFromInfo(gloom, US, NOW),
    '7': entryFromInfo(cheap, US, NOW),
  });

  it("takes each game's top deal price: the one bestDeals puts first", () => {
    for (const mode of ['withShipping', 'withoutShipping'] as const) {
      const top = bestDeals(catan, US.languages, 1, US.destination, mode, true, US.country)[0];
      const w = computeWorth(['13'], entries(), US, mode, true);
      expect(w.total).toBe(dealPrice(top, mode));
    }
  });

  it('sums the prices and counts priced and owned games', () => {
    const w = computeWorth(['13', '7'], entries(), US, 'withShipping', true);
    expect(w).toEqual({ total: 64.99, currency: 'USD', pricedCount: 2, ownedCount: 2, ownPricedCount: 0, outOfStockCount: 0, unpricedIds: [] });
  });

  it('follows the price mode', () => {
    expect(computeWorth(['13', '7'], entries(), US, 'withoutShipping', true).total).toBe(54.99);
  });

  it('follows "only stores in my country"', () => {
    // Gloomhaven is only sold from Switzerland.
    const home = computeWorth(['13', '174430'], entries(), US, 'withShipping', true);
    expect(home).toMatchObject({ total: 44.99, pricedCount: 1, ownedCount: 2 });
    const all = computeWorth(['13', '174430'], entries(), US, 'withShipping', false);
    expect(all).toMatchObject({ total: 358.07, pricedCount: 2, ownedCount: 2 });
  });

  it("ignores 'only my country' where prices are the US fallback, like the Deals section", () => {
    const fallback = regionForCountry('JP');
    expect(fallback.fallback).toBe(true);
    const e = { '174430': entryFromInfo(gloom, fallback, NOW) };
    expect(computeWorth(['174430'], e, fallback, 'withShipping', true).pricedCount).toBe(1);
  });

  it('leaves games with no offers or no entry unpriced', () => {
    const none = infoFor('8', []);
    const e = { ...entries(), '8': entryFromInfo(none, US, NOW) };
    const w = computeWorth(['13', '8', '9'], e, US, 'withShipping', true);
    expect(w).toMatchObject({ total: 44.99, pricedCount: 1, ownedCount: 3, unpricedIds: ['8'] }); // 9 was never looked up
  });

  it('adds only prices in the region currency', () => {
    const eur = infoFor('7', [{ price: 99 }], 'EUR');
    const e = { ...entries(), '7': entryFromInfo(eur, US, NOW) };
    const w = computeWorth(['13', '7'], e, US, 'withShipping', true);
    expect(w).toMatchObject({ total: 44.99, currency: 'USD', pricedCount: 1, ownedCount: 2 });
  });

  it('adds cents without floating point drift', () => {
    const e: WorthEntries = {};
    const ids: string[] = [];
    for (let i = 1; i <= 10; i++) {
      ids.push(String(i));
      e[String(i)] = entryFromInfo(infoFor(String(i), [{ price: 0.1 }]), US, NOW);
    }
    expect(computeWorth(ids, e, US, 'withShipping', true).total).toBe(1);
  });

  it('is zero for an empty collection', () => {
    expect(computeWorth([], {}, US, 'withShipping', true)).toEqual({ total: 0, currency: 'USD', pricedCount: 0, ownedCount: 0, ownPricedCount: 0, outOfStockCount: 0, unpricedIds: [] });
  });
});

describe('sold out', () => {
  const soldOut = () => infoFor('7', [{ price: 20, stock: 'N' }, { price: 15, stock: 'N' }]);

  it('keeps no price when every offer is sold out', () => {
    expect(Object.values(entryFromInfo(soldOut(), US, NOW).p)).toEqual(['sold_out', 'sold_out', 'sold_out', 'sold_out']);
  });

  it('counts pre-orders and unknown stock as before, ahead of a cheaper sold-out offer', () => {
    for (const stock of ['P', '?']) {
      const info = infoFor('7', [{ price: 10, stock: 'N' }, { price: 30, stock }]);
      expect(entryFromInfo(info, US, NOW).p['withShipping|local']).toBe(30);
    }
  });

  it('goes by the store filter: sold out at home, in stock abroad', () => {
    const info = infoFor('7', [{ price: 20, stock: 'N' }, { price: 30, country: 'DE' }]);
    const p = entryFromInfo(info, US, NOW).p;
    expect(p['withShipping|local']).toBe('sold_out');
    expect(p['withShipping|all']).toBe(30);
  });

  it("counts at the listing's price when never seen in stock, unless the user set one", () => {
    const e = { '7': entryFromInfo(soldOut(), US, NOW), '8': entryFromInfo(infoFor('8', [{ price: 5 }]), US, NOW) };
    expect(e['7'].last!['withShipping|local']).toEqual({ price: 15, at: NOW, guess: 'listing' });
    expect(e['8']).not.toHaveProperty('last');
    expect(computeWorth(['7', '8'], e, US, 'withShipping', true)).toMatchObject({ total: 20, pricedCount: 2, ownedCount: 2, outOfStockCount: 1, unpricedIds: [] });
    // The user's own price still wins.
    const own = { '7': { amount: 12, currency: 'USD', at: NOW } };
    expect(computeWorth(['7', '8'], e, US, 'withShipping', true, own)).toMatchObject({ total: 17, pricedCount: 2, outOfStockCount: 0, unpricedIds: [] });
  });

  const inStock = () => infoFor('7', [{ price: 30, product: 25, shipping: '5.00' }]);
  const none = () => infoFor('7', []);
  const worthOf = (e: WorthEntries[string], mode: 'withShipping' | 'withoutShipping' = 'withShipping', local = true) =>
    computeWorth(['7'], { '7': e }, US, mode, local);

  it('keeps the last in-stock price, not the sold-out listing\'s, however often it is looked up', () => {
    const first = entryFromInfo(inStock(), US, NOW);
    let e = entryFromInfo(soldOut(), US, NOW + 1, undefined, first);
    e = entryFromInfo(soldOut(), US, NOW + 2, undefined, e);
    expect(e.p['withShipping|local']).toBe('sold_out');
    expect(e.last!['withShipping|local']).toEqual({ price: 30, at: NOW });
    expect(worthOf(e)).toMatchObject({ total: 30, pricedCount: 1, outOfStockCount: 1 });
    expect(worthOf(e, 'withoutShipping')).toMatchObject({ total: 25, outOfStockCount: 1 });
  });

  it('keeps it when the offers disappear altogether', () => {
    let e = entryFromInfo(none(), US, NOW + 1, undefined, entryFromInfo(inStock(), US, NOW));
    e = entryFromInfo(none(), US, NOW + 2, undefined, e);
    expect(e.p['withShipping|local']).toBeNull();
    expect(worthOf(e)).toMatchObject({ total: 30, pricedCount: 1, outOfStockCount: 1, unpricedIds: [] });
    // So does a listing's price, when the listing goes.
    const listed = entryFromInfo(none(), US, NOW + 1, undefined, entryFromInfo(soldOut(), US, NOW));
    expect(listed.last!['withShipping|local']).toEqual({ price: 15, at: NOW, guess: 'listing' });
  });

  it('uses the new price on a restock, and forgets the old one', () => {
    const out = entryFromInfo(soldOut(), US, NOW + 1, undefined, entryFromInfo(inStock(), US, NOW));
    const back = entryFromInfo(infoFor('7', [{ price: 40 }]), US, NOW + 2, undefined, out);
    expect(back).not.toHaveProperty('last');
    expect(worthOf(back)).toMatchObject({ total: 40, outOfStockCount: 0 });
  });

  it('remembers per store filter', () => {
    const first = entryFromInfo(infoFor('7', [{ price: 30 }, { price: 22, country: 'DE' }]), US, NOW);
    const e = entryFromInfo(infoFor('7', [{ price: 20, stock: 'N' }, { price: 24, country: 'DE' }]), US, NOW + 1, undefined, first);
    expect(worthOf(e, 'withShipping', true)).toMatchObject({ total: 30, outOfStockCount: 1 });
    expect(worthOf(e, 'withShipping', false)).toMatchObject({ total: 24, outOfStockCount: 0 });
    expect(Object.keys(e.last!).sort()).toEqual(['withShipping|local', 'withoutShipping|local']);
  });

  it('carries nothing over from prices in another currency', () => {
    const eur = entryFromInfo(infoFor('7', [{ price: 99 }], 'EUR'), US, NOW);
    expect(entryFromInfo(none(), US, NOW + 1, undefined, eur)).not.toHaveProperty('last');
    expect(entryFromInfo(soldOut(), US, NOW + 1, undefined, eur).last!['withShipping|local']).toEqual({ price: 15, at: NOW + 1, guess: 'listing' });
  });

  const depsFor = (info: () => PriceInfo, at: number) => ({
    peek: async () => null,
    fetchBatch: jest.fn(async () => new Map([['7', info()]])),
    sleep: async () => undefined,
    now: () => at,
  });
  const price = (deps: ReturnType<typeof depsFor>) => priceCollection(['7'], US, () => undefined, undefined, deps);

  it('remembers the price across app restarts', async () => {
    await price(depsFor(inStock, NOW));
    resetCollectionWorthCache();
    await price(depsFor(soldOut, NOW + WORTH_TTL_MS + 1));
    resetCollectionWorthCache();
    const deps = depsFor(soldOut, NOW + WORTH_TTL_MS + 2);
    const kept = await price(deps);
    expect(deps.fetchBatch).not.toHaveBeenCalled();
    expect(kept['7'].last!['withShipping|local']).toEqual({ price: 30, at: NOW });
    expect(worthOf(kept['7'])).toMatchObject({ total: 30, outOfStockCount: 1 });
  });

  it("also remembers it when the sold-out answer comes from the game page's cache", async () => {
    await price(depsFor(inStock, NOW));
    const kept = await price({ ...depsFor(none, NOW + WORTH_TTL_MS + 1), peek: (async () => soldOut()) as never });
    expect(worthOf(kept['7'])).toMatchObject({ total: 30, outOfStockCount: 1 });
  });

  const save = (p: unknown, last?: unknown) =>
    AsyncStorage.setItem(WORTH_CACHE_KEY, JSON.stringify({ v: 2, region: 'USD|US|US', entries: { '7': { at: NOW, currency: 'USD', p, last } } }));
  const all = (v: unknown) => ({ 'withShipping|local': v, 'withShipping|all': v, 'withoutShipping|local': v, 'withoutShipping|all': v });

  it('looks up at once a game saved as sold out without a price', async () => {
    await save(all('sold_out'));
    const deps = depsFor(soldOut, NOW);
    const entries = await price(deps);
    expect(deps.fetchBatch).toHaveBeenCalledTimes(1);
    expect(worthOf(entries['7'])).toMatchObject({ total: 15, outOfStockCount: 1 });
  });

  it('carries over an in-stock price saved by the older version', async () => {
    await save(all(20));
    const entries = await price(depsFor(soldOut, NOW + WORTH_TTL_MS + 1));
    expect(worthOf(entries['7'])).toMatchObject({ total: 20, outOfStockCount: 1 });
  });

  it('drops a saved last price that makes no sense', () => {
    const saved = {
      v: 2,
      region: 'USD|US|US',
      entries: {
        '7': {
          at: NOW,
          currency: 'USD',
          p: { ...all(null), 'withoutShipping|all': 8 },
          last: {
            'withShipping|local': { price: -5, at: NOW },
            'withShipping|all': { price: 5, at: 'yesterday' },
            'withoutShipping|local': { price: 5, at: NOW, listed: 'yes' },
            'withoutShipping|all': { price: 5, at: NOW },
            other: { price: 5, at: NOW },
          },
        },
        '8': { at: NOW, currency: 'USD', p: all(null), last: 'junk' },
      },
    };
    const out = parseWorthEntries(saved, US);
    expect(out['7'].last).toEqual({ 'withoutShipping|local': { price: 5, at: NOW } });
    expect(out['8']).not.toHaveProperty('last');
  });

  it('is saved, and looked at again after 3 h', async () => {
    const fetchSoldOut = jest.fn(async () => new Map([['7', soldOut()]]));
    const deps = { peek: async () => null, fetchBatch: fetchSoldOut, sleep: async () => undefined, now: () => NOW };
    await priceCollection(['7'], US, () => undefined, undefined, deps);
    resetCollectionWorthCache(); // as after an app restart
    const kept = await priceCollection(['7'], US, () => undefined, undefined, deps);
    expect(fetchSoldOut).toHaveBeenCalledTimes(1);
    expect(kept['7'].p['withShipping|local']).toBe('sold_out');
    await priceCollection(['7'], US, () => undefined, undefined, { ...deps, now: () => NOW + 4 * 3600_000 });
    expect(fetchSoldOut).toHaveBeenCalledTimes(2);
  });

  it('asks again for prices saved before sold-out offers were told apart', async () => {
    const p = { 'withShipping|local': 20, 'withShipping|all': 20, 'withoutShipping|local': 20, 'withoutShipping|all': 20 };
    await AsyncStorage.setItem(WORTH_CACHE_KEY, JSON.stringify({ v: 1, region: 'USD|US|US', entries: { '7': { at: NOW, currency: 'USD', p } } }));
    const fetchBatch = jest.fn(async () => new Map([['7', soldOut()]]));
    const entries = await priceCollection(['7'], US, () => undefined, undefined, { peek: async () => null, fetchBatch, now: () => NOW });
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(computeWorth(['7'], entries, US, 'withShipping', true)).toMatchObject({ total: 15, pricedCount: 1, outOfStockCount: 1, unpricedIds: [] });
  });
});

describe('another edition or language standing in', () => {
  const std = (stock: string, price = 30) => rawItem('7', [{ price, stock }]);
  const deluxe = (stock = 'Y') => ({ ...rawItem('7', [{ price: 150, stock }], 2000), versions: ['Deluxe'] });
  const german = { ...rawItem('7', [{ price: 9 }], 3000), versions: { lang: ['DE'] } };
  const info = (...items: unknown[]) => parsePriceResponse(rawResponse(items), '7');
  const worth = (e: ReturnType<typeof entryFromInfo>) => {
    // Through storage too, as after a restart.
    const saved = parseWorthEntries(JSON.parse(JSON.stringify({ v: 2, region: 'USD|US|US', entries: { '7': e } })), US);
    expect(saved['7']).toEqual(e);
    const w = computeWorth(['7'], saved, US, 'withShipping', true);
    return [w.total, w.outOfStockCount];
  };

  it.each([['deluxe', deluxe()], ['foreign language', german]])("doesn't replace the game's own last price (%s copy)", (_n, other) => {
    const first = entryFromInfo(info(std('Y'), other), US, NOW);
    expect(worth(first)).toEqual([30, 0]);
    const onlyOther = entryFromInfo(info(other), US, NOW + 1, undefined, first);
    expect(worth(onlyOther)).toEqual([30, 1]);
    // The wishlist and Deals still go by what is for sale.
    expect(typeof onlyOther.p['withShipping|local']).toBe('number');
    const back = entryFromInfo(info(std('N', 20), other), US, NOW + 2, undefined, onlyOther);
    expect(worth(back)).toEqual([30, 1]);
    expect(worth(entryFromInfo(info(), US, NOW + 3, undefined, back))).toEqual([30, 1]);
    expect(worth(entryFromInfo(info(std('Y', 35)), US, NOW + 4, undefined, back))).toEqual([35, 0]);
  });

  it('counts while nothing better is known, and gives way to the game itself', () => {
    const first = entryFromInfo(info(deluxe()), US, NOW);
    expect(worth(first)).toEqual([150, 0]);
    expect(worth(entryFromInfo(info(std('N', 20)), US, NOW + 1, undefined, first))).toEqual([20, 1]);
    // Sold out itself: what it sold for.
    const gone = entryFromInfo(info(deluxe('N')), US, NOW + 1, undefined, first);
    expect(worth(gone)).toEqual([150, 1]);
    expect(worth(entryFromInfo(info(std('Y')), US, NOW + 2, undefined, gone))).toEqual([30, 0]);
  });

  it("doesn't replace what the game's own sold-out listing said either", () => {
    const first = entryFromInfo(info(std('N', 40)), US, NOW);
    const onlyOther = entryFromInfo(info(deluxe()), US, NOW + 1, undefined, first);
    expect(worth(onlyOther)).toEqual([40, 1]);
    const gone = entryFromInfo(info(), US, NOW + 2, undefined, onlyOther);
    expect(worth(gone)).toEqual([40, 1]);
    expect(worth(entryFromInfo(info(std('Y')), US, NOW + 3, undefined, gone))).toEqual([30, 0]);
  });

  // Pandemic, Dec 30 2026: the only English copy for sale was labelled "A New Challenge (2013 version)".
  const labelled = (price: number) => ({ ...rawItem('7', [{ price }], 4000), versions: { version: ['A New Challenge (2013 version)'], lang: ['GB'] } });

  it('takes a printing whose label it cannot read for the game itself', () => {
    const first = entryFromInfo(info(std('Y', 40)), US, NOW);
    const next = entryFromInfo(info(labelled(46.89)), US, NOW + 1, undefined, first);
    expect(worth(next)).toEqual([46.89, 0]);
    expect(worth(entryFromInfo(info(labelled(50)), US, NOW + 2, undefined, next))).toEqual([50, 0]);
  });

  it.each([['deluxe', deluxe()], ['foreign language', german], ['labelled', labelled(46.89)]])(
    "doesn't freeze a price an older version saved for a %s copy still for sale",
    (_n, item) => {
      const { standIn: _s, ...old } = entryFromInfo(info(item), US, NOW);
      const next = entryFromInfo(info(item), US, NOW + 1, undefined, old);
      expect(worth(next)[1]).toBe(0);
      const p = { ...item, prices: ((item as { prices?: unknown }).prices as Record<string, unknown>[]).map((o) => ({ ...o, price: 77, product: 77 })) };
      expect(worth(entryFromInfo(info(p), US, NOW + 2, undefined, next))).toEqual([77, 0]);
    }
  );

  it("doesn't freeze it either when that copy sells out and comes back", () => {
    const { standIn: _s, ...old } = entryFromInfo(info(deluxe()), US, NOW);
    for (const nothing of [info(deluxe('N')), info()]) {
      const gone = entryFromInfo(nothing, US, NOW + 1, undefined, old);
      expect(worth(gone)).toEqual([150, 1]);
      const back = { ...rawItem('7', [{ price: 100 }], 2000), versions: ['Deluxe'] };
      expect(worth(entryFromInfo(info(back), US, NOW + 2, undefined, gone))).toEqual([100, 0]);
    }
  });

  it('keeps a price an older version saved once the game sells out', () => {
    const { standIn: _s, ...old } = entryFromInfo(info(std('Y')), US, NOW);
    expect(worth(entryFromInfo(info(std('N', 20)), US, NOW + 1, undefined, old))).toEqual([30, 1]);
  });

  it("isn't a stand-in when the game's own title names that edition", () => {
    const e = entryFromInfo(info(deluxe()), US, NOW, 'Foo: Deluxe Edition');
    expect(e.standIn).toEqual({});
    // Nor is a copy without a label, or with part of the name: it is listed under that game's own id.
    for (const item of [std('Y'), { ...rawItem('7', [{ price: 30 }], 5000), versions: ['Deluxe Artisan'] }]) {
      expect(worth(entryFromInfo(info(item), US, NOW + 1, 'Foo: Deluxe Edition', e))).toEqual([30, 0]);
    }
  });

  it('counts a labelled copy that is for sale beside a sold-out plain one, or a deluxe one', () => {
    const first = entryFromInfo(info(std('Y', 40)), US, NOW);
    for (const other of [std('N', 41), deluxe(), { ...rawItem('7', [{ price: 5, country: 'DE' }], 6000) }]) {
      const next = entryFromInfo(info(other, labelled(47)), US, NOW + 1, undefined, first);
      expect(worth(next)).toEqual([47, 0]);
      const later = entryFromInfo(info(other, labelled(60)), US, NOW + 2, undefined, next);
      expect(worth(later)).toEqual([60, 0]);
      // Gone: what it last sold for.
      expect(worth(entryFromInfo(info(std('N', 41)), US, NOW + 3, undefined, later))).toEqual([60, 1]);
    }
  });

  it.each(['Gamefound All-In Exclusive Deluxe Edition', 'A Very Long Publisher Name 10th Anniversary Edition', 'KS', 'CE', 'Big Box'])(
    'knows %s for another edition',
    (label) => {
      const first = entryFromInfo(info(std('Y', 40)), US, NOW);
      const special = { ...rawItem('7', [{ price: 200 }], 2000), versions: [label] };
      expect(worth(entryFromInfo(info(special), US, NOW + 1, undefined, first))).toEqual([40, 1]);
    }
  );
});

describe('saved entries', () => {
  it('drops junk, and prices saved for another region', () => {
    const good = entryFromInfo(infoFor('7', [{ price: 20 }]), US, NOW);
    const saved = {
      v: 2,
      region: 'USD|US|US',
      entries: { '7': good, x: good, '8': { at: 'no' }, '9': { at: NOW, currency: 'USD', p: { 'withShipping|local': -5 } } },
    };
    const out = parseWorthEntries(saved, US);
    expect(Object.keys(out).sort()).toEqual(['7', '9']);
    expect(out['9'].p['withShipping|local']).toBeNull();
    expect(parseWorthEntries(saved, DE)).toEqual({});
    expect(parseWorthEntries('nonsense', US)).toEqual({});
  });
});

describe('fetchPricesBatch', () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;
  const answer = (body: unknown) => {
    fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => body }));
    global.fetch = fetchMock as unknown as typeof fetch;
  };
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('asks for the ids comma separated in one request', async () => {
    answer(rawResponse([]));
    await fetchPricesBatch(['13', '174430'], US);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(priceUrl(['13', '174430'], US));
    expect(fetchMock.mock.calls[0][0]).toContain('eid=13,174430&');
  });

  it("gives each game its own items, by the item's external_id", async () => {
    answer(rawPrices);
    const res = await fetchPricesBatch(['13', '174430', '5'], US);
    expect(res.get('13')!.items.map((i) => i.name)).toEqual(['Catan', 'Die Siedler von Catan', 'Settlers fra Catan']);
    expect(res.get('174430')!.items).toHaveLength(1);
    expect(res.get('5')!.items).toEqual([]);
  });

  it('ignores items it cannot attribute to a game', async () => {
    answer(rawResponse([rawItem(null, [{ price: 5 }]), rawItem('7', [{ price: 9 }])]));
    const res = await fetchPricesBatch(['7', '8'], US);
    expect(res.get('7')!.items).toHaveLength(1);
    expect(res.get('8')!.items).toEqual([]);
  });

  it('calls it a format error when nothing can be attributed (the shape is not what we think)', async () => {
    answer(rawResponse([rawItem(null, [{ price: 5 }])]));
    await expect(fetchPricesBatch(['7', '8'], US)).rejects.toMatchObject({ kind: 'format' });
  });

  it('keeps items without an external_id for a single id, like the game page', async () => {
    answer(rawResponse([rawItem(null, [{ price: 5 }])]));
    expect((await fetchPricesBatch(['7'], US)).get('7')!.items).toHaveLength(1);
  });

  it('rejects ids that are not plain numbers, and a non-price response', async () => {
    answer(rawResponse([]));
    await expect(fetchPricesBatch(['7', '../x'], US)).rejects.toBeInstanceOf(PricesError);
    answer({ hello: 1 });
    await expect(fetchPricesBatch(['7', '8'], US)).rejects.toMatchObject({ kind: 'format' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('makes no request for no ids', async () => {
    answer(rawResponse([]));
    expect((await fetchPricesBatch([], US)).size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('priceCollection', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
  /** A fake batch fetch: every game sells for 10 + its number, one store. */
  const fakeBatch = () =>
    jest.fn(async (batch: string[]) => new Map(batch.map((id) => [id, infoFor(id, [{ price: 10 + Number(id) }])])));
  const sleep = jest.fn(async () => undefined);
  const peek = jest.fn(async (_id: string) => null as PriceInfo | null);
  beforeEach(() => {
    sleep.mockClear();
    peek.mockReset().mockResolvedValue(null);
  });
  const run = (idList: string[], fetchBatch: jest.Mock, extra: Partial<Parameters<typeof priceCollection>[4]> = {}) => {
    const progress: WorthProgress[] = [];
    const p = priceCollection(idList, US, (x) => progress.push(x), undefined, { peek, fetchBatch, sleep, now: () => NOW, ...extra });
    return { p, progress };
  };

  it('fetches in batches of 20, one at a time, pausing between', async () => {
    const fetchBatch = fakeBatch();
    let running = 0;
    let overlap = false;
    fetchBatch.mockImplementation(async (batch: string[]) => {
      running++;
      overlap = overlap || running > 1;
      await Promise.resolve();
      running--;
      return new Map(batch.map((id) => [id, infoFor(id, [{ price: 10 }])]));
    });
    const { p, progress } = run(ids(45), fetchBatch);
    const entries = await p;
    expect(fetchBatch.mock.calls.map((c) => c[0].length)).toEqual([BATCH_SIZE, BATCH_SIZE, 5]);
    expect(fetchBatch.mock.calls[0][0]).toEqual(ids(20));
    expect(overlap).toBe(false);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(BATCH_DELAY_MS);
    expect(Object.keys(entries)).toHaveLength(45);
    expect(progress.map((x) => x.done)).toEqual([0, 20, 40, 45]);
    expect(progress.every((x) => x.total === 45)).toBe(true);
    expect(computeWorth(ids(45), entries, US, 'withShipping', true)).toMatchObject({ total: 450, pricedCount: 45 });
  });

  it('stops quietly on an error and keeps what it has', async () => {
    const fetchBatch = fakeBatch();
    fetchBatch.mockReset();
    fetchBatch
      .mockImplementationOnce(async (batch: string[]) => new Map(batch.map((id) => [id, infoFor(id, [{ price: 10 }])])))
      .mockRejectedValueOnce(new PricesError('down', 'http', 503));
    const { p } = run(ids(45), fetchBatch);
    const entries = await p;
    expect(fetchBatch).toHaveBeenCalledTimes(2);
    expect(computeWorth(ids(45), entries, US, 'withShipping', true)).toMatchObject({ pricedCount: 20, ownedCount: 45 });
  });

  it('saves progress, and a later run asks only for games without a fresh price', async () => {
    await run(ids(25), fakeBatch()).p;
    expect(JSON.parse((await AsyncStorage.getItem(WORTH_CACHE_KEY))!).entries).toHaveProperty('25');
    resetCollectionWorthCache(); // as after an app restart
    const again = fakeBatch();
    await run(ids(30), again).p;
    expect(again.mock.calls.map((c) => c[0])).toEqual([['26', '27', '28', '29', '30']]);
  });

  it('asks again for prices older than a day, but keeps using the old one if that fails', async () => {
    let clock = NOW;
    await run(['1'], fakeBatch(), { now: () => clock }).p;
    clock = NOW + WORTH_TTL_MS + 1;
    const failing = jest.fn(async () => {
      throw new PricesError('offline', 'network');
    });
    const entries = await run(['1'], failing, { now: () => clock }).p;
    expect(failing).toHaveBeenCalledTimes(1);
    expect(computeWorth(['1'], entries, US, 'withShipping', true).pricedCount).toBe(1);
  });

  it('looks again sooner (after 3 h) at a game nobody sells', async () => {
    const none = jest.fn(async (batch: string[]) => new Map(batch.map((id) => [id, infoFor(id, [])])));
    await run(['1'], none).p;
    await run(['1'], none).p;
    expect(none).toHaveBeenCalledTimes(1);
    const later = jest.fn(async (batch: string[]) => new Map(batch.map((id) => [id, infoFor(id, [{ price: 5 }])])));
    const entries = await run(['1'], later, { now: () => NOW + 4 * 3600_000 }).p;
    expect(later).toHaveBeenCalledTimes(1);
    expect(computeWorth(['1'], entries, US, 'withShipping', true).pricedCount).toBe(1);
  });

  it("uses the game page's cache for games it holds, without asking or writing to it", async () => {
    peek.mockImplementation(async (id: string) => (id === '2' ? infoFor('2', [{ price: 30 }]) : null));
    const fetchBatch = fakeBatch();
    const entries = await run(['1', '2', '3'], fetchBatch).p;
    expect(fetchBatch.mock.calls.map((c) => c[0])).toEqual([['1', '3']]);
    expect(entries['2'].p['withShipping|local']).toBe(30);
    expect(await AsyncStorage.getAllKeys()).toEqual([WORTH_CACHE_KEY]);
  });

  it('reads the real game page cache (peekPrices) when a game was opened lately', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => rawPrices }));
    const realFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      expect(await peekPrices('13', US)).toBeNull();
      await getPrices('13', US);
      expect((await peekPrices('13', US))?.items.length).toBeGreaterThan(0);
      expect(await peekPrices('174430', US)).toBeNull();
    } finally {
      global.fetch = realFetch;
    }
  });

  it('stops when cancelled, and saves nothing more', async () => {
    let cancelled = false;
    const fetchBatch = fakeBatch();
    fetchBatch.mockImplementation(async (batch: string[]) => {
      cancelled = true;
      return new Map(batch.map((id) => [id, infoFor(id, [{ price: 10 }])]));
    });
    const entries = await priceCollection(ids(45), US, () => undefined, () => cancelled, { peek, fetchBatch, sleep, now: () => NOW });
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(Object.keys(entries)).toHaveLength(0);
  });

  it('a Delete all my data during a request means nothing is saved afterwards', async () => {
    const fetchBatch = fakeBatch();
    let release: () => void = () => undefined;
    fetchBatch.mockImplementation(
      (batch: string[]) =>
        new Promise((resolve) => {
          release = () => resolve(new Map(batch.map((id) => [id, infoFor(id, [{ price: 10 }])])));
        })
    );
    const { p } = run(ids(5), fetchBatch);
    await new Promise((r) => setTimeout(r, 0));
    await deleteAllMyData();
    release();
    await p;
    expect(await AsyncStorage.getItem(WORTH_CACHE_KEY)).toBeNull();
  });
});

describe('deleteAllMyData and collection worth', () => {
  it('removes the saved prices and forgets the in-memory copy', async () => {
    const batch = jest.fn(async (b: string[]) => new Map(b.map((id) => [id, infoFor(id, [{ price: 10 }])])));
    const deps = { peek: async () => null, fetchBatch: batch, sleep: async () => undefined, now: () => Date.now() };
    await priceCollection(['1', '2'], US, () => undefined, undefined, deps);
    expect(await AsyncStorage.getItem(WORTH_CACHE_KEY)).not.toBeNull();
    await deleteAllMyData();
    expect(await AsyncStorage.getItem(WORTH_CACHE_KEY)).toBeNull();
    await priceCollection(['1', '2'], US, () => undefined, undefined, deps);
    expect(batch).toHaveBeenCalledTimes(2); // asked again: nothing was remembered
  });
});

describe('the showCollectionWorth setting', () => {
  const saved = async () => JSON.parse((await AsyncStorage.getItem('@rfg/settings')) ?? '{}');
  beforeEach(() => useSettingsStore.setState({ showCollectionWorth: false }));

  it('is off by default', () => {
    expect(useSettingsStore.getInitialState().showCollectionWorth).toBe(false);
  });

  it('is saved with the other settings, and loads back', async () => {
    await useSettingsStore.getState().setShowCollectionWorth(true);
    expect(await saved()).toMatchObject({ showCollectionWorth: true });
    await useSettingsStore.getState().setBggUsername('dave');
    expect(await saved()).toMatchObject({ bggUsername: 'dave', showCollectionWorth: true });
    useSettingsStore.setState({ showCollectionWorth: false });
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().showCollectionWorth).toBe(true);
  });

  it('stays off for settings saved before it existed, or with an odd value', async () => {
    await AsyncStorage.setItem('@rfg/settings', JSON.stringify({ bggUsername: 'dave' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().showCollectionWorth).toBe(false);
    await AsyncStorage.setItem('@rfg/settings', JSON.stringify({ showCollectionWorth: 'yes' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().showCollectionWorth).toBe(false);
  });
});

describe('unpricedIds after a run cut short', () => {
  it('lists only games BoardGamePrices was asked about (review O-unpriced)', async () => {
    const { priceCollection, resetCollectionWorthCache: reset } = require('@/services/collectionWorth');
    reset();
    const ids = Array.from({ length: 40 }, (_, i) => String(100 + i));
    let calls = 0;
    const entries = await priceCollection(ids, US, () => undefined, () => false, {
      peek: async () => null,
      sleep: async () => undefined,
      fetchBatch: async (batch: string[]) => {
        if (++calls > 1) throw new Error('offline');
        return new Map(batch.map((id, i) => [id, i < 15 ? infoFor(id, [{ price: 10 }]) : infoFor(id, [])]));
      },
    });
    const w = computeWorth(ids, entries, US, 'withShipping', true);
    expect(w.pricedCount).toBe(15);
    expect(w.unpricedIds).toEqual(ids.slice(15, 20));
  });
});
