import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  countryFromLocale,
  regionForCountry,
  deviceRegion,
  stockStatus,
  parsePriceResponse,
  bestDeals,
  mainItemUrl,
  formatPrice,
  countryFlag,
  priceUrl,
  fetchPrices,
  getPrices,
  PRICES_TTL_MS,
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
    expect(regionForCountry('GB')).toEqual({ currency: 'GBP', destination: 'GB', languages: ['GB'] });
    expect(regionForCountry('DK')).toMatchObject({ currency: 'DKK', destination: 'DK' });
    expect(regionForCountry('SE')).toMatchObject({ currency: 'SEK', destination: 'SE' });
    expect(regionForCountry('DE')).toEqual({ currency: 'EUR', destination: 'DE', languages: ['DE', 'GB'] });
  });

  it('sends other euro countries to the German store region', () => {
    expect(regionForCountry('FR')).toEqual({ currency: 'EUR', destination: 'DE', languages: ['GB'] });
    expect(regionForCountry('IE')).toMatchObject({ currency: 'EUR', destination: 'DE' });
  });

  it('falls back to US', () => {
    expect(regionForCountry('AU')).toEqual({ currency: 'USD', destination: 'US', languages: ['GB'] });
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
            { link: 'l', price: '12.50', product: null, shipping: null, stock: null, shipping_known: true, country: null },
            { link: '', price: 3, product: 3, shipping: 0, stock: 'Y', shipping_known: true, country: 'GB' },
            { link: 'l2', price: 'n/a', product: 3, shipping: 0, stock: 'Y', shipping_known: true, country: 'GB' },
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
      { total: 12.5, product: 12.5, shipping: null, stock: 'unknown', country: '', link: 'l' },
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

describe('bestDeals', () => {
  const info = parsePriceResponse(rawPrices, '13');

  it('puts in-stock offers first, cheapest total first, in the user\'s languages', () => {
    const deals = bestDeals(info, ['GB'], 4);
    expect(deals.map((d) => d.total)).toEqual([39.99, 44.99, 50.51, 50.89]);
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
});
