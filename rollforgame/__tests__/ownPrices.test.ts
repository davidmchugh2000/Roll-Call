import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  OWN_PRICES_KEY,
  ownPriceIn,
  ownPriceText,
  parsePriceInput,
  priceInputText,
  readOwnPrices,
  saveOwnPrices,
} from '@/services/ownPrices';
import { computeWorth, variantKey, type WorthEntries } from '@/services/collectionWorth';
import { deviceRegion } from '@/services/prices';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

describe('parsePriceInput', () => {
  it.each([
    ['45', 45],
    [' 45.5 ', 45.5],
    ['45,50', 45.5],
    ['45.', 45],
    ['.5', 0.5],
    ['$45', 45],
    ['€ 45,50', 45.5],
    ['45 kr', 45],
    ['0', 0],
    ['1,200', 1200],
    ['1.200', 1200],
    ['1,234.00', 1234],
    ['1.000.000', 1000000],
    ['1,234.50', 1234.5],
    ['1.234,50', 1234.5],
    ['1 234,50', 1234.5],
    ['1,234.505', 1234.51],
    ['1000000', 1000000],
  ])('%s -> %s', (text, amount) => {
    expect(parsePriceInput(text)).toBe(amount);
  });

  it.each(['', ' ', '.', '$', 'abc', '45a', '-5', '$-5', '1,2,3', '12,34.5', '1.234.56', '0,500', '1234,500', '12.3456', '4 5', '1000001', '1e3'])(
    '%j is not an amount',
    (text) => {
      expect(parsePriceInput(text)).toBeNull();
    }
  );

  it('reads Arabic and Persian digits', () => {
    expect(parsePriceInput('٤٥٫٥')).toBe(45.5);
    expect(parsePriceInput('۱٬۲۰۰')).toBe(1200);
  });

  it('reads back what the field is prefilled with', () => {
    for (const amount of [0, 0.05, 45, 45.5, 1234.56, 1000000]) {
      for (const locale of ['en-US', 'de-DE']) expect(parsePriceInput(priceInputText(amount, locale))).toBe(amount);
    }
    expect(priceInputText(45.5, 'de-DE')).toBe('45,50');
  });
});

it('ownPriceIn only answers in the currency the price was typed in', () => {
  const p = { amount: 0, currency: 'EUR', at: 1 };
  expect(ownPriceIn(p, 'EUR')).toBe(0);
  expect(ownPriceIn(p, 'USD')).toBeNull();
  expect(ownPriceIn(undefined, 'USD')).toBeNull();
});

it('shows cents only when there are any', () => {
  expect(ownPriceText(45, 'USD', 'en-US')).toBe('$45');
  expect(ownPriceText(45.5, 'USD', 'en-US')).toBe('$45.50');
  expect(ownPriceText(0, 'USD', 'en-US')).toBe('$0');
});

describe('saved prices', () => {
  const good = { amount: 40, currency: 'USD', at: 5 };

  it('round-trips, custom ids included', async () => {
    await saveOwnPrices({ '13': good, 'custom-1': { ...good, amount: 0 } });
    expect(await readOwnPrices()).toEqual({ '13': good, 'custom-1': { ...good, amount: 0 } });
  });

  it('drops bad entries and unsafe ids', async () => {
    await AsyncStorage.setItem(
      OWN_PRICES_KEY,
      `{"v":1,"games":{"13":${JSON.stringify(good)},"__proto__":${JSON.stringify(good)},"constructor":${JSON.stringify(good)},
      "1":{"amount":-1,"currency":"USD"},"2":{"amount":"4","currency":"USD"},"3":{"amount":4,"currency":"dollars"},"4":null,"5":{"amount":2000000,"currency":"USD"}}}`
    );
    const read = await readOwnPrices();
    expect(Object.keys(read)).toEqual(['13']);
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
  });

  it('keeps a copy of unreadable text and reads it as nothing', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await AsyncStorage.setItem(OWN_PRICES_KEY, '{nope');
    expect(await readOwnPrices()).toEqual({});
    expect(await AsyncStorage.getItem(`${OWN_PRICES_KEY}.corrupt`)).toBe('{nope');
  });

  it('throws when storage can’t be read', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await expect(readOwnPrices()).rejects.toThrow('disk');
  });
});

describe('computeWorth with the user’s prices', () => {
  const region = deviceRegion('en-US');
  const entry = (price: number | null) => ({ at: 1, currency: 'USD', p: { [variantKey('withShipping', true)]: price } });
  const entries: WorthEntries = { '1': entry(100), '2': entry(null), '3': entry(20) };
  const own = (amount: number, currency = 'USD') => ({ amount, currency, at: 1 });

  it('replaces the store price, fills gaps (checked or not), counts 0, and ignores another currency', () => {
    const worth = computeWorth(['1', '2', '3', '4'], entries, region, 'withShipping', true, {
      '1': own(0),
      '3': own(99, 'EUR'),
      '4': own(5.5),
      'custom-1': own(10),
    }, ['custom-1', 'custom-2']);
    expect(worth).toMatchObject({ total: 35.5, pricedCount: 4, ownPricedCount: 3, ownedCount: 5, unpricedIds: ['2'] });
  });

  it('is unchanged with none', () => {
    expect(computeWorth(['1', '2'], entries, region, 'withShipping', true)).toMatchObject({
      total: 100,
      pricedCount: 1,
      ownPricedCount: 0,
      ownedCount: 2,
      unpricedIds: ['2'],
    });
  });
});
