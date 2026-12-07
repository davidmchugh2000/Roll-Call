/**
 * Unknown shipping ranks after known shipping (review finding H4).
 * Adapted from the independent review's B-prices tests.
 */
import { bestDeals, dealPriceText, parsePriceResponse, type RawPriceResponse } from '@/services/prices';
import { rawPrices } from './helpers/pricesFixture';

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

describe('unknown shipping with "Prices include shipping" on', () => {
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

  it('does not rank an unknown-shipping offer above a known total it may well exceed', () => {
    const deals = bestDeals(info, ['GB'], 5, 'US', 'withShipping');
    expect(deals[0].link).toBe(go(2));
  });

  it('the headline for unknown shipping is marked as excluding shipping', () => {
    const t = dealPriceText({ total: 40, product: 40, shipping: null }, 'withShipping', 'USD', 'en-US');
    // Shows "$40.00" big, "+ shipping" small. Record what it shows.
    expect(t).toEqual({ main: '$40.00', detail: '+ shipping' });
  });

  it('with the fixture: the $44.99 known total ranks above unknown-shipping $39.99 (same product price)', () => {
    const fx = parsePriceResponse(rawPrices, '13');
    const deals = bestDeals(fx, ['GB'], 5, 'US', 'withShipping');
    expect(deals[0].shipping).not.toBeNull();
  });
});

describe('unknown shipping with "Prices include shipping" off', () => {
  const info = parsePriceResponse(
    resp([
      offer({ link: go(1), price: 30, product: 30, shipping: 0, shipping_known: false }),
      offer({ link: go(3), price: 31, product: 31, shipping: 0 }), // flag missing: unknown too
      offer({ link: go(2), price: 42, product: 38, shipping: '4.00', shipping_known: true }),
    ]),
    '13'
  );

  it('still ranks known shipping first, then unknown by product price', () => {
    expect(bestDeals(info, ['GB'], 5, 'US', 'withoutShipping').map((d) => d.link)).toEqual([go(2), go(1), go(3)]);
  });
});
