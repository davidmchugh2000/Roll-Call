import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveCollection } from '@/services/cache';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { game } from './helpers/fixtures';

/**
 * A storage read that fails at startup must not count as "nothing saved": the
 * next change would then replace everything saved with just itself.
 */
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const PREFS = '@rfg/gamePrefs';
const IDS = '@rfg/blacklist';
const INFO = '@rfg/blacklistInfo';
const SETTINGS = '@rfg/settings';

const getItem = AsyncStorage.getItem as jest.Mock;
const realGetItem = getItem.getMockImplementation()!;
const failReadsOf = (...keys: string[]) =>
  getItem.mockImplementation((key: string) => (keys.includes(key) ? Promise.reject(new Error('disk I/O error')) : realGetItem(key)));
const readsWork = () => getItem.mockImplementation(realGetItem);
const saved = async (key: string) => JSON.parse((await AsyncStorage.getItem(key)) ?? 'null');

const C = () => useCollectionStore.getState();
const S = () => useSettingsStore.getState();
const collectionInitial = C();
const settingsInitial = S();
const ids = () => C().games.map((g) => g.bggId);

async function start() {
  useCollectionStore.setState(collectionInitial, true);
  useSettingsStore.setState(settingsInitial, true);
  await S().loadSettings();
  await C().loadFromCache('sam');
}

beforeEach(async () => {
  readsWork();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.clear();
  await saveCollection('sam', [game('1'), game('2'), game('7')]);
  await AsyncStorage.setItem(PREFS, JSON.stringify({ a: { preferredPlaytime: 30 }, b: { preferredPlaytime: 60 } }));
  await AsyncStorage.setItem(IDS, JSON.stringify(['7', '8']));
  await AsyncStorage.setItem(INFO, JSON.stringify({ '7': game('7'), '8': game('8') }));
  await AsyncStorage.setItem(SETTINGS, JSON.stringify({ bggUsername: 'sam', showWishlist: true, notRecommendedThreshold: 55 }));
});
afterEach(() => {
  readsWork();
  (console.warn as jest.Mock).mockRestore();
});

describe('one failed read at startup, then a change', () => {
  it('keeps the saved game preferences', async () => {
    failReadsOf(PREFS);
    await start();
    readsWork();
    await C().setGamePref('d', { preferredPlaytime: 90 });
    const all = { a: { preferredPlaytime: 30 }, b: { preferredPlaytime: 60 }, d: { preferredPlaytime: 90 } };
    expect(await saved(PREFS)).toEqual(all);
    expect(C().gamePrefs).toEqual(all);
    await start();
    expect(C().gamePrefs).toEqual(all);
  });

  it('keeps the excluded games, and they leave the screen again', async () => {
    failReadsOf(IDS, INFO);
    await start();
    expect(ids()).toEqual(['1', '2', '7']);
    readsWork();
    await C().blacklistGame('1');
    expect(await saved(IDS)).toEqual(['7', '8', '1']);
    expect(Object.keys(await saved(INFO)).sort()).toEqual(['1', '7', '8']);
    expect(ids()).toEqual(['2']);
  });

  it('a game excluded and restored meanwhile does not take the others along', async () => {
    failReadsOf(IDS);
    await start();
    await C().blacklistGame('1');
    await C().unblacklistGame('1');
    readsWork();
    await C().setGamePref('d', {});
    expect(await saved(IDS)).toEqual(['7', '8']);
    expect(ids().sort()).toEqual(['1', '2']);
  });

  it('keeps the other settings, the username included', async () => {
    failReadsOf(SETTINGS);
    await start();
    expect(S().bggUsername).toBe('');
    readsWork();
    await S().setRollStyle('unplayed');
    expect(await saved(SETTINGS)).toMatchObject({ bggUsername: 'sam', showWishlist: true, notRecommendedThreshold: 55, rollStyle: 'unplayed' });
    expect(S()).toMatchObject({ bggUsername: 'sam', showWishlist: true, rollStyle: 'unplayed' });
  });
});

it('writes nothing while the reads keep failing, and saves every change once one works', async () => {
  failReadsOf(PREFS, IDS, SETTINGS);
  await start();
  await C().setGamePref('d', { preferredPlaytime: 90 });
  await C().blacklistGame('1');
  await S().setShowWishlist(false);
  await S().setBggUsername('kim');
  expect(C().gamePrefs.d).toEqual({ preferredPlaytime: 90 });
  expect(S().bggUsername).toBe('kim');
  readsWork();
  expect(Object.keys(await saved(PREFS))).toEqual(['a', 'b']);
  expect(await saved(IDS)).toEqual(['7', '8']);
  expect(await saved(SETTINGS)).toMatchObject({ bggUsername: 'sam', showWishlist: true });

  await C().setGamePref('e', {});
  await S().setNotRecommendedThreshold(30);
  expect(Object.keys(await saved(PREFS))).toEqual(['a', 'b', 'd', 'e']);
  expect(await saved(IDS)).toEqual(['7', '8', '1']);
  expect(await saved(SETTINGS)).toMatchObject({ bggUsername: 'kim', showWishlist: false, notRecommendedThreshold: 30 });
});

it('loading a collection again also saves the changes that were waiting', async () => {
  failReadsOf(PREFS);
  await start();
  await C().setGamePref('d', {});
  readsWork();
  await C().loadFromCache('sam');
  await new Promise((r) => setTimeout(r, 0));
  expect(Object.keys(await saved(PREFS))).toEqual(['a', 'b', 'd']);
});

it('a change made before the startup reads finish is kept with the saved ones', async () => {
  useCollectionStore.setState(collectionInitial, true);
  useSettingsStore.setState(settingsInitial, true);
  const loading = Promise.all([S().loadSettings(), C().loadFromCache('sam')]);
  await Promise.all([C().setGamePref('d', {}), S().setShowWishlist(false), loading]);
  expect(Object.keys(await saved(PREFS))).toEqual(['a', 'b', 'd']);
  expect(await saved(SETTINGS)).toMatchObject({ bggUsername: 'sam', showWishlist: false, notRecommendedThreshold: 55 });
});

it('changes that never got saved are gone after "Delete all my data"', async () => {
  failReadsOf(PREFS, SETTINGS);
  await start();
  await C().setGamePref('d', {});
  await S().setBggUsername('kim');
  readsWork();
  await deleteAllMyData();
  await C().setGamePref('z', {});
  await S().setShowWishlist(true);
  expect(Object.keys(await saved(PREFS))).toEqual(['z']);
  expect(await saved(SETTINGS)).toMatchObject({ bggUsername: '', showWishlist: true });
});
