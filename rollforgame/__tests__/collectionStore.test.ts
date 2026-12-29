import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useCollectionStore } from '@/stores/collectionStore';
import { saveCollection, loadCollection, isCollectionStale, saveManualAdds, loadManualAdds, saveRemovedIds, loadRemovedIds } from '@/services/cache';
import { colItem, thingItem, game } from './helpers/fixtures';
import { checkSyncAnswer, resetSyncAnswerChecks } from '@/services/collectionMerge';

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
  resetSyncAnswerChecks();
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

describe('syncCollection: partial BGG answers (review H1)', () => {
  beforeEach(async () => {
    await saveCollection(USER, [game('1'), game('2'), game('10', { isExpansion: true })]);
    await useCollectionStore.getState().loadFromCache(USER);
    await useCollectionStore.getState().toggleGame('1'); // 1 off
  });

  it('an empty base list with expansions present keeps the saved collection', async () => {
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchExpansions.mockResolvedValue([colItem('10', { subtype: 'boardgameexpansion' })]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('error');
    expect(mocked.fetchThingDetails).not.toHaveBeenCalled();
    expect((await loadCollection(USER))?.map((g) => g.bggId)).toEqual(['1', '2', '10']);
    expect(await isCollectionStale(USER)).toBe(false);
  });

  it('an empty expansion list while expansions are saved keeps the saved collection', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchExpansions.mockResolvedValue([]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('error');
    expect((await loadCollection(USER))?.map((g) => g.bggId)).toEqual(['1', '2', '10']);
  });

  it('two empty expansion answers in a row (base games fine) are taken as real: all expansions removed', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchExpansions.mockResolvedValue([]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2')]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().errorMessage).toContain('sync again to confirm');
    expect((await loadCollection(USER))?.map((g) => g.bggId)).toEqual(['1', '2', '10']);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('success');
    expect((await loadCollection(USER))?.map((g) => g.bggId)).toEqual(['1', '2']);
    expect(useCollectionStore.getState().games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });

  it('empty expansions, then a good answer, then empty again: still refused', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2'), thingItem('10')]);
    mocked.fetchExpansions.mockResolvedValueOnce([]);
    await useCollectionStore.getState().syncCollection(USER, true);
    mocked.fetchExpansions.mockResolvedValueOnce([colItem('10', { subtype: 'boardgameexpansion' })]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('success');
    mocked.fetchExpansions.mockResolvedValueOnce([]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().fetchStatus).toBe('error');
    expect((await loadCollection(USER))?.map((g) => g.bggId).sort()).toEqual(['1', '10', '2']);
  });

  it('the rule: base broken never counts, and collections are counted apart', () => {
    const saved = [game('1'), game('10', { isExpansion: true })];
    expect(checkSyncAnswer('own:a', saved, 0, 0)).toBe('BGG returned an empty collection.');
    expect(checkSyncAnswer('own:a', saved, 0, 0)).toBe('BGG returned an empty collection.');
    expect(checkSyncAnswer('own:a', saved, 1, 0)).toContain('BGG returned no expansions.');
    expect(checkSyncAnswer('friend:a', saved, 1, 0)).toContain('BGG returned no expansions.');
    expect(checkSyncAnswer('own:a', saved, 0, 0)).toBe('BGG returned an empty collection.'); // resets the count
    expect(checkSyncAnswer('own:a', saved, 1, 0)).toContain('BGG returned no expansions.');
    expect(checkSyncAnswer('own:a', saved, 1, 0)).toBeNull();
    expect(checkSyncAnswer('friend:a', saved, 1, 0)).toBeNull();
  });

  it('a toggle while a game is missing from the screen keeps its saved on/off state', async () => {
    useCollectionStore.setState({ games: useCollectionStore.getState().games.filter((g) => g.bggId !== '1') });
    await useCollectionStore.getState().toggleGame('2');
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/enabledStates'))!)).toEqual({ '1': false, '2': false, '10': true });
  });
});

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

  it('keeps a hidden game hidden after a restart', async () => {
    await useCollectionStore.getState().blacklistGame('2');
    await restart();
    expect(ids()).toEqual(['1']);
  });

  it('keeps both after a BGG sync', async () => {
    await useCollectionStore.getState().addGame(game('99'));
    await useCollectionStore.getState().blacklistGame('2');
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2'), thingItem('3')]);

    await useCollectionStore.getState().syncCollection(USER, true);
    expect(ids()).toEqual(['1', '3', '99']);
    await restart();
    expect(ids()).toEqual(['1', '3', '99']);
  });

  it('re-adding a game removed by an earlier version brings it back', async () => {
    await saveRemovedIds(['2'], USER);
    await restart();
    expect(ids()).toEqual(['1']);
    await useCollectionStore.getState().addGame(game('2'));
    await restart();
    expect(ids().sort()).toEqual(['1', '2']);
  });

  it('a hidden hand-added game stays hidden, and Restore brings it back', async () => {
    await useCollectionStore.getState().addGame(game('99'));
    await useCollectionStore.getState().blacklistGame('99');
    await restart();
    expect(ids()).toEqual(['1', '2']);
    await useCollectionStore.getState().unblacklistGame('99');
    await restart();
    expect(ids()).toEqual(['1', '2', '99']);
  });

  it('keeps toggles after a restart', async () => {
    await useCollectionStore.getState().toggleGame('1');
    await restart();
    expect(useCollectionStore.getState().games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });
});

// Earlier versions' "Remove (this session)" saved only the game's id.
describe('games removed by an earlier version', () => {
  const S = () => useCollectionStore.getState();
  const ids = () => S().games.map((g) => g.bggId);

  beforeEach(async () => {
    await saveCollection(USER, [game('1'), game('2', { title: 'Two', enabled: false }), game('3', { title: 'Three' })]);
    await saveRemovedIds(['2', '3', '13'], USER);
    await S().loadFromCache(USER);
  });

  const syncAll = async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2'), colItem('3')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2'), thingItem('3')]);
    await S().syncCollection(USER, true);
  };

  it('stay hidden, and can be named from the saved collection', async () => {
    expect(ids()).toEqual(['1']);
    expect(S().removedIds).toEqual(['2', '3', '13']);
    expect(S().removedGames['2'].title).toBe('Two');
    await syncAll();
    expect(ids()).toEqual(['1']);
    expect(Object.keys(S().removedGames)).toEqual(['2', '3']);
  });

  it('Restore brings one back at once, and it survives a restart and a sync', async () => {
    await S().restoreRemovedGames(['2']);
    expect(ids()).toEqual(['1', '2']);
    expect(S().games[1].enabled).toBe(true);
    await restart();
    expect(ids()).toEqual(['1', '2']);
    expect(S().removedIds).toEqual(['3', '13']);
    // It is BGG's game, not a hand-added one: it goes if it goes from BGG.
    expect(S().manualAdds).toEqual({});
    await syncAll();
    expect(ids()).toEqual(['1', '2']);
  });

  it('a hand-added one, which kept no copy, comes back under its name as a hand-added game', async () => {
    await S().restoreRemovedGames(['2', '3', '13']);
    expect(S().games.map((g) => g.title)).toEqual(['Game 1', 'Two', 'Three', 'Catan']);
    await restart();
    expect(ids()).toEqual(['1', '2', '3', '13']);
    await syncAll();
    expect(ids()).toEqual(['1', '2', '3', '13']);
    expect(await loadRemovedIds(USER)).toEqual([]);
  });

  it('stay restored when the saved list could not be read at startup', async () => {
    const real = (AsyncStorage.getItem as jest.Mock).getMockImplementation()!;
    (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) =>
      key.endsWith('/alice/manualAdds') ? Promise.reject(new Error('disk I/O error')) : real(key)
    );
    await restart();
    (AsyncStorage.getItem as jest.Mock).mockImplementation(real);
    expect(S().overlaysFor).toBeNull();
    await S().restoreRemovedGames(['2']);
    await restart();
    expect(ids()).toEqual(['1', '2']);
    expect(S().removedIds).toEqual(['3', '13']);
  });
});

describe('sync races (M1, M2)', () => {
  function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  }

  it('runs one download when two syncs start at once', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
    const { syncCollection } = useCollectionStore.getState();
    await Promise.all([syncCollection(USER, true), syncCollection(USER), syncCollection(USER, true)]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
  });

  it('keeps toggles, removals and adds made while a sync is running', async () => {
    await saveCollection(USER, [game('1'), game('2'), game('3')]);
    await useCollectionStore.getState().loadFromCache(USER);
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValue(bgg.promise);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2'), thingItem('3')]);

    const sync = useCollectionStore.getState().syncCollection(USER, true);
    await useCollectionStore.getState().toggleGame('1');
    await useCollectionStore.getState().blacklistGame('2');
    await useCollectionStore.getState().addGame(game('50'));
    bgg.resolve([colItem('1'), colItem('2'), colItem('3')]);
    await sync;

    const games = useCollectionStore.getState().games;
    expect(games.map((g) => g.bggId)).toEqual(['1', '3', '50']);
    expect(games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });

  it('a slow cache load does not replace fresher synced games', async () => {
    await saveCollection(USER, [game('old')]);
    mocked.fetchCollection.mockResolvedValue([colItem('new')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('new')]);

    const load = useCollectionStore.getState().loadFromCache(USER);
    await useCollectionStore.getState().syncCollection(USER, true);
    await load;
    expect(useCollectionStore.getState().games.map((g) => g.bggId)).toEqual(['new']);
  });

  it("clears the previous user's games when switching user", async () => {
    await saveCollection(USER, [game('1')]);
    await useCollectionStore.getState().loadFromCache(USER);
    await useCollectionStore.getState().loadFromCache('bob');
    expect(useCollectionStore.getState().games).toEqual([]);
  });

  it("an old user's sync finishing late does not show their games", async () => {
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValue(bgg.promise);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
    await useCollectionStore.getState().loadFromCache(USER);
    const sync = useCollectionStore.getState().syncCollection(USER, true);
    await useCollectionStore.getState().loadFromCache('bob');
    bgg.resolve([colItem('1')]);
    await sync;
    expect(useCollectionStore.getState().games).toEqual([]);
    expect((await loadCollection(USER))?.length).toBe(1);
  });
});

describe('v1.1 custom games', () => {
  const ids = () => useCollectionStore.getState().games.map((g) => g.bggId);
  const custom = (id: string) => game(id, { source: 'custom', title: `Custom ${id}` });

  beforeEach(async () => {
    await saveCollection(USER, [game('1'), game('2')]);
    await useCollectionStore.getState().loadFromCache(USER);
  });

  it('survives a BGG sync and a restart', async () => {
    await useCollectionStore.getState().addCustomGame(custom('custom-1'));
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2')]);

    await useCollectionStore.getState().syncCollection(USER, true);
    expect(ids()).toEqual(['1', '2', 'custom-1']);
    await restart();
    expect(ids()).toEqual(['1', '2', 'custom-1']);
    expect(useCollectionStore.getState().games[2].source).toBe('custom');
  });

  it('loads custom games saved by a v1.1 build under @rfg/customGames', async () => {
    await AsyncStorage.setItem('@rfg/customGames', JSON.stringify([custom('custom-7')]));
    await restart();
    expect(ids()).toEqual(['1', '2', 'custom-7']);
    expect(await AsyncStorage.getItem('@rfg/customGames')).toBeNull();
    await restart();
    expect(ids()).toEqual(['1', '2', 'custom-7']);
  });

  it('keeps a custom game added while a sync is running', async () => {
    let resolve!: (v: ReturnType<typeof colItem>[]) => void;
    mocked.fetchCollection.mockReturnValue(new Promise((r) => (resolve = r)));
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1'), thingItem('2')]);

    const sync = useCollectionStore.getState().syncCollection(USER, true);
    await useCollectionStore.getState().addCustomGame(custom('custom-2'));
    resolve([colItem('1'), colItem('2')]);
    await sync;
    expect(ids()).toEqual(['1', '2', 'custom-2']);
  });

  it('removeCustomGame deletes it for good', async () => {
    await useCollectionStore.getState().addCustomGame(custom('custom-3'));
    await useCollectionStore.getState().removeCustomGame('custom-3');
    await restart();
    expect(ids()).toEqual(['1', '2']);
    expect(useCollectionStore.getState().manualAdds['custom-3']).toBeUndefined();
  });

  it('a blacklisted custom game stays hidden after restart and comes back when restored', async () => {
    await useCollectionStore.getState().addCustomGame(custom('custom-4'));
    await useCollectionStore.getState().blacklistGame('custom-4');
    await restart();
    expect(ids()).toEqual(['1', '2']);
    await useCollectionStore.getState().unblacklistGame('custom-4');
    await restart();
    expect(ids()).toEqual(['1', '2', 'custom-4']);
  });
});

describe('upgrade from 1.1: an excluded custom game (review H3)', () => {
  const ids = () => useCollectionStore.getState().games.map((g) => g.bggId);
  const custom = game('custom-5', { source: 'custom', title: 'Our own game' });

  beforeEach(async () => {
    await saveCollection(USER, [game('1')]);
    // 1.1 kept an excluded custom game only in the excluded list.
    await AsyncStorage.setItem('@rfg/blacklist', JSON.stringify(['custom-5']));
    await AsyncStorage.setItem('@rfg/blacklistInfo', JSON.stringify({ 'custom-5': custom }));
    await AsyncStorage.setItem('@rfg/customGames', JSON.stringify([]));
    await restart();
    expect(ids()).toEqual(['1']);
    await useCollectionStore.getState().unblacklistGame('custom-5');
    expect(ids()).toEqual(['1', 'custom-5']);
  });

  it('survives a restart after Restore', async () => {
    await restart();
    expect(ids()).toEqual(['1', 'custom-5']);
    expect(useCollectionStore.getState().games[1].title).toBe('Our own game');
  });

  it('survives a BGG sync after Restore', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(ids()).toEqual(['1', 'custom-5']);
    await restart();
    expect(ids()).toEqual(['1', 'custom-5']);
  });
});

describe('sync progress for first run (I4)', () => {
  it('goes collection, queued (202), details with counts, then clears', async () => {
    const seen: unknown[] = [];
    const unsub = useCollectionStore.subscribe((s, prev) => {
      if (s.syncProgress !== prev.syncProgress) seen.push(s.syncProgress);
    });
    mocked.fetchCollection.mockImplementation(async (_u, opts) => {
      opts?.onQueued?.();
      return [colItem('1'), colItem('2')];
    });
    mocked.fetchThingDetails.mockImplementation(async (ids, onProgress) => {
      onProgress?.(ids.length, ids.length);
      return ids.map((id) => thingItem(id));
    });

    await useCollectionStore.getState().syncCollection(USER, true);
    unsub();

    expect(seen).toEqual([
      { step: 'collection' },
      { step: 'queued' },
      { step: 'details', done: 0, total: 2 },
      { step: 'details', done: 2, total: 2 },
      null,
    ]);
    expect(useCollectionStore.getState().fetchStatus).toBe('success');
  });

  it('clears progress when the sync fails', async () => {
    mocked.fetchCollection.mockRejectedValue(new Error('BGG error: Invalid username specified'));
    await useCollectionStore.getState().syncCollection(USER, true);
    expect(useCollectionStore.getState().syncProgress).toBeNull();
    expect(useCollectionStore.getState().fetchStatus).toBe('error');
  });
});

describe('hand-added games before the saved lists are read (review M4)', () => {
  it('with no username, loadFromCache("") shows saved custom games and adds keep them', async () => {
    await saveManualAdds({ c1: game('c1', { source: 'custom' }) });
    await useCollectionStore.getState().loadFromCache('');
    expect(useCollectionStore.getState().games.map((g) => g.bggId)).toEqual(['c1']);
    await useCollectionStore.getState().addCustomGame(game('c2', { source: 'custom' }));
    expect(Object.keys(await loadManualAdds()).sort()).toEqual(['c1', 'c2']);
  });

  it('an add during a cold start (before loadFromCache finished) keeps the saved ones', async () => {
    await saveCollection(USER, [game('1')]);
    await saveManualAdds({ '99': game('99') }, USER);
    useCollectionStore.setState({ activeUser: USER });
    await useCollectionStore.getState().addGame(game('100'));
    expect(Object.keys(await loadManualAdds(USER)).sort()).toEqual(['100', '99']);
    // The saved one shows up as well.
    expect(useCollectionStore.getState().games.map((g) => g.bggId).sort()).toEqual(['100', '99']);
    await useCollectionStore.getState().loadFromCache(USER);
    expect(useCollectionStore.getState().games.map((g) => g.bggId).sort()).toEqual(['1', '100', '99']);
  });

  it('does not write over saved lists that could not be read', async () => {
    await saveManualAdds({ '99': game('99') }, USER);
    useCollectionStore.setState({ activeUser: USER });
    const real = (AsyncStorage.getItem as jest.Mock).getMockImplementation()!;
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) => {
      if (key.includes('/manualAdds')) throw new Error('read failed');
      return real(key);
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await useCollectionStore.getState().addGame(game('100'));
    } finally {
      (AsyncStorage.getItem as jest.Mock).mockImplementation(real);
      warn.mockRestore();
    }
    expect(Object.keys(await loadManualAdds(USER))).toEqual(['99']);
    expect(useCollectionStore.getState().games.map((g) => g.bggId)).toEqual(['100']);
  });

  it('games added with no username survive a mistyped username that is then corrected', async () => {
    const s = () => useCollectionStore.getState();
    mocked.fetchCollection.mockRejectedValue(new Error('BGG error: Invalid username specified'));
    await s().loadFromCache('');
    await s().addGame(game('77', { title: 'Mine' }));
    await s().toggleGame('77');
    await s().setGamePref('77', { manualWeight: 2 } as never);
    await s().loadFromCache('colector');
    await s().syncCollection('colector', true);
    expect(s().games.map((g) => g.bggId)).toEqual(['77']);
    await s().addGame(game('78'));

    await s().loadFromCache('collector');
    expect(s().games.map((g) => g.bggId)).toEqual(['77', '78']);
    expect(s().games[0].enabled).toBe(false);
    expect(s().gamePrefs['77']).toEqual({ manualWeight: 2 });
    expect(Object.keys(await loadManualAdds('collector'))).toEqual(['77', '78']);
    expect(await loadManualAdds('colector')).toEqual({});
  });

  it('clearing a username BGG never knew keeps its games under no username', async () => {
    const s = () => useCollectionStore.getState();
    mocked.fetchCollection.mockRejectedValue(new Error('BGG error: Invalid username specified'));
    await s().loadFromCache('colector');
    await s().syncCollection('colector', true);
    await s().addGame(game('77'));
    await s().loadFromCache('');
    expect(s().games.map((g) => g.bggId)).toEqual(['77']);
    expect(Object.keys(await loadManualAdds())).toEqual(['77']);
  });

  it('a username whose first sync only failed keeps its hand-added games when another is entered', async () => {
    const s = () => useCollectionStore.getState();
    mocked.fetchCollection.mockRejectedValue(new Error('Network request failed'));
    await s().loadFromCache('carol');
    await s().syncCollection('carol', true);
    await s().addGame(game('77'));
    await s().loadFromCache('bob');
    expect(s().games).toEqual([]);
    expect(Object.keys(await loadManualAdds('carol'))).toEqual(['77']);
  });

  it('a username BGG knows keeps its hand-added games when another is entered', async () => {
    const s = () => useCollectionStore.getState();
    await saveCollection('alice', [game('1')]);
    await s().loadFromCache('alice');
    await s().addGame(game('77'));
    await s().loadFromCache('bob');
    expect(s().games).toEqual([]);
    expect(Object.keys(await loadManualAdds('alice'))).toEqual(['77']);
  });
});

describe('an emptied BGG collection (review L1)', () => {
  it('is accepted on the second forced sync in a row, never by a background sync', async () => {
    await saveCollection(USER, [game('1')]);
    await useCollectionStore.getState().loadFromCache(USER);
    mocked.fetchCollection.mockResolvedValue([]);
    const s = () => useCollectionStore.getState();

    // Background checks (stale cache) never accept it.
    await AsyncStorage.removeItem(`@rfg/collection/${USER}/timestamp`);
    await s().syncCollection(USER);
    await s().syncCollection(USER);
    expect(s().fetchStatus).toBe('error');

    await s().syncCollection(USER, true);
    expect(s().fetchStatus).toBe('error');
    expect(s().errorMessage).toMatch(/sync again to confirm/);
    expect((await loadCollection(USER))!.map((g) => g.bggId)).toEqual(['1']);

    await s().syncCollection(USER, true);
    expect(s().fetchStatus).toBe('success');
    expect(s().games).toEqual([]);
    expect(await loadCollection(USER)).toEqual([]);
  });

  it('a healthy answer between two forced empty ones starts the count again', async () => {
    await saveCollection(USER, [game('1')]);
    await useCollectionStore.getState().loadFromCache(USER);
    const s = () => useCollectionStore.getState();
    mocked.fetchCollection.mockResolvedValue([]);
    await s().syncCollection(USER, true);
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]);
    await s().syncCollection(USER, true);
    mocked.fetchCollection.mockResolvedValue([]);
    await s().syncCollection(USER, true);
    expect(s().fetchStatus).toBe('error');
    expect((await loadCollection(USER))!.map((g) => g.bggId)).toEqual(['1']);
  });
});
