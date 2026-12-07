import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  saveCollection,
  loadCollection,
  saveFriendCollection,
  loadFriendCollection,
  clearFriendCollection,
  saveBlacklistInfo,
  loadBlacklistInfo,
  trimDescription,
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
  it('round-trips a large collection, keeping descriptions', async () => {
    const games = many(CHUNK_SIZE * 2 + 5);
    await saveCollection('alice', games);
    const loaded = (await loadCollection('alice'))!;
    expect(loaded).toHaveLength(games.length);
    expect(loaded.map((g) => g.bggId)).toEqual(games.map((g) => g.bggId));
    expect(loaded[CHUNK_SIZE + 1].description).toBe(`Description ${CHUNK_SIZE + 1}`);
    expect(loaded[0].title).toBe('Game 0');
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

  it('does not store descriptions or expansion ids in the rows', async () => {
    await saveCollection('alice', many(3));
    const rowKey = (await allKeys()).find((k) => k.includes('/rows/'))!;
    const raw = (await AsyncStorage.getItem(rowKey))!;
    expect(raw).not.toContain('Description');
    expect(raw).not.toContain('expansionIds');
  });

  it('caps very long descriptions', async () => {
    const long = 'word '.repeat(2000);
    await saveCollection('alice', [game('1', { description: long })]);
    const [g] = (await loadCollection('alice'))!;
    expect(g.description.length).toBeLessThanOrEqual(MAX_DESCRIPTION + 1);
    expect(g.description.endsWith('…')).toBe(true);
    expect(trimDescription('short')).toBe('short');
  });

  it('removes leftover chunks when the collection shrinks', async () => {
    await saveCollection('alice', many(CHUNK_SIZE * 3));
    await saveCollection('alice', many(5));
    const rows = (await allKeys()).filter((k) => k.includes('/rows/'));
    expect(rows).toHaveLength(1);
    expect(await loadCollection('alice')).toHaveLength(5);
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

  it('stores slim copies of blacklisted games', async () => {
    await saveBlacklistInfo({ '1': game('1', { expansionIds: ['x', 'y'] }) });
    expect((await loadBlacklistInfo())['1'].expansionIds).toEqual([]);
  });
});
