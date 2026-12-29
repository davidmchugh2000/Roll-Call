/** Review G: price memory. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  memoryPrice, observePrice, rememberPrice, resetPriceMemoryCache, sinceLabel, PRICE_MEMORY_KEY, MAX_PRICE_GAMES, MAX_VARIANTS,
  type PriceVariant, type PriceMemory,
} from '@/services/priceMemory';
import { bestDeals, parsePriceResponse } from '@/services/prices';
import { rawPrices } from '../helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const V: PriceVariant = { currency: 'USD', destination: 'US', mode: 'withShipping', localOnly: true };
const DAY = 86400000;
beforeEach(async () => { await AsyncStorage.clear(); resetPriceMemoryCache(); });

describe('G price memory size', () => {
  it('browsing 5,000 games keeps <= 300 games and a bounded blob', async () => {
    for (let i = 0; i < 5000; i++) await rememberPrice(String(100000 + i), V, 20 + (i % 50), 1e12 + i, 1e12 + i);
    const raw = (await AsyncStorage.getItem(PRICE_MEMORY_KEY))!;
    const games = Object.keys(JSON.parse(raw).games).length;
    console.log('G size after 5000 games (bytes):', raw.length, 'games', games);
    expect(games).toBeLessThanOrEqual(MAX_PRICE_GAMES);
    expect(raw.length).toBeLessThan(120_000);
  });
  it('worst case: 300 games x 6 variants stays small and variants are capped', async () => {
    let mem: PriceMemory = {};
    for (let g = 0; g < 400; g++) for (let v = 0; v < 9; v++)
      mem = observePrice(mem, String(g), { ...V, currency: 'C' + v }, 20 + v, 1e12 + g * 10 + v).memory;
    expect(Object.keys(mem).length).toBe(MAX_PRICE_GAMES);
    expect(Object.values(mem).every((x) => Object.keys(x.variants).length <= MAX_VARIANTS)).toBe(true);
    console.log('G worst-case bytes:', JSON.stringify({ v: 1, games: mem }).length);
  });
});

describe('G like with like', () => {
  const base = () => observePrice({}, '13', V, 50, 1000).memory;
  const drop = (v: PriceVariant) => observePrice(base(), '13', v, 30, 2000).line;
  it('same variant: drop shows (control)', () => expect(drop(V)).toMatchObject({ kind: 'drop' }));
  it.each([
    ['currency', { ...V, currency: 'EUR' }],
    ['destination', { ...V, destination: 'DE' }],
    ['shipping mode', { ...V, mode: 'withoutShipping' as const }],
    ['store filter', { ...V, localOnly: false }],
  ])('different %s: no line', (_n, v) => expect(drop(v as PriceVariant)).toBeNull());
  it('currency/destination are case-insensitive', () => {
    expect(drop({ ...V, currency: 'usd', destination: 'us' })).toMatchObject({ kind: 'drop' });
  });
  it('USD record vs EUR price: a 20 EUR price never reads as a drop from 50 USD', () => {
    expect(observePrice(base(), '13', { ...V, currency: 'EUR' }, 20, 2000).line).toBeNull();
  });
  // BUG: an offer with unknown shipping has total == product (shipping not in it) but is
  // compared against true with-shipping totals.
  it('with-shipping mode: unknown-shipping offer (total excludes shipping) must not read as a drop', () => {
    const known = JSON.parse(JSON.stringify(rawPrices));
    // keep only offers with known shipping in the first look
    known.items[0].prices = known.items[0].prices.filter((p: any) => p.shipping_known);
    // Adapted (H4): known shipping now ranks first, so the second look has
    // only unknown-shipping offers for its top deal to have unknown shipping.
    const unknown = JSON.parse(JSON.stringify(rawPrices));
    unknown.items[0].prices = unknown.items[0].prices.filter((p: any) => !p.shipping_known);
    const infoA = parsePriceResponse(known, '13');
    const infoB = parsePriceResponse(unknown, '13');
    const topA = bestDeals(infoA, ['GB'], 5, 'US', 'withShipping', true)[0];
    const topB = bestDeals(infoB, ['GB'], 5, 'US', 'withShipping', true)[0];
    expect(topA.shipping).not.toBeNull();
    expect(topB.shipping).toBeNull(); // top deal is the unknown-shipping one
    // Adapted (M21 fix): observePrice only sees a number, so the app now picks
    // the number to remember with memoryPrice (DealsSection uses it), which
    // skips an unknown-shipping top deal in with-shipping mode.
    expect(memoryPrice(topA, 'withShipping')).toBe(topA.total);
    expect(memoryPrice(topB, 'withShipping')).toBeNull();
    expect(memoryPrice(topB, 'withoutShipping')).toBe(topB.product);
    const m1 = observePrice({}, '13', V, memoryPrice(topA, 'withShipping')!, 1000).memory;
    const p2 = memoryPrice(topB, 'withShipping');
    const line = p2 === null ? null : observePrice(m1, '13', V, p2, 2000).line;
    expect(line).toBeNull();
  });
});

describe('G labels', () => {
  const now = new Date(2026, 11, 8, 12).getTime(); // Tue
  it('today / weekday within a week / date after / month+year after ~a year', () => {
    expect(sinceLabel(now - 1000, now)).toBe('today');
    expect(sinceLabel(now - 2 * DAY, now)).toBe('Sun');
    expect(sinceLabel(now - 6 * DAY, now)).toBe('Wed');
    expect(sinceLabel(now - 7 * DAY, now)).toBe('Dec 1');
    expect(sinceLabel(now - 20 * DAY, now)).toBe('Nov 18');
    expect(sinceLabel(now - 400 * DAY, now)).toBe('Nov 2025');
    expect(sinceLabel(now + 3 * DAY, now)).toBe('today');
  });
});
