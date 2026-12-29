import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearFriendCollection,
  loadCollection,
  loadFriendCollection,
  saveCollection,
  saveFriendCollection,
} from '@/services/cache';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { game } from './helpers/fixtures';

// A storage like the phone's: one queue, and every call takes a moment.
let mockDelay = 0;
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  let tail: Promise<unknown> = Promise.resolve();
  const q = (work: () => unknown) => {
    const run = tail.then(async () => {
      if (mockDelay) await new Promise((r) => setTimeout(r, mockDelay));
      return work();
    });
    tail = run.catch(() => undefined);
    return run;
  };
  return {
    __esModule: true,
    default: {
      getItem: (k: string) => q(() => m.get(k) ?? null),
      setItem: (k: string, v: string) => q(() => void m.set(k, v)),
      removeItem: (k: string) => q(() => void m.delete(k)),
      multiSet: (pairs: [string, string][]) => q(() => pairs.forEach(([k, v]) => m.set(k, v))),
      multiGet: (keys: string[]) => q(() => keys.map((k) => [k, m.get(k) ?? null])),
      multiRemove: (keys: string[]) => q(() => keys.forEach((k) => m.delete(k))),
      getAllKeys: () => q(() => [...m.keys()]),
      clear: () => q(() => m.clear()),
    },
  };
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const games = Array.from({ length: 300 }, (_, i) => game(String(i)));

beforeEach(async () => {
  mockDelay = 0;
  await AsyncStorage.clear();
});

describe('overlapping saves of one collection', () => {
  it.each([0, 1, 3, 6, 10, 15])('quick changes %i ms apart: all games stay, with the last change', async (gap) => {
    await saveFriendCollection('sam', games);
    mockDelay = 2;
    let now = games;
    const saves: Promise<void>[] = [];
    for (let i = 0; i < 5; i++) {
      now = now.map((g, j) => (j === i ? { ...g, enabled: false } : g));
      saves.push(saveFriendCollection('sam', now, 'keep'));
      await wait(gap);
    }
    await Promise.all(saves);
    mockDelay = 0;
    const loaded = await loadFriendCollection('sam');
    expect(loaded).toHaveLength(300);
    expect(loaded!.filter((g) => !g.enabled).map((g) => g.bggId)).toEqual(['0', '1', '2', '3', '4']);
  });

  it('the same goes for your own collection, however the username is spelled', async () => {
    mockDelay = 1;
    await Promise.all([saveCollection('Alice', games), saveCollection('alice', games.slice(0, 250)), saveCollection('ALICE', games.slice(0, 240))]);
    mockDelay = 0;
    expect(await loadCollection('alice')).toHaveLength(240);
  });

  it('a load during a save gives a whole collection', async () => {
    await saveCollection('alice', games);
    mockDelay = 1;
    const save = saveCollection('alice', games.slice(0, 250));
    await wait(2);
    expect(await loadCollection('alice')).toHaveLength(250);
    await save;
  });

  it('a failed save does not hold up the next one', async () => {
    const multiSet = jest.spyOn(AsyncStorage, 'multiSet').mockRejectedValueOnce(new Error('disk is full'));
    const first = saveCollection('alice', games);
    const second = saveCollection('alice', games.slice(0, 5));
    await expect(first).rejects.toThrow('disk is full');
    await second;
    multiSet.mockRestore();
    expect(await loadCollection('alice')).toHaveLength(5);
  });

  it('removing a friend during a save leaves nothing behind', async () => {
    mockDelay = 1;
    await Promise.all([saveFriendCollection('sam', games), clearFriendCollection('sam')]);
    expect((await AsyncStorage.getAllKeys()).filter((k) => k.includes('friend'))).toEqual([]);
  });

  it('a save still waiting when everything is deleted is dropped', async () => {
    mockDelay = 1;
    const saves = [saveCollection('alice', games.slice(0, 3)), saveCollection('alice', games)];
    await wait(3);
    startNewDataEpoch();
    await Promise.all(saves);
    expect(await loadCollection('alice')).toHaveLength(3);
  });
});
