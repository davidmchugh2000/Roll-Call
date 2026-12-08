/** Review B: BoardGamePrices client, deal ranking, region and cache compliance. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  bestDeals,
  abroadCount,
  dealPriceText,
  fetchPrices,
  formatPrice,
  getPrices,
  parsePriceResponse,
  priceUrl,
  regionForCountry,
  PRICES_TTL_MS,
  type PriceInfo,
  type RawPriceResponse,
} from '@/services/prices';
import { rawPrices } from '../helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const go = (id: number) => `https://boardgameprices.com/item/go?source=A&storeitemid=${id}`;
const offer = (o: Record<string, unknown>) => ({ discount: null, fee: 0, stock: 'Y', country: 'US', ...o });
const resp = (prices: unknown[], extra: Partial<RawPriceResponse> = {}): RawPriceResponse =>
  ({
    currency: 'USD',
    sitename: 'BoardGamePrices.com',
    url: 'https://boardgameprices.com',
    logo: 'https://boardgameprices.com/img/logo.png',
    items: [{ id: 1, name: 'Game', url: 'https://boardgameprices.com/item/show/1', versions: { lang: ['GB'] }, external_id: '13', prices }],
    ...extra,
  }) as unknown as RawPriceResponse;

describe('B unknown shipping with "Prices include shipping" on', () => {
  // Store A: $40 product, shipping unknown (API total = 40).
  // Store B: $38 product + $4 shipping = $42 known total.
  // Store A is NOT known to be cheaper: with any shipping at all it costs more.
  const info = parsePriceResponse(
    resp([
      offer({ link: go(1), price: 40, product: 40, shipping: 0, shipping_known: false }),
      offer({ link: go(2), price: 42, product: 38, shipping: '4.00', shipping_known: true }),
    ]),
    '13'
  );

  it('parses the unknown shipping as null (sanity)', () => {
    expect(info.items[0].offers[0].shipping).toBeNull();
  });

  // FAILS: unknown-shipping offers are ranked by product price alone, mixed in
  // with real totals, so they look like the cheapest total.
  // Review H4: fixed on roll-similar (b2db366), which is not on this branch;
  // left it.failing here (out of this batch) until that branch is merged.
  it.failing('does not rank an unknown-shipping offer above a known total it may well exceed', () => {
    const deals = bestDeals(info, ['GB'], 5, 'US', 'withShipping');
    expect(deals[0].link).toBe(go(2));
  });

  it('the headline for unknown shipping is marked as excluding shipping', () => {
    const t = dealPriceText({ total: 40, product: 40, shipping: null }, 'withShipping', 'USD', 'en-US');
    // Shows "$40.00" big, "+ shipping" small. Record what it shows.
    expect(t).toEqual({ main: '$40.00', detail: '+ shipping' });
  });

  // Review H4: fixed on roll-similar (b2db366), which is not on this branch;
  // left it.failing here (out of this batch) until that branch is merged.
  it.failing('with the fixture: unknown-shipping $39.99 is ranked first above $44.99 known total (same product price)', () => {
    const fx = parsePriceResponse(rawPrices, '13');
    const deals = bestDeals(fx, ['GB'], 5, 'US', 'withShipping');
    // FAILS today: first is go(6188557) (shipping unknown).
    expect(deals[0].shipping).not.toBeNull();
  });
});

describe('B euro region: local stores', () => {
  // A French shopper (destination DE, EUR). FR store is cheaper than DE store.
  const info = parsePriceResponse(
    resp([
      offer({ link: go(1), price: 50, product: 45, shipping: '5.00', shipping_known: true, country: 'DE' }),
      offer({ link: go(2), price: 30, product: 25, shipping: '5.00', shipping_known: true, country: 'FR' }),
    ], { currency: 'EUR' }),
    '13'
  );

  it('counts the FR store as local (not abroad) for a euro shopper', () => {
    expect(abroadCount(info, ['GB'], 'DE')).toBe(0);
  });

  // FAILS: bestDeals' "foreign" tie-break compares country === 'DE', so a
  // cheaper store in France/Netherlands/... is ranked below a dearer German one
  // even though isLocalStore() treats both as local.
  // Review L9, not fixed yet.
  it.failing('ranks the cheaper euro-area store first', () => {
    const deals = bestDeals(info, ['GB'], 5, 'DE', 'withShipping', true);
    expect(deals.map((d) => d.country)).toEqual(['FR', 'DE']);
  });
});

describe('B region fallback', () => {
  it('unsupported regions fall back to USD / US', () => {
    expect(regionForCountry('CA')).toMatchObject({ currency: 'USD', destination: 'US' });
    expect(regionForCountry(null)).toMatchObject({ currency: 'USD', destination: 'US' });
  });

  // FAILS: non-euro European countries get US prices and "Only stores in my
  // country" then keeps only US stores, for a shopper in Europe.
  it.each(['PL', 'CZ', 'HU', 'RO', 'NO', 'CH'])('%s shops in the European (DE / EUR) region, not the US', (c) => {
    expect(regionForCountry(c)).toMatchObject({ currency: 'EUR', destination: 'DE' });
  });
});

describe('B request building', () => {
  it('sends only sitename, eid, currency, destination, sort and language', () => {
    const url = new URL(priceUrl(['13'], regionForCountry('GB')));
    expect(url.origin + url.pathname).toBe('https://boardgameprices.com/api/info');
    expect([...url.searchParams.keys()].sort()).toEqual(['currency', 'destination', 'eid', 'preferred_language', 'sitename', 'sort']);
    expect(url.searchParams.get('sitename')).toBe('Roll For Game');
    expect(url.searchParams.get('eid')).toBe('13');
    expect(url.searchParams.get('currency')).toBe('GBP');
    expect(url.searchParams.get('destination')).toBe('GB');
  });

  it('batches several ids comma-separated and encodes them', () => {
    const url = priceUrl(['13', '174430', 'a&b'], regionForCountry('US'));
    expect(url).toContain('eid=13,174430,a%26b&');
  });
});

describe('B response handling', () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;
  beforeEach(async () => {
    await AsyncStorage.clear();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });
  const res = (body: string, status = 200) =>
    ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(body) }) as unknown as Response;
  const region = regionForCountry('US');

  it('never sends an Authorization header or cookies to boardgameprices', async () => {
    fetchMock.mockResolvedValue(res(JSON.stringify(rawPrices)));
    await fetchPrices('13', region);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/^https:\/\/boardgameprices\.com\/api\/info\?/);
    expect(Object.keys((init?.headers as Record<string, string>) ?? {}).map((k) => k.toLowerCase())).not.toContain('authorization');
  });

  it.each([
    ['HTML error page', '<html><body>502 Bad Gateway</body></html>', 200, 'format'],
    ['empty body', '', 200, 'format'],
    ['JSON array', '[]', 200, 'format'],
    ['items is an object', '{"items":{}}', 200, 'format'],
    ['HTTP 500', '{}', 500, 'http'],
    ['HTTP 429', '{}', 429, 'http'],
  ])('%s -> PricesError(%s)', async (_n, body, status, kind) => {
    fetchMock.mockResolvedValue(res(body, status as number));
    await expect(fetchPrices('13', region)).rejects.toMatchObject({ name: 'PricesError', kind });
  });

  it('a network failure is "network"', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(fetchPrices('13', region)).rejects.toMatchObject({ kind: 'network' });
  });

  it('items: null is a valid empty answer', async () => {
    fetchMock.mockResolvedValue(res('{"currency":"USD","items":null}'));
    await expect(fetchPrices('13', region)).resolves.toMatchObject({ items: [] });
  });

  it('keeps go-links exactly as sent (not resolved or rewritten)', async () => {
    fetchMock.mockResolvedValue(res(JSON.stringify(rawPrices)));
    const info = await fetchPrices('13', region);
    const sent = rawPrices.items![0].prices!.map((p) => p.link);
    for (const o of info.items[0].offers) expect(sent).toContain(o.link);
    expect(fetchMock).toHaveBeenCalledTimes(1); // no request to the go-link
  });

  it('caches for at least an hour: no second request at 59 minutes, empty answers included', async () => {
    const now = jest.spyOn(Date, 'now');
    const t0 = 1_800_000_000_000;
    now.mockReturnValue(t0);
    fetchMock.mockResolvedValue(res(JSON.stringify(resp([]))));
    await getPrices('13', region);
    now.mockReturnValue(t0 + 59 * 60 * 1000);
    await getPrices('13', region);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now.mockRestore();
  });

  it('a failed response is not cached (the next visit asks again)', async () => {
    fetchMock.mockResolvedValueOnce(res('<html>', 200)).mockResolvedValueOnce(res(JSON.stringify(rawPrices)));
    await expect(getPrices('13', region)).rejects.toBeTruthy();
    await expect(getPrices('13', region)).resolves.toMatchObject({ stale: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // FAILS: the cache keeps 60 games; browsing a 61st game within the hour
  // evicts the first, and going back to it calls the API again inside the
  // hour their terms ask for.
  // Review L10, not fixed yet.
  it.failing('does not re-request a game within the hour after browsing 60 other games', async () => {
    const now = jest.spyOn(Date, 'now');
    let t = 1_800_000_000_000;
    now.mockImplementation(() => t);
    fetchMock.mockImplementation(async () => res(JSON.stringify(rawPrices)));
    for (let i = 0; i <= 60; i++) {
      await getPrices(String(1000 + i), region);
      t += 30 * 1000; // one game every 30 s: 61 games in ~30 minutes
    }
    const calls = fetchMock.mock.calls.length;
    await getPrices('1000', region);
    now.mockRestore();
    expect(t - 1_800_000_000_000).toBeLessThan(PRICES_TTL_MS);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});

describe('B currency formatting', () => {
  it.each([
    [12.5, 'USD', 'en-US', '$12.50'],
    [12.5, 'GBP', 'en-GB', '£12.50'],
    [12.5, 'EUR', 'de-DE', '12,50 €'],
    [12.5, 'DKK', 'da-DK', '12,50 kr.'],
    [12.5, 'SEK', 'sv-SE', '12,50 kr'],
  ])('%s %s in %s -> %s', (n, cur, loc, out) => {
    expect(formatPrice(n, cur, loc)).toBe(out);
  });

  it('falls back to plain text for a bad currency code', () => {
    expect(formatPrice(3, 'not-a-currency', 'en-US')).toBe('3.00 not-a-currency');
  });

  it('unknown-shipping detail never claims free shipping', () => {
    const info: PriceInfo = parsePriceResponse(resp([offer({ link: go(9), price: 20, product: 20, shipping: 0, shipping_known: false })]), '13');
    const d = bestDeals(info, ['GB'], 5, 'US')[0];
    expect(dealPriceText(d, 'withShipping', 'USD', 'en-US').detail).not.toMatch(/free/i);
    expect(dealPriceText(d, 'withoutShipping', 'USD', 'en-US').detail).not.toMatch(/free/i);
  });
});
