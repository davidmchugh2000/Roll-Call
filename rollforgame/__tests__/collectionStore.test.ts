import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useCollectionStore } from '@/stores/collectionStore';
import { saveCollection, loadCollection, isCollectionStale } from '@/services/cache';
import { colItem, thingItem, game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/secrets', () => ({ BGG_API_TOKEN: 'test-token' }), { virtual: true });
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: jest.fn(),
  fetchExpansions: jest.fn(),
  fetchThingDetails: jest.fn(),
}));

const mocked = api as jest.Mocked<typeof api>;
const USER = 'alice';

const initialState = useCollectionStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useCollectionStore.setState(initialState, true);
  mocked.fetchExpansions.mockResolvedValue([]);
});

describe('syncCollection: failed BGG responses (H2)', () => {
  it('keeps the saved collection when BGG returns an empty list', async () => {
    await saveCollection(USER, [game('1'), game('2')]);
    await useCollectionStore.getState().loadFromCache(USER);
    mocked.fetchCollection.mockResolvedValue([]);

    await useCollectionStore.getState().syncCollection(USER, true);

    const s = useCollectionStore.getState();
    expect(s.fetchStatus).toBe('error');
    expect(s.games.map((g) => g.bggId)).toEqual(['1', '2']);
    expect((await loadCollection(USER))?.map((g) => g.bggId)).toEqual(['1', '2']);
  });

  it('keeps the saved collection when the request throws', async () => {
    await saveCollection(USER, [game('1')]);
    await useCollectionStore.getState().loadFromCache(USER);
    mocked.fetchCollection.mockRejectedValue(new Error('BGG rate limit hit (429)'));

    await useCollectionStore.getState().syncCollection(USER, true);

    expect(useCollectionStore.getState().errorMessage).toMatch(/429/);
    expect((await loadCollection(USER))?.length).toBe(1);
  });

  it('accepts an empty collection for a brand new user', async () => {
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchThingDetails.mockResolvedValue([]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('success');
  });

  it('leaves the cache marked stale when some /thing details are missing', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect((await loadCollection(USER))?.length).toBe(2);
    expect(await isCollectionStale(USER)).toBe(true);
  });

  it('marks the cache fresh when all details arrived', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(await isCollectionStale(USER)).toBe(false);
  });
});
