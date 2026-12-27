import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadWeights, WEIGHTS_TTL_MS } from '@/services/wishlistWeights';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/secrets', () => ({ BGG_API_TOKEN: 'test-token' }), { virtual: true });

const KEY = '@rfg/cache/wishlistWeights/alice';
const T0 = 1_700_000_000_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
const answer = (weight = '2.5') => jest.fn(async (batch: string[]) => batch.map((id) => thingItem(id, { averageweight: weight })));
const never = () => false;

/** Runs loadWeights and keeps every map it publishes. */
async function run(
  list: string[],
  fetchThings: (batch: string[]) => Promise<ReturnType<typeof thingItem>[]>,
  { now = T0, cancelled = never, user = 'alice' }: { now?: number; cancelled?: () => boolean; user?: string } = {}
) {
  const published: Map<string, number>[] = [];
  const complete = await loadWeights(user, list, (w) => published.push(w), cancelled, { fetchThings, now: () => now });
  return { complete, published, last: published[published.length - 1] };
}

const savedIds = async () => Object.keys(JSON.parse((await AsyncStorage.getItem(KEY))!).value);

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('loadWeights', () => {
  it('asks for 20 games at a time and publishes as each batch comes in', async () => {
    const fetchThings = answer();
    const { complete, published, last } = await run(ids(45), fetchThings);
    expect(complete).toBe(true);
    expect(fetchThings.mock.calls.map((c) => c[0].length)).toEqual([20, 20, 5]);
    expect(fetchThings.mock.calls.flatMap((c) => c[0])).toEqual(ids(45));
    expect(published.map((m) => m.size)).toEqual([0, 20, 40, 45]);
    expect(last.get('45')).toBe(2.5);
  });

  it('reuses saved weights without fetching; username case does not matter', async () => {
    await run(ids(3), answer('3.2'));
    const fetchThings = answer();
    const { complete, last } = await run(ids(3), fetchThings, { user: ' Alice ', now: T0 + WEIGHTS_TTL_MS - 1 });
    expect(complete).toBe(true);
    expect(fetchThings).not.toHaveBeenCalled();
    expect([...last]).toEqual([['1', 3.2], ['2', 3.2], ['3', 3.2]]);
  });

  it('fetches only games with no saved weight', async () => {
    await run(['1', '2'], answer());
    const fetchThings = answer();
    await run(['1', '2', '3'], fetchThings);
    expect(fetchThings.mock.calls).toEqual([[['3']]]);
  });

  it('fetches again after a week, showing the old weights first', async () => {
    await run(['1'], answer('2'));
    const fetchThings = answer('4');
    const { published } = await run(['1'], fetchThings, { now: T0 + WEIGHTS_TTL_MS });
    expect(fetchThings).toHaveBeenCalledTimes(1);
    expect(published[0].get('1')).toBe(2);
    expect(published[published.length - 1].get('1')).toBe(4);
  });

  it('stops at an empty answer and resolves false, keeping what it got', async () => {
    const fetchThings = answer();
    fetchThings.mockImplementationOnce(async (batch) => batch.map((id) => thingItem(id))).mockImplementationOnce(async () => []);
    const { complete, last } = await run(ids(45), fetchThings);
    expect(complete).toBe(false);
    expect(fetchThings).toHaveBeenCalledTimes(2);
    expect(last.size).toBe(20);
    expect(await savedIds()).toEqual(ids(20));
  });

  it('keeps using old weights when BGG stops answering', async () => {
    await run(['1'], answer('2'));
    const { complete, last } = await run(['1'], async () => [], { now: T0 + WEIGHTS_TTL_MS });
    // Every game has a weight, so there is nothing to report.
    expect(complete).toBe(true);
    expect(last.get('1')).toBe(2);
  });

  it('gives 0 to games BGG leaves out or has no weight for, and does not ask again', async () => {
    const first = jest.fn(async () => [thingItem('1', { averageweight: '' })]);
    const { complete, last } = await run(['1', '2'], first);
    expect(complete).toBe(true);
    expect([...last]).toEqual([['1', 0], ['2', 0]]);
    const second = answer();
    await run(['1', '2'], second);
    expect(second).not.toHaveBeenCalled();
  });

  it('drops games no longer on the wishlist from the saved list', async () => {
    await run(['1', '2'], answer());
    await run(['2', '3'], answer());
    expect(await savedIds()).toEqual(['2', '3']);
  });

  it('once cancelled, saves and publishes nothing more', async () => {
    let cancelled = false;
    const fetchThings = jest.fn(async (batch: string[]) => {
      cancelled = true;
      return batch.map((id) => thingItem(id));
    });
    const { complete, published } = await run(ids(25), fetchThings, { cancelled: () => cancelled });
    expect(complete).toBe(false);
    expect(fetchThings).toHaveBeenCalledTimes(1);
    expect(published.map((m) => m.size)).toEqual([0]);
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });

  it('saves nothing when "Delete all my data" runs during a fetch', async () => {
    const fetchThings = jest.fn(async (batch: string[]) => {
      startNewDataEpoch();
      return batch.map((id) => thingItem(id));
    });
    const { complete, published } = await run(ids(25), fetchThings);
    expect(complete).toBe(false);
    expect(fetchThings).toHaveBeenCalledTimes(1);
    expect(published.map((m) => m.size)).toEqual([0]);
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ['not JSON', 'nonsense'],
    ['the wrong shape', JSON.stringify({ savedAt: T0, value: { '1': 'heavy' } })],
    ['a list', JSON.stringify({ savedAt: T0, value: [[1, 2]] })],
  ])('ignores a saved copy that is %s', async (_name, raw) => {
    await AsyncStorage.setItem(KEY, raw);
    const fetchThings = answer('3');
    const { complete, published, last } = await run(['1'], fetchThings);
    expect(complete).toBe(true);
    expect(published[0].size).toBe(0);
    expect(fetchThings).toHaveBeenCalledTimes(1);
    expect(last.get('1')).toBe(3);
  });
});
