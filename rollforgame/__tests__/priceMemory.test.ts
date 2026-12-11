import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MAX_PRICE_GAMES,
  MAX_VARIANTS,
  PRICE_MEMORY_KEY,
  capGames,
  meaningfulDrop,
  observePrice,
  parsePriceMemory,
  priceMemoryText,
  rememberPrice,
  resetPriceMemoryCache,
  shortPrice,
  sinceLabel,
  variantKey,
  type PriceMemory,
  type PriceVariant,
} from '@/services/priceMemory';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const DAY = 86400000;
// Mon 7 Dec 2026, 8 pm local.
const NOW = new Date(2026, 11, 7, 20, 0).getTime();
const US: PriceVariant = { currency: 'USD', destination: 'US', mode: 'withShipping', localOnly: true };

describe('price memory (I12)', () => {
  it('a change counts at $1 and 3% or more', () => {
    expect(meaningfulDrop(30, 29)).toBe(true);
    expect(meaningfulDrop(40, 39)).toBe(false); // $1 but 2.5%
    expect(meaningfulDrop(40, 39.01)).toBe(false); // under $1
    expect(meaningfulDrop(100, 98)).toBe(false); // $2 but 2%
    expect(meaningfulDrop(100, 97)).toBe(true);
    expect(meaningfulDrop(20, 21)).toBe(false);
  });

  it('first look: remembers, says nothing', () => {
    const r = observePrice({}, '13', US, 45, NOW - 6 * DAY);
    expect(r.line).toBeNull();
    expect(r.memory['13'].variants[variantKey(US)]).toMatchObject({ low: 45, high: 45 });
  });

  it('a meaningful drop: "↓ $5 since Tue", and the same line while the price stays there', () => {
    // Tue 1 Dec.
    let m = observePrice({}, '13', US, 45, NOW - 6 * DAY).memory;
    const r = observePrice(m, '13', US, 40, NOW);
    expect(r.line).toEqual({ kind: 'drop', amount: 5, since: NOW - 6 * DAY });
    expect(priceMemoryText(r.line!, 'USD', NOW, 'en-US')).toBe('↓ $5 since Tue');
    m = r.memory;
    expect(observePrice(m, '13', US, 40, NOW + 3600000).line).toEqual({ kind: 'drop', amount: 5, since: NOW - 6 * DAY });
    // Back up: nothing; down to the low again: the line again.
    m = observePrice(m, '13', US, 44, NOW + DAY).memory;
    expect(observePrice(m, '13', US, 44, NOW + DAY).line).toBeNull();
  });

  it('a small dip says nothing, but "Lowest we\'ve seen" when it was once meaningfully higher', () => {
    let m = observePrice({}, '13', US, 45, NOW - 9 * DAY).memory;
    m = observePrice(m, '13', US, 40, NOW - 8 * DAY).memory; // drop
    m = observePrice(m, '13', US, 50, NOW - 2 * DAY).memory; // higher now
    // No prevLow to report a drop from that is meaningful? There is (45 -> 40), so still the drop line at 40.
    expect(observePrice(m, '13', US, 40, NOW).line?.kind).toBe('drop');

    let n = observePrice({}, '7', US, 30, NOW - 9 * DAY).memory;
    n = observePrice(n, '7', US, 40, NOW - 5 * DAY).memory;
    expect(observePrice(n, '7', US, 30, NOW).line).toEqual({ kind: 'lowest' });
    expect(observePrice(n, '7', US, 29.8, NOW).line).toEqual({ kind: 'lowest' }); // tiny dip, new low
    expect(observePrice(n, '7', US, 30.5, NOW).line).toBeNull(); // just above the low
    expect(observePrice(n, '7', US, 35, NOW).line).toBeNull();

    let q = observePrice({}, '8', US, 30, NOW - DAY).memory;
    q = observePrice(q, '8', US, 30.5, NOW).memory; // never meaningfully higher
    expect(observePrice(q, '8', US, 30, NOW).line).toBeNull();
  });

  it('compares like with like: mode, store filter and region each have their own memory', () => {
    let m = observePrice({}, '13', US, 50, NOW - DAY).memory;
    for (const v of [
      { ...US, mode: 'withoutShipping' as const },
      { ...US, localOnly: false },
      { ...US, currency: 'GBP', destination: 'GB' },
    ]) {
      const r = observePrice(m, '13', v, 40, NOW);
      expect(r.line).toBeNull();
      m = r.memory;
    }
    expect(Object.keys(m['13'].variants)).toHaveLength(4);
    expect(observePrice(m, '13', US, 40, NOW).line?.kind).toBe('drop');
  });

  it('ignores prices that are not real', () => {
    const m: PriceMemory = {};
    expect(observePrice(m, '1', US, 0, NOW).memory).toBe(m);
    expect(observePrice(m, '1', US, NaN, NOW).memory).toBe(m);
  });

  it('caps games (least recently looked at drop first) and variants per game', () => {
    let m: PriceMemory = {};
    for (let i = 0; i < 5; i++) m = observePrice(m, String(i), US, 10, NOW + i).memory;
    expect(Object.keys(capGames(m, 3)).sort()).toEqual(['2', '3', '4']);
    m = observePrice(m, '0', US, 10, NOW + 10).memory; // looked at again: kept
    expect(Object.keys(capGames(m, 3)).sort()).toEqual(['0', '3', '4']);
    expect(MAX_PRICE_GAMES).toBe(300);

    let v: PriceMemory = {};
    for (let i = 0; i < MAX_VARIANTS + 2; i++) v = observePrice(v, '1', { ...US, destination: `X${i}` }, 10, NOW + i).memory;
    expect(Object.keys(v['1'].variants)).toHaveLength(MAX_VARIANTS);
  });

  it('labels the date and amount shortly', () => {
    expect(sinceLabel(NOW - 3600000, NOW)).toBe('today');
    expect(sinceLabel(NOW - DAY, NOW)).toBe('Sun');
    expect(sinceLabel(NOW - 20 * DAY, NOW)).toBe('Nov 17');
    expect(sinceLabel(NOW - 400 * DAY, NOW)).toBe('Nov 2025');
    expect(shortPrice(5, 'USD', 'en-US')).toBe('$5');
    expect(shortPrice(12.4, 'USD', 'en-US')).toBe('$12');
    expect(shortPrice(1.5, 'USD', 'en-US')).toBe('$1.50');
    expect(priceMemoryText({ kind: 'drop', amount: 3, since: NOW - 3600000 }, 'USD', NOW, 'en-US')).toBe('↓ $3 today');
    expect(priceMemoryText({ kind: 'lowest' }, 'USD', NOW)).toBe("Lowest we've seen");
  });

  it('reads saved data safely', () => {
    const good = { v: 1, games: { '13': { used: NOW, variants: { k: { low: 40, lowAt: NOW, high: 45, seen: NOW } } } } };
    expect(parsePriceMemory(JSON.stringify(good))['13'].variants.k.low).toBe(40);
    expect(parsePriceMemory('nope')).toEqual({});
    expect(parsePriceMemory(null)).toEqual({});
    expect(parsePriceMemory(JSON.stringify({ games: { a: { variants: { k: { low: -1, lowAt: 1 } } }, b: 5 } }))).toEqual({});
    // A missing high is the low; a high below the low is raised.
    expect(parsePriceMemory(JSON.stringify({ games: { a: { used: 1, variants: { k: { low: 40, lowAt: 1, high: 3 } } } } }))['a'].variants.k.high).toBe(40);
  });

  it('remembers across loads in AsyncStorage', async () => {
    await AsyncStorage.clear();
    resetPriceMemoryCache();
    expect(await rememberPrice('13', US, 45, NOW - 6 * DAY, NOW - 6 * DAY)).toBeNull();
    resetPriceMemoryCache();
    expect(await rememberPrice('13', US, 40, NOW, NOW)).toEqual({ kind: 'drop', amount: 5, since: NOW - 6 * DAY });
    const saved = JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!);
    expect(saved.v).toBe(1);
    expect(saved.games['13'].variants[variantKey(US)].low).toBe(40);
  });
});

describe('price memory vs a reset (Delete all my data)', () => {
  const V: PriceVariant = { currency: 'USD', destination: 'US', mode: 'withShipping', localOnly: true };
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetPriceMemoryCache();
  });

  it('a first load still reading when the cache is reset neither saves nor becomes the cache', async () => {
    await AsyncStorage.setItem(PRICE_MEMORY_KEY, JSON.stringify({ v: 1, games: { '9': { used: 1, variants: { [variantKey(V)]: { low: 10, lowAt: 1, high: 10, seen: 1 } } } } }));
    const p = rememberPrice('1', V, 30, 1000);
    resetPriceMemoryCache();
    await AsyncStorage.removeItem(PRICE_MEMORY_KEY);
    await p;
    expect(await AsyncStorage.getItem(PRICE_MEMORY_KEY)).toBeNull();
    await rememberPrice('2', V, 30, 1000);
    expect(Object.keys(JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!).games)).toEqual(['2']);
  });
});

describe('editions', () => {
  const V: PriceVariant = { currency: 'USD', destination: 'US', mode: 'withShipping', localOnly: true };
  it('each BoardGamePrices item is remembered on its own: switching editions is not a drop', () => {
    const m = observePrice({}, '13', { ...V, item: 949 }, 50, 1000).memory;
    expect(observePrice(m, '13', { ...V, item: 9608 }, 30, 2000).line).toBeNull();
    expect(observePrice(m, '13', { ...V, item: 949 }, 30, 2000).line).toMatchObject({ kind: 'drop', amount: 20 });
  });
  it('no item keeps the old key', () => {
    expect(variantKey(V)).toBe('USD|US|withShipping|local');
    expect(variantKey({ ...V, item: 949 })).toBe('USD|US|withShipping|local|949');
  });
});
