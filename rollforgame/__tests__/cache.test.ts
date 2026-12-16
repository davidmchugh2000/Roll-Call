import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  saveCollection,
  loadCollection,
  saveFriendCollection,
  loadFriendCollection,
  clearFriendCollection,
  saveBlacklistInfo,
  loadBlacklistInfo,
  saveManualAdds,
  loadManualAdds,
  saveRemovedIds,
  loadRemovedIds,
  loadOverlays,
  saveRemovedFriendGames,
  loadRemovedFriendGames,
  trimDescription,
  isCollectionStale,
  getCollectionAge,
  isFriendCollectionStale,
  getFriendCollectionAge,
  CHUNK_SIZE,
  MAX_DESCRIPTION,
} from '@/services/cache';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const many = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    game(String(i), { description: `Description ${i}`, expansionIds: ['a', 'b', 'c'] })
  );

beforeEach(() => AsyncStorage.clear());

async function allKeys() {
  return [...(await AsyncStorage.getAllKeys())].sort();
}

describe('chunked collection storage (H3)', () => {
  it('round-trips a large collection, without descriptions (the game page fetches those; review M3)', async () => {
    const games = many(CHUNK_SIZE * 2 + 5);
    await saveCollection('alice', games);
    const loaded = (await loadCollection('alice'))!;
    expect(loaded).toHaveLength(games.length);
    expect(loaded).toEqual(games.map((g) => ({ ...g, description: '' })));
    expect(loaded[0].title).toBe('Game 0');
  });

  it('round-trips every field through the compact row (review M3)', async () => {
    const full = game('7', {
      thumbnail: 't', image: 'i', isExpansion: true, parentGameId: '1', parentGameTitle: 'Base',
      expansionIds: ['8'], mechanisms: ['Dice Rolling'], userRating: 8, bggRating: 7.5, bggRatingCount: 1234, enabled: false,
      source: 'friend', friendUsername: 'Bob', complexityLabel: 'Heavy', averageWeight: 4.2,
      playerPollData: [{ numPlayers: '4+', best: 1, recommended: 2, notRecommended: 3 }],
    });
    const bare = game('9', { mechanisms: undefined });
    await saveFriendCollection('bob', [full, bare]);
    expect(await loadFriendCollection('bob')).toEqual([{ ...full, description: '' }, bare]);
  });

  it('still reads rows and descriptions saved by earlier v2 builds', async () => {
    await AsyncStorage.multiSet([
      ['@rfg/v2/collection/alice/rows/0', JSON.stringify([{ ...game('1'), description: undefined }])],
      ['@rfg/v2/collection/alice/desc/0', JSON.stringify({ '1': 'Old text' })],
      ['@rfg/v2/collection/alice/meta', JSON.stringify({ v: 2, chunks: 1, count: 1 })],
    ]);
    expect(await loadCollection('alice')).toEqual([game('1', { description: 'Old text' })]);
  });

  it('splits rows so no single key holds the whole collection', async () => {
    await saveCollection('alice', many(CHUNK_SIZE * 3));
    const keys = (await allKeys()).filter((k) => k.includes('/rows/'));
    expect(keys).toHaveLength(3);
    for (const k of keys) {
      const rows = JSON.parse((await AsyncStorage.getItem(k))!);
      expect(rows.length).toBeLessThanOrEqual(CHUNK_SIZE);
    }
  });

  it('keeps descriptions out of the rows', async () => {
    await saveCollection('alice', many(3));
    const rowKey = (await allKeys()).find((k) => k.includes('/rows/'))!;
    const raw = (await AsyncStorage.getItem(rowKey))!;
    expect(raw).not.toContain('Description');
  });

  it('keeps expansion ids (the roll filter needs them for owned-expansion player counts)', async () => {
    await saveCollection('alice', many(3));
    const loaded = (await loadCollection('alice'))!;
    expect(loaded[0].expansionIds).toEqual(['a', 'b', 'c']);
  });

  it('defaults expansion ids for rows saved without them', async () => {
    await AsyncStorage.multiSet([
      ['@rfg/v2/collection/alice/rows/0', JSON.stringify([{ ...game('1'), expansionIds: undefined }])],
      ['@rfg/v2/collection/alice/desc/0', '{}'],
      ['@rfg/v2/collection/alice/meta', JSON.stringify({ v: 2, chunks: 1, count: 1 })],
    ]);
    expect((await loadCollection('alice'))![0].expansionIds).toEqual([]);
  });

  it('decodes HTML entities in titles from the old format', async () => {
    await AsyncStorage.setItem(
      '@rfg/collection/alice',
      JSON.stringify([game('1', { title: 'Tzolk&#039;in' })])
    );
    expect((await loadCollection('alice'))![0].title).toBe("Tzolk'in");
  });

  it('does not store descriptions with a collection (review M3)', async () => {
    await saveCollection('alice', [game('1', { description: 'word '.repeat(2000) })]);
    const stored = (await allKeys()).map((k) => k);
    for (const k of stored) expect((await AsyncStorage.getItem(k)) ?? '').not.toContain('word word');
    expect(trimDescription('short')).toBe('short');
  });

  it('removes leftover chunks when the collection shrinks', async () => {
    await saveCollection('alice', many(CHUNK_SIZE * 3));
    await saveCollection('alice', many(5));
    const rows = (await allKeys()).filter((k) => k.includes('/rows/'));
    expect(rows).toHaveLength(1);
    expect(await loadCollection('alice')).toHaveLength(5);
  });

  it('a save that fails before the manifest keeps the old data, and the next save sweeps its chunks (M1)', async () => {
    await saveCollection('alice', many(CHUNK_SIZE + 1));
    const real = (AsyncStorage.multiSet as jest.Mock).getMockImplementation()!;
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(async (pairs: [string, string][]) => {
      if (pairs.some(([k]) => k.endsWith('/meta'))) throw new Error('crash');
      return real(pairs);
    });
    await expect(saveCollection('alice', many(3))).rejects.toThrow('crash');
    (AsyncStorage.multiSet as jest.Mock).mockImplementation(real);
    expect(await loadCollection('alice')).toHaveLength(CHUNK_SIZE + 1);
    await saveCollection('alice', many(2));
    expect(await loadCollection('alice')).toHaveLength(2);
    expect((await allKeys()).filter((k) => k.includes('/rows/'))).toHaveLength(1);
  });

  it('a manifest whose count does not match its rows loads as nothing (M1)', async () => {
    await saveCollection('alice', many(3));
    const meta = JSON.parse((await AsyncStorage.getItem('@rfg/v2/collection/alice/meta'))!);
    await AsyncStorage.setItem('@rfg/v2/collection/alice/meta', JSON.stringify({ ...meta, count: 4 }));
    expect(await loadCollection('alice')).toBeNull();
  });

  it('reads the old single-blob format and removes it on the next save', async () => {
    await AsyncStorage.setItem('@rfg/collection/alice', JSON.stringify([game('old')]));
    expect((await loadCollection('alice'))!.map((g) => g.bggId)).toEqual(['old']);
    await saveCollection('alice', [game('new')]);
    expect(await AsyncStorage.getItem('@rfg/collection/alice')).toBeNull();
    expect((await loadCollection('alice'))!.map((g) => g.bggId)).toEqual(['new']);
  });

  it('returns null when nothing is saved', async () => {
    expect(await loadCollection('nobody')).toBeNull();
  });

  it('stores friend collections the same way and clears them on remove', async () => {
    await saveFriendCollection('bob', many(4));
    expect(await loadFriendCollection('bob')).toHaveLength(4);
    await clearFriendCollection('bob');
    expect(await loadFriendCollection('bob')).toBeNull();
    expect((await allKeys()).filter((k) => k.includes('bob'))).toEqual([]);
  });

  it('stores blacklisted games with capped descriptions, keeping expansion ids', async () => {
    await saveBlacklistInfo({
      '1': game('1', { expansionIds: ['x', 'y'], description: 'word '.repeat(2000) }),
    });
    const saved = (await loadBlacklistInfo())['1'];
    expect(saved.expansionIds).toEqual(['x', 'y']);
    expect(saved.description.length).toBeLessThanOrEqual(MAX_DESCRIPTION + 1);
  });
});

describe('hand-added and removed games per username (review M2)', () => {
  it('data saved before the split attaches to the first username that loads, and only to it', async () => {
    await AsyncStorage.setItem('@rfg/manualAdds', JSON.stringify({ '9': game('9') }));
    await AsyncStorage.setItem('@rfg/removedIds', JSON.stringify(['5']));
    const alice = await loadOverlays('Alice');
    expect(Object.keys(alice.manualAdds)).toEqual(['9']);
    expect(alice.removedIds).toEqual(['5']);
    expect(await AsyncStorage.getItem('@rfg/manualAdds')).toBeNull();
    expect(await AsyncStorage.getItem('@rfg/removedIds')).toBeNull();
    // Stored under the normalised name; another user starts empty.
    expect(Object.keys(await loadManualAdds('alice'))).toEqual(['9']);
    expect(await loadManualAdds('bob')).toEqual({});
    expect(await loadRemovedIds('bob')).toEqual([]);
  });

  it("a username's own data wins over what is attached to it", async () => {
    await saveManualAdds({ '9': game('9', { title: 'Mine' }) }, 'alice');
    await saveRemovedIds(['7'], 'alice');
    await AsyncStorage.setItem('@rfg/manualAdds', JSON.stringify({ '9': game('9', { title: 'Old' }), '7': game('7') }));
    const o = await loadOverlays('alice');
    expect(o.manualAdds['9'].title).toBe('Mine');
    expect(o.manualAdds['7']).toBeUndefined(); // alice removed 7
  });

  it('does not move anything when a read fails, and says the data is incomplete', async () => {
    await AsyncStorage.setItem('@rfg/manualAdds', JSON.stringify({ '9': game('9') }));
    const real = (AsyncStorage.getItem as jest.Mock).getMockImplementation()!;
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) => {
      if (key.startsWith('@rfg/user/')) throw new Error('read failed');
      return real(key);
    });
    try {
      const o = await loadOverlays('alice');
      expect(o.complete).toBe(false);
    } finally {
      (AsyncStorage.getItem as jest.Mock).mockImplementation(real);
    }
    expect(await AsyncStorage.getItem('@rfg/manualAdds')).not.toBeNull();
  });
});

describe('usernames in cache keys are not case-sensitive (review L4)', () => {
  it('"Alice" and "alice" share one cache', async () => {
    await saveCollection('Alice', many(2));
    expect(await loadCollection(' alice ')).toHaveLength(2);
    expect(await isCollectionStale('ALICE')).toBe(false);
    expect((await allKeys()).filter((k) => k.includes('Alice'))).toEqual([]);
  });

  it('moves a cache saved under another spelling once, with its sync time', async () => {
    await AsyncStorage.multiSet([
      ['@rfg/v2/friend/Bob/rows/0', JSON.stringify([{ ...game('1'), description: undefined }])],
      ['@rfg/v2/friend/Bob/meta', JSON.stringify({ v: 2, chunks: 1, count: 1 })],
      ['@rfg/friend/Bob/timestamp', String(Date.now())],
    ]);
    expect(await isFriendCollectionStale('Bob')).toBe(false);
    expect((await loadFriendCollection('Bob'))!.map((g) => g.bggId)).toEqual(['1']);
    expect((await allKeys()).filter((k) => k.includes('Bob'))).toEqual([]);
    expect((await loadFriendCollection('bob'))!.map((g) => g.bggId)).toEqual(['1']);
  });
});

describe('v1.1 storage keys', () => {
  it('migrates v1.1 custom games (@rfg/customGames) into manual adds once', async () => {
    const custom = game('custom-1', { source: 'custom', title: 'Home Brew' });
    await AsyncStorage.setItem('@rfg/customGames', JSON.stringify([custom]));
    await saveManualAdds({ '9': game('9') });

    const adds = await loadManualAdds();
    expect(Object.keys(adds).sort()).toEqual(['9', 'custom-1']);
    expect(adds['custom-1'].source).toBe('custom');
    expect(await AsyncStorage.getItem('@rfg/customGames')).toBeNull();
    // Second load reads only the new key.
    expect(Object.keys(await loadManualAdds()).sort()).toEqual(['9', 'custom-1']);
  });

  it('reads and writes removed friend games under @rfg/removedFriendGames', async () => {
    // Data written by a v1.1 build.
    await AsyncStorage.setItem(
      '@rfg/removedFriendGames',
      JSON.stringify({ bob: [game('5', { source: 'friend' })] })
    );
    expect((await loadRemovedFriendGames()).bob.map((g) => g.bggId)).toEqual(['5']);

    await saveRemovedFriendGames({ bob: [game('6', { description: 'word '.repeat(2000) })] });
    const raw = JSON.parse((await AsyncStorage.getItem('@rfg/removedFriendGames'))!);
    expect(raw.bob[0].bggId).toBe('6');
    expect(raw.bob[0].description.length).toBeLessThanOrEqual(MAX_DESCRIPTION + 1);
  });
});

describe('damaged sync timestamps (review L25)', () => {
  it('count as never synced: stale, with no age', async () => {
    await AsyncStorage.setItem('@rfg/collection/me/timestamp', 'garbage');
    expect(await isCollectionStale('me')).toBe(true);
    expect(await getCollectionAge('me')).toBeNull();
    await saveFriendCollection('sam', [game('1')]);
    expect(await isFriendCollectionStale('sam')).toBe(false);
    const key = (await AsyncStorage.getAllKeys()).find((k) => k.includes('sam') && k.endsWith('timestamp'))!;
    await AsyncStorage.setItem(key, 'NaN');
    expect(await isFriendCollectionStale('sam')).toBe(true);
    expect(await getFriendCollectionAge('sam')).toBeNull();
  });
});
