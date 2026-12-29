import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  countryFromLocale,
  regionForCountry,
  deviceRegion,
  stockStatus,
  parsePriceResponse,
  bestDeals,
  abroadCount,
  isLocalStore,
  dealPrice,
  dealPriceText,
  toDealPriceMode,
  isSvgUrl,
  mainItemUrl,
  formatPrice,
  countryFlag,
  priceUrl,
  fetchPrices,
  getPrices,
  PRICES_TTL_MS,
  PRICES_EMPTY_TTL_MS,
  TIMEOUT_MS,
  PricesError,
  isPriceInfo,
  regionLabel,
  storeLabel,
  countryName,
  type PriceInfo,
  type RawPriceResponse,
} from '@/services/prices';
import { rawPrices } from './helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('region from locale', () => {
  it.each([
    ['en-US', 'US'],
    ['en-GB', 'GB'],
    ['en_GB', 'GB'],
    ['da-DK', 'DK'],
    ['zh-Hans-CN', 'CN'],
    ['de-DE-u-co-phonebk', 'DE'],
    ['en', null],
    ['', null],
    [undefined, null],
  ])('%s -> %s', (locale, country) => {
    expect(countryFromLocale(locale)).toBe(country);
  });

  it('maps supported countries to their own currency and destination', () => {
    expect(regionForCountry('GB')).toEqual({ currency: 'GBP', destination: 'GB', languages: ['GB'], country: 'GB' });
    expect(regionForCountry('DK')).toMatchObject({ currency: 'DKK', destination: 'DK' });
    expect(regionForCountry('SE')).toMatchObject({ currency: 'SEK', destination: 'SE' });
    expect(regionForCountry('DE')).toEqual({ currency: 'EUR', destination: 'DE', languages: ['DE', 'GB'], country: 'DE' });
    expect(regionForCountry('US')).toEqual({ currency: 'USD', destination: 'US', languages: ['GB'], country: 'US' });
  });

  it('sends other euro countries to the German store region', () => {
    expect(regionForCountry('FR')).toEqual({ currency: 'EUR', destination: 'DE', languages: ['GB'], country: 'FR' });
    expect(regionForCountry('IE')).toMatchObject({ currency: 'EUR', destination: 'DE' });
  });

  it('sends other European countries to the European region, where their own stores count as local (M13)', () => {
    for (const c of ['PL', 'CZ', 'HU', 'RO', 'NO', 'IS', 'LI', 'CH']) {
      expect(regionForCountry(c)).toMatchObject({ currency: 'EUR', destination: 'DE', country: c });
      expect(regionForCountry(c).fallback).toBeUndefined();
    }
    expect(regionForCountry('CH').languages).toContain('DE');
    expect(isLocalStore('PL', 'DE', 'PL')).toBe(true);
    expect(isLocalStore('FR', 'DE', 'PL')).toBe(true);
    expect(isLocalStore('US', 'DE', 'PL')).toBe(false);
  });

  it('falls back to US', () => {
    expect(regionForCountry('AU')).toEqual({ currency: 'USD', destination: 'US', languages: ['GB'], country: 'AU', fallback: true });
    expect(regionForCountry(null)).toEqual({ currency: 'USD', destination: 'US', languages: ['GB'], fallback: true });
    expect(regionForCountry(null)).toMatchObject({ destination: 'US' });
    expect(deviceRegion('en')).toMatchObject({ destination: 'US' });
    expect(deviceRegion('sv-SE')).toMatchObject({ destination: 'SE' });
  });
});

describe('stockStatus', () => {
  it('reads the documented codes', () => {
    expect(stockStatus('Y')).toBe('in_stock');
    expect(stockStatus('N')).toBe('out_of_stock');
    expect(stockStatus('P')).toBe('preorder');
    expect(stockStatus('?')).toBe('unknown');
    expect(stockStatus('')).toBe('unknown');
    expect(stockStatus(null)).toBe('unknown');
  });
});

describe('parsePriceResponse', () => {
  const info = parsePriceResponse(rawPrices, '13');

  it('keeps site details for attribution', () => {
    expect(info).toMatchObject({
      bggId: '13',
      currency: 'USD',
      sitename: 'BoardGamePrices.com',
      siteUrl: 'https://boardgameprices.com',
      logo: 'https://boardgameprices.com/img/meeple-logo-US.png',
    });
  });

  it('keeps only items for the requested BGG id', () => {
    expect(info.items.map((i) => i.id)).toEqual([949, 9608, 9610]);
  });

  it('parses offers, string shipping and unknown shipping', () => {
    const [first, , third] = info.items[0].offers;
    expect(first).toEqual({
      total: 44.99,
      product: 39.99,
      shipping: 5,
      stock: 'in_stock',
      country: 'US',
      link: 'https://boardgameprices.com/item/go?source=A&storeitemid=6246086',
    });
    expect(third.shipping).toBeNull();
    expect(info.items[0].languages).toEqual(['GB']);
  });

  it('copes with missing and odd fields', () => {
    const odd = {
      currency: 'GBP',
      sitename: '',
      url: '',
      logo: '',
      items: [
        {
          id: 1,
          name: 'X',
          url: 'u',
          versions: [],
          external_id: '7',
          prices: [
            { link: 'https://x.test/l', price: '12.50', product: null, shipping: null, stock: null, shipping_known: true, country: null },
            { link: '', price: 3, product: 3, shipping: 0, stock: 'Y', shipping_known: true, country: 'GB' },
            { link: 'https://x.test/l2', price: 'n/a', product: 3, shipping: 0, stock: 'Y', shipping_known: true, country: 'GB' },
          ],
        },
        { id: 2, name: 'Y', url: 'u2', external_id: null, prices: null },
      ],
    } as unknown as RawPriceResponse;
    const parsed = parsePriceResponse(odd, '7');
    expect(parsed.sitename).toBe('BoardGamePrices');
    expect(parsed.siteUrl).toBe('https://boardgameprices.com');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].languages).toEqual([]);
    expect(parsed.items[0].offers).toEqual([
      { total: 12.5, product: 12.5, shipping: null, stock: 'unknown', country: '', link: 'https://x.test/l' },
    ]);
    expect(parsed.items[1].offers).toEqual([]);
  });

  it('handles an empty result', () => {
    const empty = { ...rawPrices, items: [] };
    expect(parsePriceResponse(empty, '13').items).toEqual([]);
    expect(bestDeals(parsePriceResponse(empty, '13'), ['GB'])).toEqual([]);
  });

  it('rejects responses that are not price data', () => {
    expect(() => parsePriceResponse({ error: 'x' } as unknown as RawPriceResponse, '13')).toThrow();
  });
});

describe('parsePriceResponse with bad data', () => {
  const offer = (over: Record<string, unknown> = {}) => ({
    link: 'https://boardgameprices.com/item/go?source=A&storeitemid=1',
    price: 20,
    product: 15,
    shipping: '5.00',
    stock: 'Y',
    shipping_known: true,
    country: 'US',
    ...over,
  });
  const response = (items: unknown, extra: Record<string, unknown> = {}) =>
    ({ currency: 'USD', sitename: 'BGP', url: 'https://boardgameprices.com', logo: '', items, ...extra }) as unknown;
  const item = (prices: unknown, extra: Record<string, unknown> = {}) => ({
    id: 1,
    name: 'Catan',
    url: 'https://boardgameprices.com/item/show/1',
    external_id: '13',
    versions: { lang: ['GB'] },
    prices,
    ...extra,
  });
  const offersOf = (raw: unknown) => parsePriceResponse(raw, '13').items[0]?.offers ?? [];

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', '<html>Maintenance</html>'],
    ['a number', 42],
    ['an array', []],
    ['an error object', { error: 'rate limited' }],
    ['items missing', { currency: 'USD', sitename: 'x' }],
    ['items an object', { items: { a: 1 } }],
    ['items a string', { items: 'none' }],
  ])('rejects %s as a format error', (_n, raw) => {
    expect(() => parsePriceResponse(raw, '13')).toThrow(PricesError);
    try {
      parsePriceResponse(raw, '13');
    } catch (e) {
      expect((e as PricesError).kind).toBe('format');
    }
  });

  it('treats null and empty items as a valid, empty result', () => {
    expect(parsePriceResponse(response(null), '13').items).toEqual([]);
    expect(parsePriceResponse(response([]), '13').items).toEqual([]);
  });

  it('keeps an item with no prices, null prices, or prices that are not a list', () => {
    const parsed = parsePriceResponse(response([item([]), item(null, { id: 2 }), item({ a: 1 }, { id: 3 })]), '13');
    expect(parsed.items.map((i) => i.offers)).toEqual([[], [], []]);
  });

  it('skips items that are not objects', () => {
    const parsed = parsePriceResponse(response([null, 5, 'x', [], item([offer()])]), '13');
    expect(parsed.items).toHaveLength(1);
  });

  it('reads prices sent as strings', () => {
    const [a, b, c, d] = offersOf(
      response([
        item([
          offer({ price: '44.99', product: '39.99' }),
          offer({ link: 'https://x.test/2', price: '12,50', product: '12,50', shipping: '0,00' }),
          offer({ link: 'https://x.test/3', price: '1,234.50', product: '1,234.50' }),
          offer({ link: 'https://x.test/4', price: '$9.99', product: '$9.99' }),
        ]),
      ])
    );
    expect(a).toMatchObject({ total: 44.99, product: 39.99, shipping: 5 });
    expect(b).toMatchObject({ total: 12.5, shipping: 0 });
    expect(c.total).toBe(1234.5);
    expect(d.total).toBe(9.99);
  });

  it('drops offers with a missing, zero, negative, NaN or non-numeric price', () => {
    const bad = [undefined, null, '', 'n/a', 'free', 0, '0.00', -5, NaN, Infinity, {}, [], true];
    const prices = bad.map((price, i) => offer({ link: `https://x.test/${i}`, price }));
    expect(offersOf(response([item([...prices, offer()])]))).toHaveLength(1);
  });

  it('drops offers with a missing, empty or unsafe link', () => {
    const links = [undefined, null, '', 42, 'l', '/relative', 'javascript:alert(1)', 'intent://x', 'ftp://x.test/a', 'https://'];
    const prices = links.map((link) => offer({ link }));
    expect(offersOf(response([item(prices)]))).toEqual([]);
    expect(offersOf(response([item([offer({ link: 'http://x.test/a' })])]))).toHaveLength(1);
  });

  it('drops offers that are not objects', () => {
    expect(offersOf(response([item([null, 3, 'x', [], offer()])]))).toHaveLength(1);
  });

  it('treats shipping "5.00" as 5 and numeric 0 as free only when known', () => {
    const [str, free, unknown, flagMissingZero, flagMissingCharge, garbage, negative] = offersOf(
      response([
        item([
          offer({ link: 'https://x.test/1', shipping: '5.00' }),
          offer({ link: 'https://x.test/2', shipping: 0, shipping_known: true }),
          offer({ link: 'https://x.test/3', shipping: 0, shipping_known: false }),
          offer({ link: 'https://x.test/4', shipping: 0, shipping_known: undefined }),
          offer({ link: 'https://x.test/5', shipping: '4.50', shipping_known: undefined }),
          offer({ link: 'https://x.test/6', shipping: 'abc', shipping_known: true }),
          offer({ link: 'https://x.test/7', shipping: -3, shipping_known: true }),
        ]),
      ])
    );
    expect(str.shipping).toBe(5);
    expect(free.shipping).toBe(0);
    expect(unknown.shipping).toBeNull();
    expect(flagMissingZero.shipping).toBeNull();
    expect(flagMissingCharge.shipping).toBe(4.5);
    expect(garbage.shipping).toBeNull();
    expect(negative.shipping).toBeNull();
  });

  it('reads shipping_known sent as a string or number', () => {
    const [no, yes] = offersOf(
      response([
        item([
          offer({ link: 'https://x.test/1', shipping: 0, shipping_known: 'false' }),
          offer({ link: 'https://x.test/2', shipping: 0, shipping_known: 1 }),
        ]),
      ])
    );
    expect(no.shipping).toBeNull();
    expect(yes.shipping).toBe(0);
  });

  it('maps unknown stock values to unknown', () => {
    const stocks = ['Y', 'y', ' N ', 'P', '?', '', null, undefined, 5, 'maybe'];
    const offers = offersOf(response([item(stocks.map((stock, i) => offer({ link: `https://x.test/${i}`, stock })))]));
    expect(offers.map((o) => o.stock)).toEqual([
      'in_stock',
      'in_stock',
      'out_of_stock',
      'preorder',
      'unknown',
      'unknown',
      'unknown',
      'unknown',
      'unknown',
      'unknown',
    ]);
  });

  it('tolerates a non-string country, name, thumbnail and versions', () => {
    const parsed = parsePriceResponse(
      response([
        item([offer({ country: 5 })], {
          name: 7,
          thumbnail: { x: 1 },
          versions: { lang: ['gb', 5, null] },
          url: 'not a url',
        }),
      ]),
      '13'
    );
    const it0 = parsed.items[0];
    expect(it0.offers[0].country).toBe('');
    expect(it0.name).toBe('');
    expect(it0.thumbnail).toBe('');
    expect(it0.languages).toEqual(['GB']);
    expect(it0.url).toBe('https://boardgameprices.com');
  });

  it('gives items without a usable id distinct ids', () => {
    const parsed = parsePriceResponse(response([item([], { id: 'x' }), item([], { id: null })]), '13');
    expect(new Set(parsed.items.map((i) => i.id)).size).toBe(2);
  });

  it('drops the same link repeated across items, so list keys stay unique', () => {
    const parsed = parsePriceResponse(response([item([offer(), offer()]), item([offer()], { id: 2 })]), '13');
    expect(parsed.items.flatMap((i) => i.offers)).toHaveLength(1);
  });

  it('falls back on site details and the requested currency', () => {
    const parsed = parsePriceResponse(
      { items: [], currency: 5, sitename: ' ', url: 'javascript:x', logo: 'data:image/png;base64,AAAA' },
      '13',
      'GBP'
    );
    expect(parsed).toMatchObject({
      currency: 'GBP',
      sitename: 'BoardGamePrices',
      siteUrl: 'https://boardgameprices.com',
      logo: '',
    });
  });

  it('limits offers per item', () => {
    const many = Array.from({ length: 40 }, (_, i) => offer({ link: `https://x.test/${i}` }));
    expect(offersOf(response([item(many)]))).toHaveLength(15);
  });
});

describe('isPriceInfo', () => {
  const good = parsePriceResponse(rawPrices, '13');
  it('accepts parsed responses and rejects other shapes', () => {
    expect(isPriceInfo(good)).toBe(true);
    expect(isPriceInfo(JSON.parse(JSON.stringify(good)))).toBe(true);
    for (const bad of [null, 'x', [], {}, { ...good, items: null }, { ...good, items: [{ url: 'u' }] }, { ...good, currency: 5 }]) {
      expect(isPriceInfo(bad)).toBe(false);
    }
  });
});

describe('store names', () => {
  const offerWith = (extra: Record<string, unknown>) => ({
    ...rawPrices,
    items: [{ ...rawPrices.items![0], prices: [{ ...rawPrices.items![0].prices![0], ...extra }] }],
  });

  it('has none in a real response (their API does not send store names)', () => {
    const info = parsePriceResponse(rawPrices, '13');
    info.items.forEach((it) => it.offers.forEach((o) => expect(o.store).toBeUndefined()));
  });

  it('reads a store name if one ever arrives, trimmed', () => {
    expect(parsePriceResponse(offerWith({ store: '  Game  Nerdz ' }), '13').items[0].offers[0].store).toBe('Game Nerdz');
    expect(parsePriceResponse(offerWith({ storename: 'Board Haven' }), '13').items[0].offers[0].store).toBe('Board Haven');
    expect(parsePriceResponse(offerWith({ store: { name: 'Asmodee' } }), '13').items[0].offers[0].store).toBe('Asmodee');
  });

  it('ignores empty or odd store values', () => {
    for (const store of ['', '   ', 42, null, ['x'], {}]) {
      expect(parsePriceResponse(offerWith({ store }), '13').items[0].offers[0].store).toBeUndefined();
    }
  });

  it('keeps store names through the device cache check', () => {
    const named = parsePriceResponse(offerWith({ store: 'Game Nerdz' }), '13');
    expect(isPriceInfo(JSON.parse(JSON.stringify(named)))).toBe(true);
    const broken = JSON.parse(JSON.stringify(named));
    broken.items[0].offers[0].store = 5;
    expect(isPriceInfo(broken)).toBe(false);
  });

  it('labels a deal by store name, else store country, else just "Store"', () => {
    expect(storeLabel({ store: 'Game Nerdz', country: 'US' })).toBe('Game Nerdz');
    expect(storeLabel({ country: 'US' })).toBe('Store in the US');
    expect(storeLabel({ country: 'DE' })).toBe('Store in Germany');
    expect(storeLabel({ country: 'XQ' })).toBe('Store in XQ');
    expect(storeLabel({ country: '' })).toBe('Store');
  });

  it('names countries', () => {
    expect(countryName('gb')).toBe('the UK');
    expect(countryName(' CA ')).toBe('Canada');
  });
});

describe('regionLabel', () => {
  it('names the region for messages', () => {
    expect(regionLabel(regionForCountry('US'))).toBe('the US');
    expect(regionLabel(regionForCountry('GB'))).toBe('the UK');
    expect(regionLabel(regionForCountry('FR'))).toBe('Europe');
    expect(regionLabel(regionForCountry('DK'))).toBe('Denmark');
    expect(regionLabel(regionForCountry('SE'))).toBe('Sweden');
  });
});

describe('bestDeals', () => {
  const info = parsePriceResponse(rawPrices, '13');

  it('puts in-stock offers first, cheapest total first, in the user\'s languages', () => {
    const deals = bestDeals(info, ['GB'], 4);
    // 39.99 and 50.51 have unknown shipping, so they follow the known totals (H4).
    expect(deals.map((d) => d.total)).toEqual([44.99, 50.89, 39.99, 50.51]);
    expect(deals.map((d) => d.shipping === null)).toEqual([false, false, true, true]);
    expect(deals.every((d) => d.itemName === 'Catan')).toBe(true);
    expect(deals[0]).toMatchObject({ itemId: 949, stock: 'in_stock' });
  });

  it('puts out-of-stock offers last even when cheaper', () => {
    const deals = bestDeals(info, ['GB'], 10);
    expect(deals[deals.length - 1]).toMatchObject({ total: 33.6, stock: 'out_of_stock' });
    expect(deals[deals.length - 2]).toMatchObject({ stock: 'unknown' });
  });

  it('includes other languages the user reads', () => {
    const deals = bestDeals(info, ['DE', 'GB'], 1);
    expect(deals[0]).toMatchObject({ itemName: 'Die Siedler von Catan', total: 29.5 });
  });

  it('falls back to any language when nothing matches', () => {
    const deals = bestDeals(info, ['SE'], 1);
    expect(deals).toHaveLength(1);
  });

  it('links "see all prices" to the best deal\'s item', () => {
    const deals = bestDeals(info, ['GB']);
    expect(mainItemUrl(info, deals)).toContain('/item/show/949/catan');
    expect(mainItemUrl({ ...info, items: [] }, [])).toBe('https://boardgameprices.com');
  });
});

describe('bestDeals with a destination country', () => {
  const offer = (country: string, total: number, stock: 'Y' | 'N' | 'P' | '?', n: number) => ({
    link: `https://boardgameprices.com/item/go?id=${n}`,
    price: total,
    product: total,
    shipping: 0,
    stock,
    shipping_known: true,
    country,
  });
  const item = (prices: ReturnType<typeof offer>[]) => ({
    id: 1,
    name: 'Catan',
    url: 'https://boardgameprices.com/item/show/1/catan',
    external_id: '13',
    versions: { lang: ['GB'] },
    prices,
  });
  const info = (prices: ReturnType<typeof offer>[]) =>
    parsePriceResponse(
      { currency: 'USD', sitename: 'BGP', url: 'https://boardgameprices.com', logo: '', items: [item(prices)] },
      '13'
    );
  const order = (i: PriceInfo, dest?: string) => bestDeals(i, ['GB'], 10, dest).map((d) => `${d.country}${d.total}`);

  it('puts stores in the destination country before cheaper foreign ones (a GB store no longer leads for a US user)', () => {
    const i = info([offer('GB', 38.42, 'Y', 1), offer('US', 44.99, 'Y', 2), offer('US', 50.89, 'Y', 3), offer('CA', 40, 'Y', 4)]);
    expect(order(i, 'US')).toEqual(['US44.99', 'US50.89', 'GB38.42', 'CA40']);
  });

  it('still orders by total within home and within foreign stores', () => {
    const i = info([offer('DE', 30, 'Y', 1), offer('US', 60, 'Y', 2), offer('GB', 20, 'Y', 3), offer('US', 45, 'Y', 4)]);
    expect(order(i, 'US')).toEqual(['US45', 'US60', 'GB20', 'DE30']);
  });

  it('keeps stock status ahead of country', () => {
    const i = info([offer('US', 10, 'N', 1), offer('GB', 50, 'Y', 2), offer('US', 20, '?', 3), offer('US', 30, 'P', 4)]);
    expect(order(i, 'US')).toEqual(['GB50', 'US30', 'US20', 'US10']);
  });

  it('is cheapest-first when no destination is given, and ignores case', () => {
    const i = info([offer('GB', 38.42, 'Y', 1), offer('US', 44.99, 'Y', 2)]);
    expect(order(i)).toEqual(['GB38.42', 'US44.99']);
    expect(order(i, 'us')).toEqual(['US44.99', 'GB38.42']);
  });

  it('does not change the input', () => {
    const i = info([offer('GB', 38.42, 'Y', 1), offer('US', 44.99, 'Y', 2)]);
    const before = JSON.stringify(i);
    bestDeals(i, ['GB'], 5, 'US');
    expect(JSON.stringify(i)).toBe(before);
  });
});

describe('stores in the user\'s country only', () => {
  const offer = (country: string, total: number, n: number) => ({
    link: `https://boardgameprices.com/item/go?id=${n}`,
    price: total,
    product: total,
    shipping: 0,
    stock: 'Y',
    shipping_known: true,
    country,
  });
  const info = (prices: ReturnType<typeof offer>[]) =>
    parsePriceResponse(
      {
        currency: 'USD',
        sitename: 'BGP',
        url: 'https://boardgameprices.com',
        logo: '',
        items: [{ id: 1, name: 'Catan', url: 'https://boardgameprices.com/item/show/1/catan', external_id: '13', versions: { lang: ['GB'] }, prices }],
      },
      '13'
    );
  const countries = (i: PriceInfo, dest: string, localOnly: boolean) =>
    bestDeals(i, ['GB'], 10, dest, 'withShipping', localOnly).map((d) => `${d.country}${d.total}`);

  it('keeps only US stores for a US user', () => {
    const i = info([offer('GB', 20, 1), offer('US', 45, 2), offer('CA', 30, 3), offer('US', 50, 4)]);
    expect(countries(i, 'US', true)).toEqual(['US45', 'US50']);
    expect(abroadCount(i, ['GB'], 'US')).toBe(2);
  });

  it('keeps any euro-area store for a euro user (destination DE), and drops DK, GB, US', () => {
    const i = info([offer('FR', 40, 1), offer('DE', 45, 2), offer('NL', 30, 3), offer('DK', 20, 4), offer('GB', 22, 5), offer('US', 25, 6)]);
    // Every euro-area store is local, so the cheapest comes first (review L9;
    // Germany used to sort first).
    expect(countries(i, 'DE', true)).toEqual(['NL30', 'FR40', 'DE45']);
    expect(countries(i, 'DE', false)).toEqual(['NL30', 'FR40', 'DE45', 'DK20', 'GB22', 'US25']);
    expect(abroadCount(i, ['GB'], 'DE')).toBe(3);
  });

  it('keeps only the exact country elsewhere (GB, DK, SE)', () => {
    const i = info([offer('GB', 20, 1), offer('IE', 18, 2), offer('DK', 25, 3), offer('SE', 28, 4)]);
    expect(countries(i, 'GB', true)).toEqual(['GB20']);
    expect(countries(i, 'DK', true)).toEqual(['DK25']);
    expect(countries(i, 'SE', true)).toEqual(['SE28']);
  });

  it('returns nothing when no store is local, and says how many are abroad', () => {
    const i = info([offer('GB', 20, 1), offer('CA', 30, 2), offer('DE', 25, 3)]);
    expect(countries(i, 'US', true)).toEqual([]);
    expect(abroadCount(i, ['GB'], 'US')).toBe(3);
  });

  it('keeps every store, home ones first then cheapest, when the setting is off (or not given)', () => {
    const i = info([offer('GB', 20, 1), offer('US', 45, 2), offer('CA', 30, 3)]);
    expect(countries(i, 'US', false)).toEqual(['US45', 'GB20', 'CA30']);
    expect(bestDeals(i, ['GB'], 10, 'US').map((d) => d.country)).toEqual(['US', 'GB', 'CA']);
  });

  it('does not filter without a destination', () => {
    const i = info([offer('GB', 20, 1), offer('US', 45, 2)]);
    expect(bestDeals(i, ['GB'], 10, undefined, 'withShipping', true)).toHaveLength(2);
  });

  it('applies the limit after filtering', () => {
    const i = info([offer('GB', 1, 1), offer('GB', 2, 2), offer('US', 45, 3), offer('US', 46, 4)]);
    expect(countries(i, 'US', true)).toEqual(['US45', 'US46']);
    expect(bestDeals(i, ['GB'], 1, 'US', 'withShipping', true)).toHaveLength(1);
  });

  it('treats a store with no country as abroad', () => {
    const i = info([offer('', 10, 1), offer('US', 45, 2)]);
    expect(countries(i, 'US', true)).toEqual(['US45']);
    expect(abroadCount(i, ['GB'], 'US')).toBe(1);
  });

  it('ignores case and spaces', () => {
    expect(isLocalStore(' us ', 'US')).toBe(true);
    expect(isLocalStore('fr', 'de')).toBe(true);
    expect(isLocalStore('US', '')).toBe(false);
    expect(isLocalStore('', 'US')).toBe(false);
  });
});

describe('deal price modes', () => {
  // The example from the product owner: $13.83 product + $24.59 shipping.
  const known = { total: 38.42, product: 13.83, shipping: 24.59 };
  const free = { total: 20, product: 20, shipping: 0 };
  const unknown = { total: 20, product: 20, shipping: null };
  const text = (o: Parameters<typeof dealPriceText>[0], m: 'withShipping' | 'withoutShipping') =>
    dealPriceText(o, m, 'USD', 'en-US');

  it('headlines the total with shipping and breaks it down underneath', () => {
    expect(text(known, 'withShipping')).toEqual({ main: '$38.42', detail: '$13.83 + $24.59 shipping' });
  });

  it('headlines the product price without shipping and shows the total underneath', () => {
    expect(text(known, 'withoutShipping')).toEqual({ main: '$13.83', detail: '$38.42 incl. shipping' });
  });

  it('says "Free shipping" in both modes', () => {
    expect(text(free, 'withShipping')).toEqual({ main: '$20.00', detail: 'Free shipping' });
    expect(text(free, 'withoutShipping')).toEqual({ main: '$20.00', detail: 'Free shipping' });
  });

  it('says shipping is missing when it is unknown, in both modes', () => {
    expect(text(unknown, 'withShipping')).toEqual({ main: '$20.00', detail: '+ shipping' });
    expect(text(unknown, 'withoutShipping')).toEqual({ main: '$20.00', detail: 'shipping unknown' });
  });

  it('picks the price for a mode', () => {
    expect(dealPrice(known, 'withShipping')).toBe(38.42);
    expect(dealPrice(known, 'withoutShipping')).toBe(13.83);
  });

  it('reads saved values, falling back to withShipping for anything else', () => {
    expect(toDealPriceMode('withoutShipping')).toBe('withoutShipping');
    expect(toDealPriceMode('withShipping')).toBe('withShipping');
    expect(toDealPriceMode(undefined)).toBe('withShipping');
    expect(toDealPriceMode('cheap')).toBe('withShipping');
    expect(toDealPriceMode(null)).toBe('withShipping');
  });

  describe('sorting', () => {
    const offer = (n: number, product: number, shipping: number, country = 'US', stock = 'Y') => ({
      link: `https://boardgameprices.com/item/go?id=${n}`,
      price: product + shipping,
      product,
      shipping,
      stock,
      shipping_known: true,
      country,
    });
    const info = (prices: ReturnType<typeof offer>[]) =>
      parsePriceResponse(
        {
          currency: 'USD',
          sitename: 'BGP',
          url: 'https://boardgameprices.com',
          logo: '',
          items: [{ id: 1, name: 'Catan', url: 'https://boardgameprices.com/item/show/1/catan', external_id: '13', versions: { lang: ['GB'] }, prices }],
        },
        '13'
      );
    // A: cheap product, dear shipping. B: dear product, free shipping. C: in between.
    const A = offer(1, 10, 20);
    const B = offer(2, 25, 0);
    const C = offer(3, 15, 12);
    const ids = (i: PriceInfo, mode: 'withShipping' | 'withoutShipping', dest?: string) =>
      bestDeals(i, ['GB'], 10, dest, mode).map((d) => d.link.slice(-1));

    it('defaults to the total', () => {
      expect(bestDeals(info([A, B, C]), ['GB'], 10).map((d) => d.link.slice(-1))).toEqual(['2', '3', '1']);
    });

    it('sorts by total with shipping', () => {
      expect(ids(info([A, B, C]), 'withShipping')).toEqual(['2', '3', '1']);
    });

    it('sorts by product price without shipping', () => {
      expect(ids(info([A, B, C]), 'withoutShipping')).toEqual(['1', '3', '2']);
    });

    it('still ranks stock and home country ahead of the price in either mode', () => {
      const oos = offer(4, 1, 0, 'US', 'N');
      const foreign = offer(5, 5, 0, 'GB');
      const i = info([oos, foreign, A, B]);
      expect(ids(i, 'withoutShipping', 'US')).toEqual(['1', '2', '5', '4']);
      expect(ids(i, 'withShipping', 'US')).toEqual(['2', '1', '5', '4']);
    });

    it('ranks unknown-shipping offers last in their group, in both modes (H4)', () => {
      const unk = { ...offer(6, 12, 0), shipping_known: false };
      const missingFlag = { ...offer(7, 5, 0), shipping_known: undefined as unknown as boolean };
      expect(ids(info([A, B, unk, missingFlag]), 'withShipping')).toEqual(['2', '1', '7', '6']);
      expect(ids(info([A, B, unk, missingFlag]), 'withoutShipping')).toEqual(['1', '2', '7', '6']);
    });

    it('unknown shipping still ranks above a worse stock or a foreign store', () => {
      const unk = { ...offer(6, 12, 0), shipping_known: false };
      const foreign = offer(5, 5, 0, 'GB');
      const oos = offer(4, 1, 0, 'US', 'N');
      expect(ids(info([oos, foreign, unk, B]), 'withShipping', 'US')).toEqual(['2', '6', '5', '4']);
    });
  });
});

describe('isSvgUrl', () => {
  it.each([
    'https://boardgameprices.com/img/logo.svg',
    'https://boardgameprices.com/img/logo.SVG',
    'https://boardgameprices.com/img/logo.svg?v=3',
    'https://boardgameprices.com/img/logo.svg#top',
  ])('detects %s', (url) => expect(isSvgUrl(url)).toBe(true));

  it.each([
    'https://boardgameprices.com/img/meeple-logo-US.png',
    'https://boardgameprices.com/img/logo.jpg?format=svg',
    'https://boardgameprices.com/svg/logo.png',
    'https://boardgameprices.com/img/logo.svgz',
    '',
  ])('does not flag %s', (url) => expect(isSvgUrl(url)).toBe(false));
});

describe('countryFlag', () => {
  it('turns country codes into flags', () => {
    expect(countryFlag('US')).toBe('🇺🇸');
    expect(countryFlag('gb')).toBe('🇬🇧');
    expect(countryFlag('')).toBe('');
    expect(countryFlag('USA')).toBe('');
  });
});

describe('formatPrice', () => {
  it('formats with the currency', () => {
    expect(formatPrice(39.99, 'USD', 'en-US')).toBe('$39.99');
    expect(formatPrice(5, 'GBP', 'en-GB')).toBe('£5.00');
  });

  it('falls back on a bad currency code', () => {
    expect(formatPrice(5, 'NOT A CURRENCY')).toBe('5.00 NOT A CURRENCY');
  });
});

describe('fetching', () => {
  const realFetch = global.fetch;
  const region = regionForCountry('US');
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    await AsyncStorage.clear();
    fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => rawPrices }));
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it('builds the documented URL', () => {
    expect(priceUrl(['13', '174430'], region)).toBe(
      'https://boardgameprices.com/api/info?sitename=Roll%20For%20Game&eid=13,174430&currency=USD&destination=US&sort=STOCK&preferred_language=GB'
    );
  });

  it('throws on HTTP errors', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
    await expect(fetchPrices('13', region)).rejects.toThrow(/503/);
  });

  it('caches prices for at least an hour', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
    const first = await getPrices('13', region);
    expect(first.stale).toBe(false);
    expect(first.value.items).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    jest.setSystemTime(1_000_000 + 60 * 60 * 1000);
    await getPrices('13', region);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    jest.setSystemTime(1_000_000 + PRICES_TTL_MS + 1);
    await getPrices('13', region);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('caches per region', async () => {
    await getPrices('13', region);
    await getPrices('13', regionForCountry('GB'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain('currency=GBP&destination=GB');
  });

  it('shows stale prices when offline, and fails with nothing cached', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
    await getPrices('13', region);
    jest.setSystemTime(1_000_000 + PRICES_TTL_MS + 1);
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const offline = await getPrices('13', region);
    expect(offline.stale).toBe(true);
    expect(offline.savedAt).toBe(1_000_000);
    expect(offline.value.items).toHaveLength(3);

    await expect(getPrices('174430', region)).rejects.toThrow('Network request failed');
  });

  const asResponse = (over: Record<string, unknown>) => ({ ok: true, status: 200, json: async () => rawPrices, ...over });
  const kindOf = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return (e as PricesError).kind;
    }
    return 'resolved';
  };
  const cacheKeys = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.includes('prices'));

  it.each([404, 429, 500, 503])('fails with an http error for status %s and caches nothing', async (status) => {
    fetchMock.mockResolvedValue(asResponse({ ok: false, status }));
    expect(await kindOf(getPrices('13', region))).toBe('http');
    expect(await cacheKeys()).toEqual([]);
  });

  it('fails with a format error on HTML or empty bodies with status 200, and caches nothing', async () => {
    fetchMock.mockResolvedValue(
      asResponse({
        json: async () => {
          throw new SyntaxError('JSON Parse error: Unexpected character: <');
        },
      })
    );
    expect(await kindOf(getPrices('13', region))).toBe('format');
    expect(await cacheKeys()).toEqual([]);
  });

  it.each([
    ['null', null],
    ['an error object', { error: 'nope' }],
    ['items as an object', { items: {} }],
    ['an array', []],
  ])('rejects 200 with %s, and caches nothing', async (_n, body) => {
    fetchMock.mockResolvedValue(asResponse({ json: async () => body }));
    expect(await kindOf(getPrices('13', region))).toBe('format');
    expect(await cacheKeys()).toEqual([]);
  });

  it('reports network failures as network errors', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    expect(await kindOf(getPrices('13', region))).toBe('network');
    expect(await cacheKeys()).toEqual([]);
  });

  it('times out a request that never answers, aborting it', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      signal = init.signal as AbortSignal;
      return new Promise(() => undefined);
    });
    const result = kindOf(getPrices('13', region));
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS + 1);
    expect(await result).toBe('timeout');
    expect(signal?.aborted).toBe(true);
    expect(TIMEOUT_MS).toBeLessThanOrEqual(10000);
    expect(await cacheKeys()).toEqual([]);
  });

  it('times out when the headers arrive but the body stalls', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    fetchMock.mockResolvedValue(asResponse({ json: () => new Promise(() => undefined) }));
    const result = kindOf(getPrices('13', region));
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS + 1);
    expect(await result).toBe('timeout');
  });

  it('clears its timer after a normal response', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    await getPrices('13', region);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('serves stale prices when a refresh gets an error, HTML or garbage, and keeps them', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
    await getPrices('13', region);
    jest.setSystemTime(1_000_000 + PRICES_TTL_MS + 1);
    const failures = [
      asResponse({ ok: false, status: 500 }),
      asResponse({
        json: async () => {
          throw new SyntaxError('bad');
        },
      }),
      asResponse({ json: async () => ({ error: 'x' }) }),
    ];
    for (const f of failures) {
      fetchMock.mockResolvedValueOnce(f);
      const res = await getPrices('13', region);
      expect(res).toMatchObject({ stale: true, savedAt: 1_000_000 });
      expect(res.value.items).toHaveLength(3);
    }
    // And a good response afterwards replaces them.
    const fresh = await getPrices('13', region);
    expect(fresh.stale).toBe(false);
  });

  it('does not let a malformed refresh overwrite good cached prices', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
    await getPrices('13', region);
    jest.setSystemTime(1_000_000 + PRICES_TTL_MS + 1);
    fetchMock.mockResolvedValueOnce(asResponse({ json: async () => ({ items: 'oops' }) }));
    await getPrices('13', region);
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    const res = await getPrices('13', region);
    expect(res.stale).toBe(true);
    expect(res.value.items.length).toBe(3);
  });

  it('ignores cached entries that are corrupt', async () => {
    await AsyncStorage.setItem(
      '@rfg/cache/prices/v1/13/USD/US',
      JSON.stringify({ savedAt: Date.now(), value: { items: 'garbage' } })
    );
    const res = await getPrices('13', region);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.value.items).toHaveLength(3);
    await AsyncStorage.setItem('@rfg/cache/prices/v1/13/USD/US', '{not json');
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await expect(getPrices('13', region)).rejects.toThrow();
  });

  describe('empty results', () => {
    const emptyBody = { currency: 'USD', sitename: 'BGP', url: 'https://boardgameprices.com', logo: '', items: [] };

    it('caches a valid empty result, but only for a shorter time', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
      fetchMock.mockResolvedValue(asResponse({ json: async () => emptyBody }));
      const first = await getPrices('13', region);
      expect(first.value.items).toEqual([]);
      jest.setSystemTime(1_000_000 + PRICES_EMPTY_TTL_MS - 1000);
      await getPrices('13', region);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      jest.setSystemTime(1_000_000 + PRICES_EMPTY_TTL_MS + 1000);
      await getPrices('13', region);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(PRICES_EMPTY_TTL_MS).toBeLessThan(PRICES_TTL_MS);
      expect(PRICES_EMPTY_TTL_MS).toBeGreaterThanOrEqual(60 * 60 * 1000);
    });

    it('treats items that have no offers the same way', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
      fetchMock.mockResolvedValue(
        asResponse({ json: async () => ({ ...emptyBody, items: [{ id: 1, name: 'X', url: 'https://boardgameprices.com/x', external_id: '13', prices: [] }] }) })
      );
      await getPrices('13', region);
      jest.setSystemTime(1_000_000 + PRICES_EMPTY_TTL_MS + 1000);
      await getPrices('13', region);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('replaces older offers when a successful refresh says there are none', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setTimeout', 'clearTimeout'] });
      await getPrices('13', region);
      jest.setSystemTime(1_000_000 + PRICES_TTL_MS + 1);
      fetchMock.mockResolvedValueOnce(asResponse({ json: async () => emptyBody }));
      const res = await getPrices('13', region);
      expect(res.stale).toBe(false);
      expect(res.value.items).toEqual([]);
    });
  });

  it('rejects ids that are not BGG ids without calling the API', async () => {
    for (const id of ['', 'abc', '13&eid=1', '13,14', '../x', '1.5']) {
      expect(await kindOf(getPrices(id, region))).toBe('invalid');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the requested currency when the response has none', async () => {
    fetchMock.mockResolvedValue(asResponse({ json: async () => ({ items: [] }) }));
    const res = await getPrices('13', regionForCountry('GB'));
    expect(res.value.currency).toBe('GBP');
  });
});
