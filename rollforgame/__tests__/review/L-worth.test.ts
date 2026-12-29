jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rawPrices } from '../helpers/pricesFixture';
import { fetchPricesBatch, deviceRegion } from '@/services/prices';
import { priceCollection, resetCollectionWorthCache, WORTH_CACHE_KEY, computeWorth } from '@/services/collectionWorth';
import { startNewDataEpoch } from '@/services/dataEpoch';

const region = deviceRegion('en-US');
const respond = (body: unknown) => (global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })) as any);

beforeEach(async () => { await AsyncStorage.clear(); resetCollectionWorthCache(); });

it('multi-id answer: each game gets only its own items', async () => {
  respond(rawPrices);
  const m = await fetchPricesBatch(['13', '174430', '999'], region);
  for (const [id, info] of m) for (const it of info.items) expect(it).toBeDefined();
  const n = (id: string) => m.get(id)!.items.length;
  expect(n('13')).toBeGreaterThan(0);
  expect(n('174430')).toBeGreaterThan(0);
  expect(n('999')).toBe(0);
  expect(n('13') + n('174430')).toBe((rawPrices as any).items.length);
});

it('multi-id answer without external_id: format error, nothing recorded as unsold', async () => {
  respond({ ...(rawPrices as any), items: (rawPrices as any).items.map(({ external_id, ...r }: any) => r) });
  await expect(fetchPricesBatch(['13', '174430'], region)).rejects.toMatchObject({ kind: 'format' });
  const e = await priceCollection(['13', '174430'], region, () => {}, () => false, { peek: async () => null, sleep: async () => {} });
  expect(e).toEqual({});
  expect(await AsyncStorage.getItem(WORTH_CACHE_KEY)).toBeNull();
});

it('Delete all my data during a run: nothing saved afterwards', async () => {
  const ids = Array.from({ length: 60 }, (_, i) => String(i + 1));
  let calls = 0;
  const fetchBatch = async (batch: string[]) => {
    calls++;
    if (calls === 2) { resetCollectionWorthCache(); startNewDataEpoch(); await AsyncStorage.removeItem(WORTH_CACHE_KEY); }
    return new Map(batch.map((id) => [id, { bggId: id, currency: 'USD', sitename: 'x', siteUrl: 'https://x', logo: '', items: [] } as any]));
  };
  await priceCollection(ids, region, () => {}, () => false, { peek: async () => null, fetchBatch, sleep: async () => {} });
  expect(calls).toBe(2);
  expect(await AsyncStorage.getItem(WORTH_CACHE_KEY)).toBeNull();
});

it('total ignores other currencies and junk', () => {
  const w = computeWorth(['1', '2', '3'], {
    '1': { at: 1, currency: 'USD', p: { 'withShipping|all': 10.1, 'withShipping|local': 10.1, 'withoutShipping|all': 9, 'withoutShipping|local': 9 } },
    '2': { at: 1, currency: 'EUR', p: { 'withShipping|all': 50, 'withShipping|local': 50, 'withoutShipping|all': 50, 'withoutShipping|local': 50 } },
    '3': { at: 1, currency: 'USD', p: { 'withShipping|all': 0.2, 'withShipping|local': 0.2, 'withoutShipping|all': null, 'withoutShipping|local': null } },
  }, region, 'withShipping', false);
  expect(w).toMatchObject({ total: 10.3, pricedCount: 2, ownedCount: 3 });
});
