/**
 * Review A (data layer) — PR #4. Tests that FAIL demonstrate bugs; see
 * /home/user/review/findings-A.md.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import { useCollectionStore } from '@/stores/collectionStore';
import {
  saveCollection,
  loadCollection,
  loadEnabledStates,
  loadManualAdds,
  saveManualAdds,
  isCollectionStale,
} from '@/services/cache';
import { colItem, thingItem, game } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: jest.fn(),
  fetchExpansions: jest.fn(),
  fetchThingDetails: jest.fn(),
}));

const mocked = api as jest.Mocked<typeof api>;
const USER = 'alice';
const initialState = useCollectionStore.getState();
const store = () => useCollectionStore.getState();
const ids = () => store().games.map((g) => g.bggId);
const range = (n: number, prefix = '') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const realMultiSet = (AsyncStorage.multiSet as jest.Mock).getMockImplementation()!;

async function restart(user = USER) {
  useCollectionStore.setState(initialState, true);
  await store().loadFromCache(user);
}

beforeEach(async () => {
  (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useCollectionStore.setState(initialState, true);
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockImplementation(async (list: string[]) => list.map((i) => thingItem(i)));
});

describe('A1 partial / empty BGG responses', () => {
  it('base-games request returns an empty list while expansions succeed: saved base games must survive', async () => {
    await saveCollection(USER, [game('1'), game('2'), game('e1', { isExpansion: true })]);
    await store().loadFromCache(USER);
    // BGG answers the base request with an empty <items totalitems="0"/>
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchExpansions.mockResolvedValue([colItem('e1', { subtype: 'boardgameexpansion' })]);

    await store().syncCollection(USER, true);

    expect((await loadCollection(USER))?.map((g) => g.bggId).sort()).toEqual(['1', '2', 'e1']);
  });

  it('after such a partial sync, one toggle wipes the saved on/off state of the missing games', async () => {
    await saveCollection(USER, [game('1'), game('2'), game('e1', { isExpansion: true })]);
    await store().loadFromCache(USER);
    await store().toggleGame('1'); // user turns game 1 off
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchExpansions.mockResolvedValue([colItem('e1', { subtype: 'boardgameexpansion' })]);
    await store().syncCollection(USER, true);
    await store().toggleGame('e1');
    // Next good sync brings game 1 back: it must still be off.
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    await store().syncCollection(USER, true);
    expect(store().games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });

  // Review L1, not fixed yet.
  it.failing('a user who really removed every game on BGG can never get an empty collection', async () => {
    await saveCollection(USER, [game('1')]);
    await store().loadFromCache(USER);
    mocked.fetchCollection.mockResolvedValue([]);
    for (let i = 0; i < 3; i++) await store().syncCollection(USER, true);
    // Documents behaviour: still error, old games shown forever.
    expect(store().fetchStatus).toBe('success');
  });

  it('a rejected expansions request (429 after retries) keeps the saved data', async () => {
    await saveCollection(USER, [game('1')]);
    await store().loadFromCache(USER);
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchExpansions.mockRejectedValue(new api.BGGError('BGG rate limit hit (429)', 429, true));
    await store().syncCollection(USER, true);
    expect(store().fetchStatus).toBe('error');
    expect((await loadCollection(USER))?.map((g) => g.bggId)).toEqual(['1']);
  });
});

describe('A2 chunked storage atomicity', () => {
  function failMetaWrite() {
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(async (pairs: [string, string][]) => {
      if (pairs.some(([k]) => k.endsWith('/meta'))) throw new Error('simulated crash/quota before manifest write');
      return realMultiSet(pairs);
    });
  }

  it('crash after row chunks are written but before the manifest: growing collection', async () => {
    const before = range(150).map((i) => game(i));
    await saveCollection(USER, before);
    failMetaWrite();
    const after = range(450, 'n').map((i) => game(i));
    await expect(saveCollection(USER, after)).rejects.toThrow();
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);

    const loaded = (await loadCollection(USER))!.map((g) => g.bggId);
    // Must be either the complete old or the complete new collection.
    const ok =
      JSON.stringify(loaded) === JSON.stringify(before.map((g) => g.bggId)) ||
      JSON.stringify(loaded) === JSON.stringify(after.map((g) => g.bggId));
    expect({ count: loaded.length, ok }).toEqual({ count: expect.any(Number), ok: true });
  });

  it('crash before the manifest: shrinking collection mixes old and new rows', async () => {
    const before = range(450).map((i) => game(i));
    await saveCollection(USER, before);
    failMetaWrite();
    const after = range(150, 'n').map((i) => game(i));
    await expect(saveCollection(USER, after)).rejects.toThrow();
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);

    const loaded = (await loadCollection(USER))!.map((g) => g.bggId);
    expect(loaded.length === 450 || loaded.length === 150).toBe(true);
    expect(loaded.some((i) => i.startsWith('n')) && loaded.some((i) => !i.startsWith('n'))).toBe(false);
  });

  it('a partially applied multiSet (non-transactional backend) is not detected', async () => {
    // Adapted with the M3 fix: descriptions are no longer stored, so 400 games
    // are 2 keys and the mock below (fails only for more than 2 pairs) would
    // never fire. 600 games are 3 row chunks.
    const before = range(600).map((i) => game(i));
    await saveCollection(USER, before);
    // Simulate iOS-style partial write: first 2 pairs land, then disk full.
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(async (pairs: [string, string][]) => {
      if (pairs.length > 2) {
        await realMultiSet(pairs.slice(0, 2));
        throw new Error('disk full');
      }
      return realMultiSet(pairs);
    });
    await expect(saveCollection(USER, range(600, 'n').map((i) => game(i)))).rejects.toThrow();
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);
    const loaded = (await loadCollection(USER))!.map((g) => g.bggId);
    expect(loaded.some((i) => i.startsWith('n')) && loaded.some((i) => !i.startsWith('n'))).toBe(false);
  });

  it('removes stale chunks when the collection shrinks (normal path)', async () => {
    await saveCollection(USER, range(450).map((i) => game(i)));
    await saveCollection(USER, range(150).map((i) => game(i)));
    const keys = await AsyncStorage.getAllKeys();
    // Adapted with the M1 fix: chunks now live under a generation
    // (.../alice/g<n>/rows/<i>), so match the one row key by its shape.
    expect(keys.filter((k) => k.includes('/rows/'))).toEqual([expect.stringMatching(/^@rfg\/v2\/collection\/alice\/g\d+\/rows\/0$/)]);
    expect((await loadCollection(USER))!.length).toBe(150);
  });

  it('a missing row chunk silently drops 200 games (meta.count is never checked)', async () => {
    await saveCollection(USER, range(450).map((i) => game(i)));
    // Adapted with the M1 fix: chunks now live under a generation
    // (.../alice/g<n>/rows/<i>), so remove the real second chunk.
    const chunk1 = (await AsyncStorage.getAllKeys()).find((k) => k.startsWith('@rfg/v2/collection/alice/') && k.endsWith('/rows/1'))!;
    expect(chunk1).toBeDefined();
    await AsyncStorage.removeItem(chunk1);
    const loaded = await loadCollection(USER);
    // Expected: detect the mismatch (return null / mark stale), not 250 games.
    expect(loaded === null || loaded.length === 450).toBe(true);
  });

  it('a corrupt manifest blocks every future sync (saveChunked JSON.parse throws)', async () => {
    await AsyncStorage.setItem('@rfg/v2/collection/alice/meta', '{"v":2,"chunks":');
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    await store().syncCollection(USER, true);
    expect(store().fetchStatus).toBe('success');
  });

  it('sync with storage full (multiSet throws) leaves old data intact and reports an error', async () => {
    await saveCollection(USER, [game('1')]);
    await store().loadFromCache(USER);
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(async () => {
      throw new Error('database or disk is full');
    });
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    await store().syncCollection(USER, true);
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);
    expect(store().fetchStatus).toBe('error');
    expect((await loadCollection(USER))!.map((g) => g.bggId)).toEqual(['1']);
  });
});

describe('A3 v1/v1.1 legacy key migration', () => {
  it('reads the legacy blob, keeps it until the v2 write succeeds, then deletes it', async () => {
    const legacy = [game('1', { description: 'x'.repeat(5000), expansionIds: ['9'] }), game('2', { enabled: false })];
    await AsyncStorage.setItem('@rfg/collection/alice', JSON.stringify(legacy));
    await AsyncStorage.setItem('@rfg/collection/alice/timestamp', String(Date.now()));
    await AsyncStorage.setItem('@rfg/enabledStates', JSON.stringify({ '2': false }));
    await AsyncStorage.setItem('@rfg/gamePrefs', JSON.stringify({ '1': { manualWeight: 4 } }));
    await store().loadFromCache(USER);
    expect(ids()).toEqual(['1', '2']);
    expect(store().games[1].enabled).toBe(false);
    expect(store().gamePrefs['1']).toEqual({ manualWeight: 4 });

    // Failed sync: legacy must still be there.
    mocked.fetchCollection.mockRejectedValue(new Error('net'));
    await store().syncCollection(USER, true);
    expect(await AsyncStorage.getItem('@rfg/collection/alice')).not.toBeNull();

    // Successful sync: v2 written, legacy removed, toggle kept.
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    await store().syncCollection(USER, true);
    expect(await AsyncStorage.getItem('@rfg/collection/alice')).toBeNull();
    await restart();
    expect(ids()).toEqual(['1', '2']);
    expect(store().games[1].enabled).toBe(false);
  });

  it('multiSet failing during the first v2 save does not delete the legacy blob', async () => {
    await AsyncStorage.setItem('@rfg/collection/alice', JSON.stringify([game('1')]));
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(async () => {
      throw new Error('full');
    });
    await expect(saveCollection(USER, [game('1'), game('2')])).rejects.toThrow();
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(realMultiSet);
    expect(await AsyncStorage.getItem('@rfg/collection/alice')).not.toBeNull();
    expect((await loadCollection(USER))!.map((g) => g.bggId)).toEqual(['1']);
  });
});

describe('A4 overlays (manual adds / removals / toggles)', () => {
  // Review M4, not fixed yet.
  it.failing('adding a game before loadFromCache ran (e.g. no BGG username set) wipes saved manual adds', async () => {
    await saveManualAdds({ '99': game('99') });
    // App started, no username => loadFromCache never called.
    await store().addGame(game('100'));
    expect(Object.keys(await loadManualAdds()).sort()).toEqual(['100', '99']);
  });

  it("switching BGG username: user A's removed games are hidden in user B's collection", async () => {
    await saveCollection('alice', [game('1'), game('2')]);
    await saveCollection('bob', [game('2'), game('3')]);
    await store().loadFromCache('alice');
    await store().removeGame('2');
    await store().loadFromCache('bob');
    expect(ids().sort()).toEqual(['2', '3']);
  });

  it("switching BGG username: user A's hand-added games show up in user B's collection", async () => {
    await saveCollection('alice', [game('1')]);
    await saveCollection('bob', [game('3')]);
    await store().loadFromCache('alice');
    await store().addGame(game('99'));
    await store().loadFromCache('bob');
    expect(ids()).toEqual(['3']);
  });

  it("switching BGG username: a toggle in B wipes A's saved on/off states (global key)", async () => {
    await saveCollection('alice', [game('1'), game('2')]);
    await saveCollection('bob', [game('3')]);
    await store().loadFromCache('alice');
    await store().toggleGame('1');
    await store().loadFromCache('bob');
    await store().toggleGame('3');
    await store().loadFromCache('alice');
    expect(store().games.find((g) => g.bggId === '1')?.enabled).toBe(false);
  });

  it('per-game prefs are kept across sync and restart', async () => {
    await saveCollection(USER, [game('1')]);
    await store().loadFromCache(USER);
    await store().setGamePref('1', { preferredPlayerCounts: [3] });
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    await store().syncCollection(USER, true);
    await restart();
    expect(store().gamePrefs['1']).toEqual({ preferredPlayerCounts: [3] });
  });

  it('unblacklisting restores the game and it survives a restart', async () => {
    await saveCollection(USER, [game('1'), game('2')]);
    await store().loadFromCache(USER);
    await store().blacklistGame('2');
    await restart();
    expect(ids()).toEqual(['1']);
    await store().unblacklistGame('2');
    await restart();
    expect(ids().sort()).toEqual(['1', '2']);
  });

  it('BGG listing the same game twice (two copies owned) shows it once', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('1')]);
    await store().loadFromCache(USER);
    await store().syncCollection(USER, true);
    expect(ids()).toEqual(['1']);
  });
});

describe('A5 sync guard', () => {
  it('a forced refresh that joins a running non-forced check still downloads', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    await saveCollection(USER, [game('1')]); // fresh timestamp
    const a = store().syncCollection(USER); // startup check (not stale)
    const b = store().syncCollection(USER, true); // pull-to-refresh
    await Promise.all([a, b]);
    expect(mocked.fetchCollection).toHaveBeenCalledTimes(1);
  });

  // Review L4, not fixed yet.
  it.failing('the same user typed with different case is a different cache (no data, full re-download)', async () => {
    await saveCollection('alice', [game('1')]);
    expect(await isCollectionStale('Alice')).toBe(false);
  });
});

describe('A6 large collections', () => {
  it('5,000 games: storage size and timings', async () => {
    const poll = Array.from({ length: 8 }, (_, i) => ({ numPlayers: String(i + 1), best: 120, recommended: 340, notRecommended: 55 }));
    const big = range(5000).map((i) =>
      game(String(100000 + Number(i)), {
        title: `A fairly typical board game title ${i}`,
        thumbnail: `https://cf.geekdo-images.com/abcdefghijklmnopqrstuv__thumb/img/abcdefghijklmnopqrstuvwxyz0=/fit-in/200x150/filters:strip_icc()/pic${i}.jpg`,
        image: `https://cf.geekdo-images.com/abcdefghijklmnopqrstuv__original/img/abcdefghijklmnopqrstuvwxyz0=/0x0/filters:format(jpeg)/pic${i}.jpg`,
        playerPollData: poll,
        description: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(40),
        expansionIds: range(10, 'x'),
      })
    );
    let t = Date.now();
    await saveCollection(USER, big);
    const saveMs = Date.now() - t;
    t = Date.now();
    const loaded = await loadCollection(USER);
    const loadMs = Date.now() - t;
    const storage = (AsyncStorage as any).__INTERNAL_MOCK_STORAGE__ as Record<string, string>;
    const sizes = Object.values(storage).map((v) => v.length);
    const total = sizes.reduce((a, b) => a + b, 0);
    const max = Math.max(...sizes);
    const sum = (re: RegExp) => Object.entries(storage).filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v.length, 0);
    // eslint-disable-next-line no-console
    console.log(`rows=${(sum(/\/rows\//) / 1e6).toFixed(2)}MB desc=${(sum(/\/desc\//) / 1e6).toFixed(2)}MB perGameRow=${Math.round(sum(/\/rows\//) / 5000)}B`);
    // eslint-disable-next-line no-console
    console.log(`5000 games: keys=${sizes.length} total=${(total / 1e6).toFixed(2)}MB maxRow=${(max / 1e6).toFixed(2)}MB save=${saveMs}ms load=${loadMs}ms`);
    expect(loaded!.length).toBe(5000);
    expect(max).toBeLessThan(2e6); // Android per-row CursorWindow ~2MB
    expect(total).toBeLessThan(6e6); // Android default AsyncStorage db size 6MB
  });
});
