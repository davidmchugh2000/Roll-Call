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

async function restart() {
  // Simulate an app restart: fresh in-memory state, same disk.
  useCollectionStore.setState(initialState, true);
  await useCollectionStore.getState().loadFromCache(USER);
}

describe('manual adds and removals persist (H4)', () => {
  beforeEach(async () => {
    await saveCollection(USER, [game('1'), game('2')]);
    await useCollectionStore.getState().loadFromCache(USER);
  });

  const ids = () => useCollectionStore.getState().games.map((g) => g.bggId);

  it('keeps a hand-added game after a restart', async () => {
    await useCollectionStore.getState().addGame(game('99', { title: 'Hand added' }));
    await restart();
    expect(ids()).toEqual(['1', '2', '99']);
  });

  it('keeps a removed game hidden after a restart', async () => {
    await useCollectionStore.getState().removeGame('2');
    await restart();
    expect(ids()).toEqual(['1']);
  });

  it('keeps both after a BGG sync', async () => {
    await useCollectionStore.getState().addGame(game('99'));
    await useCollectionStore.getState().removeGame('2');
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2'), thingItem('3')]);

    await useCollectionStore.getState().syncCollection(USER, true);
    expect(ids()).toEqual(['1', '3', '99']);
    await restart();
    expect(ids()).toEqual(['1', '3', '99']);
  });

  it('re-adding a removed game brings it back', async () => {
    await useCollectionStore.getState().removeGame('2');
    await useCollectionStore.getState().addGame(game('2'));
    await restart();
    expect(ids().sort()).toEqual(['1', '2']);
  });

  it('removing a hand-added game forgets it', async () => {
    await useCollectionStore.getState().addGame(game('99'));
    await useCollectionStore.getState().removeGame('99');
    await restart();
    expect(ids()).toEqual(['1', '2']);
  });

  it('keeps toggles after a restart', async () => {
    await useCollectionStore.getState().toggleGame('1');
    await restart();
    expect(useCollectionStore.getState().games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });
});
