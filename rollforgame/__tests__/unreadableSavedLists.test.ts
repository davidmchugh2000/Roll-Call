/**
 * The on/off switches and the removed friend games are not written over when
 * they could not be read.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { saveCollection, saveFriendCollection } from '@/services/cache';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const USER = 'alice';
const TOGGLES = '@rfg/enabledStates';
const REMOVED = '@rfg/removedFriendGames';
const getItem = AsyncStorage.getItem as jest.Mock;
const realGetItem = getItem.getMockImplementation()!;

const failReading = (key: string) =>
  getItem.mockImplementation(async (k: string) => {
    if (k === key) throw new Error('read failed');
    return realGetItem(k);
  });
const readsAgain = () => getItem.mockImplementation(realGetItem);
const stored = async (key: string) => JSON.parse((await AsyncStorage.getItem(key))!);

const collection = () => useCollectionStore.getState();
const enabled = () => Object.fromEntries(collection().games.map((g) => [g.bggId, g.enabled]));
const friends = () => useFriendsStore.getState();
const removedIds = (all: Record<string, { bggId: string }[]>) => (all.bob ?? []).map((g) => g.bggId);

let warn: jest.SpyInstance;
beforeEach(async () => {
  readsAgain();
  await AsyncStorage.clear();
  useCollectionStore.setState(useCollectionStore.getInitialState(), true);
  useFriendsStore.setState(useFriendsStore.getInitialState(), true);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('on/off switches that could not be read', () => {
  beforeEach(async () => {
    await saveCollection(USER, [game('1'), game('2'), game('3')]);
    await AsyncStorage.setItem(TOGGLES, JSON.stringify({ '1': false, '2': false }));
    failReading(TOGGLES);
    await collection().loadFromCache(USER);
    readsAgain();
  });

  it('are read before the next change is saved, and put back on screen', async () => {
    await collection().toggleGame('3');
    expect(await stored(TOGGLES)).toEqual({ '1': false, '2': false, '3': false });
    expect(enabled()).toEqual({ '1': false, '2': false, '3': false });
  });

  it('are not written over while they still cannot be read; the change is kept', async () => {
    failReading(TOGGLES);
    await collection().toggleGame('3');
    readsAgain();
    expect(await stored(TOGGLES)).toEqual({ '1': false, '2': false });
    expect(enabled()['3']).toBe(false);

    await collection().toggleGame('1');
    await collection().toggleGame('1');
    expect(await stored(TOGGLES)).toEqual({ '1': true, '2': false, '3': false });
  });

  it('come back on the next load, under the changes made meanwhile', async () => {
    failReading(TOGGLES);
    await collection().toggleGame('3');
    readsAgain();
    await collection().loadFromCache(USER);
    await new Promise((done) => setImmediate(done)); // the save isn't awaited by the load
    expect(enabled()).toEqual({ '1': false, '2': false, '3': false });
    expect(await stored(TOGGLES)).toEqual({ '1': false, '2': false, '3': false });
  });
});

describe('removed friend games that could not be read', () => {
  const sams = () => game('9', { source: 'friend', friendUsername: 'sam' });

  beforeEach(async () => {
    const bobs = ['1', '2'].map((id) => game(id, { source: 'friend', friendUsername: 'bob' }));
    await AsyncStorage.setItem('@rfg/friends', JSON.stringify([{ username: 'bob' }]));
    await saveFriendCollection('bob', bobs);
    await AsyncStorage.setItem(REMOVED, JSON.stringify({ sam: [sams()] }));
    failReading(REMOVED);
    await friends().loadFriends();
    readsAgain();
  });

  it('are read before the next removal is saved', async () => {
    await friends().removeFriendGame('bob', '2');
    const saved = await stored(REMOVED);
    expect(removedIds(saved)).toEqual(['2']);
    expect(saved.sam).toHaveLength(1);
    expect(friends().removedFriendGames.sam).toHaveLength(1);
  });

  it('are not written over while they still cannot be read; the removal is kept', async () => {
    failReading(REMOVED);
    await friends().removeFriendGame('bob', '2');
    await friends().removeFriend('sam');
    await friends().removeFriendGame('bob', '1');
    readsAgain();
    expect(Object.keys(await stored(REMOVED))).toEqual(['sam']);

    await friends().loadFriends();
    const saved = await stored(REMOVED);
    expect(removedIds(saved)).toEqual(['2', '1']);
    expect(saved.sam).toBeUndefined();
    expect(friends().friends[0].games).toEqual([]);
  });
});
