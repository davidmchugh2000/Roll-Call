/** The store never writes over prices it hasn't read, and the last edit wins. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { OWN_PRICES_KEY, type OwnPrices } from '@/services/ownPrices';
import { deleteAllMyData } from '@/stores/deleteAllData';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const initial = useOwnPricesStore.getState();
const store = () => useOwnPricesStore.getState();
const saved = async () => JSON.parse((await AsyncStorage.getItem(OWN_PRICES_KEY)) ?? '{"games":{}}').games as OwnPrices;
const flush = () => new Promise((r) => setTimeout(r, 20));
const seed = (games: OwnPrices) => AsyncStorage.setItem(OWN_PRICES_KEY, JSON.stringify({ v: 1, games }));
const old = { amount: 1, currency: 'USD', at: 1 };

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
  useOwnPricesStore.setState(initial, true);
  store().reset();
  useOwnPricesStore.setState(initial, true);
});

it('sets, saves and clears', async () => {
  await store().loadPrices();
  store().setPrice('13', 45.499, 'USD');
  store().setPrice('custom-1', 0, 'USD');
  await flush();
  expect(await saved()).toMatchObject({ '13': { amount: 45.5 }, 'custom-1': { amount: 0 } });
  store().clearPrice('13');
  await flush();
  expect(Object.keys(await saved())).toEqual(['custom-1']);
});

it('ignores unusable amounts and ids', async () => {
  await store().loadPrices();
  store().setPrice('13', -1, 'USD');
  store().setPrice('13', NaN, 'USD');
  store().setPrice('__proto__', 5, 'USD');
  expect(store().prices).toEqual({});
});

it('merges edits made before the load on top of what was saved', async () => {
  await seed({ '1': old, '2': old, '3': old });
  store().setPrice('1', 9, 'USD');
  store().clearPrice('2');
  await store().loadPrices();
  await flush();
  expect(store().prices).toMatchObject({ '1': { amount: 9 }, '3': old });
  expect(store().prices['2']).toBeUndefined();
  expect(Object.keys(await saved()).sort()).toEqual(['1', '3']);
});

it('after a failed read, writes nothing until a retry on the next edit works', async () => {
  await seed({ '1': old });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
  const write = AsyncStorage.setItem as jest.Mock;
  write.mockClear();
  await store().loadPrices();
  expect(store().loadFailed).toBe(true);
  expect(write).not.toHaveBeenCalled();
  store().setPrice('2', 3, 'USD');
  await flush();
  expect(store().loaded).toBe(true);
  expect(Object.keys(await saved()).sort()).toEqual(['1', '2']);
});

it('keeps rapid edits in order, the last one winning', async () => {
  await store().loadPrices();
  const write = AsyncStorage.setItem as jest.Mock;
  const real = write.getMockImplementation()!;
  write.mockImplementationOnce(async (k: string, v: string) => {
    await new Promise((r) => setTimeout(r, 10)); // the first write is the slow one
    return real(k, v);
  });
  store().setPrice('1', 1, 'USD');
  await Promise.resolve();
  store().setPrice('1', 2, 'USD');
  await flush();
  expect((await saved())['1'].amount).toBe(2);
});

it('a failed write stays in memory without an unhandled error', async () => {
  await store().loadPrices();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
  store().setPrice('1', 1, 'USD');
  await flush();
  expect(store().prices['1'].amount).toBe(1);
  store().setPrice('2', 2, 'USD');
  await flush();
  expect(Object.keys(await saved())).toEqual(['1', '2']);
});

it('"Delete all my data" empties it, and a read under way can’t bring prices back', async () => {
  await seed({ '1': old });
  store().setPrice('2', 2, 'USD'); // starts a read
  await deleteAllMyData();
  await flush();
  expect(store().prices).toEqual({});
  expect(await AsyncStorage.getItem(OWN_PRICES_KEY)).toBeNull();
});

it('reads again by itself when an edit joined a read that then failed', async () => {
  await seed({ '1': old });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  let fail: (e: Error) => void = () => undefined;
  jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  const first = store().loadPrices();
  store().setPrice('2', 9, 'USD');
  fail(new Error('disk'));
  await first;
  await flush();
  expect(store().loaded).toBe(true);
  expect(Object.keys(await saved()).sort()).toEqual(['1', '2']);
});
