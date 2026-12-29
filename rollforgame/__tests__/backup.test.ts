/** The backup file: a full round trip, merging, damaged and foreign files, and failures half way. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import appConfig from '../app.json';
import * as bggApi from '@/services/bggApi';
import {
  BACKUP_VERSION,
  backupFileName,
  countBackup,
  MAX_BACKUP_BYTES,
  mergeBackup,
  mergePlay,
  type Backup,
} from '@/services/backup';
import { saveCollection, saveFriendCollection, loadFriendCollection } from '@/services/cache';
import { addPlay, type PlayLog } from '@/services/plays';
import { useCollectionStore } from '@/stores/collectionStore';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { useFriendsStore } from '@/stores/friendsStore';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';
import { makeCopy, readCopy, restoreCopy, useBackupStore } from '@/stores/backup';
import type { GameEntry } from '@/types/bgg';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};
const put = (values: Record<string, unknown>) =>
  AsyncStorage.multiSet(Object.entries(values).map(([k, v]) => [k, JSON.stringify(v)]));
const get = async (key: string) => JSON.parse((await AsyncStorage.getItem(key)) ?? 'null');

/** Every field a game can have. A new one must be added to cleanGame in services/backup.ts too. */
const full: Required<GameEntry> = {
  bggId: '13',
  title: 'Catan & "friends" ünïcode 盤',
  thumbnail: 'https://cf.geekdo-images.com/a/b.jpg',
  image: '//cf.geekdo-images.com/a/c.png',
  minPlayers: 3,
  maxPlayers: 4,
  minPlaytime: 60,
  maxPlaytime: 120,
  averageWeight: 2.28,
  complexityLabel: 'Medium Light',
  playerPollData: [{ numPlayers: '4+', best: 3, recommended: 2, notRecommended: 1 }],
  yearPublished: -3500,
  description: 'Trade sheep.',
  isExpansion: true,
  parentGameId: '12',
  parentGameTitle: 'Base',
  expansionIds: ['14'],
  mechanisms: ['Trading'],
  userRating: 7.5,
  bggRating: 7.1,
  bggRatingCount: 131000,
  enabled: false,
  source: 'friend',
  friendUsername: 'sam',
};
const custom = game('custom-1700000000000', { title: 'House game', source: 'custom' });

/** What a phone holds, by storage key. */
const MADE: Record<string, unknown> = {
  '@rfg/plays': { v: 1, games: { '13': { count: 12, last: 1012, recent: [1012, 1011, 1010, 1009, 1008, 1007, 1006, 1005, 1004, 1003] }, '30': { count: 1, last: 500, recent: [500] } } },
  '@rfg/ownPrices': { v: 1, games: { '13': { amount: 45.5, currency: 'USD', at: 9 } } },
  '@rfg/gamePrefs': { '13': { preferredPlayerCounts: [3, 4], preferredPlaytime: 60, manualWeight: null } },
  '@rfg/user/alice/manualAdds': { [custom.bggId]: custom, '13': full },
  '@rfg/user/alice/removedIds': ['77'],
  '@rfg/user/bob%20b/manualAdds': { '15': game('15') },
  '@rfg/blacklist': ['99', '98'],
  '@rfg/blacklistInfo': { '99': game('99') },
  '@rfg/enabledStates': { '13': false, '15': true },
  '@rfg/friends': [{ username: 'Sam' }, { username: 'priya' }],
  '@rfg/removedFriendGames': { Sam: [game('17', { source: 'friend', friendUsername: 'Sam' })] },
  '@rfg/settings': {
    bggUsername: 'Alice',
    notRecommendedThreshold: 55,
    dealPriceMode: 'withoutShipping',
    dealsLocalOnly: false,
    showCollectionWorth: true,
    showWishlist: true,
    wishlistSort: 'name',
    matchAppIcon: false,
    rollStyle: 'random',
  },
  '@rfg/theme': { state: { choice: 'pop' }, version: 1 },
};
const madeOnPhone = async () => Object.fromEntries(await Promise.all(Object.keys(MADE).map(async (k) => [k, await get(k)])));
const allStorage = async () =>
  Object.fromEntries((await AsyncStorage.multiGet([...(await AsyncStorage.getAllKeys())].sort())).map(([k, v]) => [k, v]));

type Method = 'getItem' | 'multiSet' | 'multiRemove';
/** Replaces one of storage's functions (`real` is the working one) until the function returned is called. */
function replace<M extends Method>(method: M, fake: (real: (...args: any[]) => Promise<any>, ...args: any[]) => Promise<any>): () => void {
  const mock = AsyncStorage[method] as unknown as jest.Mock;
  const real = mock.getMockImplementation()!;
  mock.mockImplementation((...args: any[]) => fake(real as never, ...args));
  return () => mock.mockImplementation(real);
}
/** A write that fails after saving a few of the values. */
const failHalfWay = () => {
  const undo = replace('multiSet', async (real, pairs: [string, string][]) => {
    undo();
    await real(pairs.slice(0, 6));
    throw new Error('database or disk is full');
  });
};

const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
const realOS = Platform.OS;

/** A file with the given data and head fields. */
const file = (data: unknown, head: object = {}) =>
  JSON.stringify({ app: 'roll-for-game', version: 1, savedAt: 1_767_000_000_000, device: 'iPhone', data, ...head });

let fetchBase: jest.SpyInstance;
beforeEach(async () => {
  jest.restoreAllMocks();
  setOS(realOS);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fetchBase = jest.spyOn(bggApi, 'fetchCollection').mockRejectedValue(new Error('offline'));
  jest.spyOn(bggApi, 'fetchExpansions').mockRejectedValue(new Error('offline'));
  await deleteAllMyData();
  await flush();
  await AsyncStorage.clear();
  await AsyncStorage.removeItem('@rfg/theme');
});
afterAll(() => setOS(realOS));

describe('round trip', () => {
  it.each([
    ['ios', 'android'],
    ['android', 'ios'],
  ])('a copy from %s brings everything back on an empty %s phone', async (from, to) => {
    setOS(from);
    await put(MADE);
    await saveCollection('alice', [game('1')], true);
    await saveFriendCollection('Sam', [game('2')], true);
    await AsyncStorage.setItem('@rfg/priceMemory', '{"secret":1}');
    const { name, text, damaged } = await makeCopy(new Date(2026, 11, 29, 23, 30).getTime());
    expect(name).toBe('Roll For Game 2026-12-29.json');
    expect(damaged).toEqual([]);

    await deleteAllMyData();
    await flush();
    expect(await AsyncStorage.getItem('@rfg/user/alice/manualAdds')).toBeNull();
    setOS(to);
    const copy = readCopy(text);
    expect(copy.device).toBe(from === 'ios' ? 'iPhone' : 'Android phone');
    await restoreCopy(copy);

    expect(await madeOnPhone()).toEqual(MADE);
    // On screen without a restart.
    expect(usePlaysStore.getState().plays['13'].count).toBe(12);
    expect(useOwnPricesStore.getState().prices['13'].amount).toBe(45.5);
    expect(useSettingsStore.getState()).toMatchObject({ bggUsername: 'Alice', notRecommendedThreshold: 55, wishlistSort: 'name' });
    expect(useThemeStore.getState().choice).toBe('pop');
    expect(useFriendsStore.getState().friends.map((f) => f.username)).toEqual(['Sam', 'priya']);
    const collection = useCollectionStore.getState();
    expect(collection.games.map((g) => g.title)).toEqual([full.title, 'House game']);
    expect(collection.games.find((g) => g.bggId === '13')!.enabled).toBe(false);
    expect(collection.blacklistedIds).toEqual(['99', '98']);
    // BGG is asked again for what isn't in the copy.
    await flush();
    expect(fetchBase).toHaveBeenCalledWith('Alice', expect.anything());
  });

  it('holds no token, downloaded collection, price or cache', async () => {
    await put(MADE);
    await put({ '@rfg/collectionWorth': 'WORTH', '@rfg/cache/prices/v1/13': 'CACHE', '@rfg/recentSearches': ['SEARCH'], '@rfg/filters': 'FILTER' });
    await saveCollection('alice', [game('1', { title: 'DOWNLOADED' })]);
    await saveFriendCollection('Sam', [game('2', { title: 'DOWNLOADED' })]);
    const { text } = await makeCopy();
    expect(text).not.toMatch(/DOWNLOADED|WORTH|CACHE|SEARCH|FILTER|[tT]oken|@rfg/);
  });

  it('restoring twice changes nothing the second time', async () => {
    await put(MADE);
    const copy = readCopy((await makeCopy()).text);
    await deleteAllMyData();
    await put({ '@rfg/plays': { v: 1, games: { '13': { count: 11, last: 2000, recent: [2000, 1012, 990, 980, 970, 960, 950, 940, 930, 920] } } } });
    usePlaysStore.setState({ loaded: false });
    await restoreCopy(copy);
    await flush();
    const once = await allStorage();
    const multiSet = AsyncStorage.multiSet as jest.Mock;
    multiSet.mockClear();
    await restoreCopy(copy);
    await flush();
    expect(await allStorage()).toEqual(once);
    expect(multiSet).not.toHaveBeenCalled();
  });

  it('changes nothing on the phone the copy was just made on', async () => {
    await put(MADE);
    const before = await madeOnPhone();
    await restoreCopy(readCopy((await makeCopy()).text));
    expect(await madeOnPhone()).toEqual(before);
  });

  it('keeps games added with no username, and gives them to the username restored', async () => {
    await put({ '@rfg/manualAdds': { '15': game('15') }, '@rfg/customGames': [custom] });
    const copy = readCopy((await makeCopy()).text);
    expect(countBackup(copy.data).added).toBe(2);
    await deleteAllMyData();
    await put({ '@rfg/settings': { bggUsername: 'carol' } });
    useSettingsStore.setState({ loaded: false });
    await restoreCopy(copy);
    // No username in the copy: the phone keeps its own.
    expect(useSettingsStore.getState().bggUsername).toBe('carol');
    expect(Object.keys(await get('@rfg/user/carol/manualAdds')).sort()).toEqual(['15', custom.bggId]);
  });
});

describe('merging', () => {
  it('adds to what is there, and the copy wins where both have a value', async () => {
    await put({
      '@rfg/ownPrices': { v: 1, games: { '13': { amount: 10, currency: 'USD', at: 1 }, '14': { amount: 5, currency: 'USD', at: 1 } } },
      '@rfg/gamePrefs': { '13': { preferredPlayerCounts: [2], preferredPlaytime: null, manualWeight: 4 }, '14': { preferredPlaytime: 30 } },
      '@rfg/user/alice/manualAdds': { '15': game('15'), '77': game('77', { title: 'Mine' }) },
      '@rfg/user/alice/removedIds': ['13', '78'],
      '@rfg/blacklist': ['50'],
      '@rfg/blacklistInfo': { '50': game('50') },
      '@rfg/enabledStates': { '13': true, '14': false },
      '@rfg/friends': [{ username: 'sam' }, { username: 'zoe' }],
      '@rfg/removedFriendGames': { sam: [game('18')], zoe: [game('19')] },
      '@rfg/settings': { bggUsername: 'dave', showWishlist: false },
      '@rfg/theme': { state: { choice: 'dungeon' }, version: 1 },
    });
    await saveFriendCollection('sam', [game('17'), game('20')], true);
    await restoreCopy(readCopy(await copyOf(MADE)));

    expect((await get('@rfg/ownPrices')).games).toMatchObject({ '13': { amount: 45.5 }, '14': { amount: 5 } });
    // The copy has no weight for 13, so the phone's stays.
    expect(await get('@rfg/gamePrefs')).toEqual({ '13': { preferredPlayerCounts: [3, 4], preferredPlaytime: 60, manualWeight: 4 }, '14': { preferredPlaytime: 30 } });
    expect(Object.keys(await get('@rfg/user/alice/manualAdds')).sort()).toEqual(['13', '15', '77', custom.bggId]);
    // Never both added and removed: that would lose a hand-added game's details.
    expect(await get('@rfg/user/alice/removedIds')).toEqual(['78']);
    expect(await get('@rfg/blacklist')).toEqual(['50', '99', '98']);
    expect(Object.keys(await get('@rfg/blacklistInfo')).sort()).toEqual(['50', '99']);
    expect(await get('@rfg/enabledStates')).toEqual({ '13': false, '14': false, '15': true });
    // One Sam, spelled as on the phone.
    expect(await get('@rfg/friends')).toEqual([{ username: 'sam' }, { username: 'zoe' }, { username: 'priya' }]);
    const removed = await get('@rfg/removedFriendGames');
    expect(Object.keys(removed)).toEqual(['sam', 'zoe']);
    expect(removed.sam.map((g: GameEntry) => g.bggId)).toEqual(['18', '17']);
    expect((await loadFriendCollection('sam'))!.map((g) => g.bggId)).toEqual(['20']);
    expect(await get('@rfg/settings')).toMatchObject({ bggUsername: 'Alice', showWishlist: true });
    expect(useThemeStore.getState().choice).toBe('pop');
  });

  const logOf = (times: number[]): PlayLog => times.reduce<PlayLog>((log, t) => addPlay(log, 'x', t), {});
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it.each([
    ['the phone played on after the copy', range(1, 15), range(1, 12), 15],
    ['an old copy', range(1, 40), range(1, 12), 40],
    ['the copy is ahead of the phone', range(1, 5), range(1, 30), 30],
    ['the same plays', range(1, 25), range(1, 25), 25],
    ['different plays on two phones', [1, 3, 5], [2, 4], 5],
    ['one shared play', [1, 3], [3, 4], 3],
    ['earlier days added after the copy', [...range(10, 21), 3, 15.5], range(10, 21), 14],
    ['earlier days added before the copy', [...range(10, 21), 3, ...range(30, 40)], [...range(10, 21), 3], 24],
  ])('counts every play once: %s', (_what, phone, copy, total) => {
    const merged = mergePlay(logOf(phone).x, logOf(copy).x);
    expect(merged.count).toBe(total);
    expect(merged.last).toBe(Math.max(...phone, ...copy));
    expect(merged.recent).toEqual([...new Set([...phone, ...copy])].sort((a, b) => b - a).slice(0, 10));
    expect(mergePlay(merged, logOf(copy).x)).toEqual(merged);
  });

  it('merging a copy again never changes plays, whatever the two logs were', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let run = 0; run < 300; run++) {
      const times = (n: number) => [...new Set(Array.from({ length: n }, () => 1 + random(60)))];
      const phone = logOf(times(1 + random(30))).x;
      const copy = logOf(times(1 + random(30))).x;
      const once = mergePlay(phone, copy);
      expect(once.count).toBeGreaterThanOrEqual(Math.max(phone.count, copy.count));
      expect(once.count).toBeLessThanOrEqual(phone.count + copy.count);
      expect(mergePlay(once, copy)).toEqual(once);
    }
  });

  it('does not change its inputs', () => {
    const copy = readCopy(file({ friends: ['a'], hiddenIds: ['1'] })).data;
    const empty = readCopy(file({})).data;
    const before = JSON.stringify([empty, copy]);
    mergeBackup(empty, copy);
    expect(JSON.stringify([empty, copy])).toBe(before);
  });
});

/** The text of a copy made on a phone holding `values`, with this phone left as it was. */
async function copyOf(values: Record<string, unknown>): Promise<string> {
  const now = await AsyncStorage.multiGet([...(await AsyncStorage.getAllKeys())]);
  await AsyncStorage.clear();
  await put(values);
  const { text } = await makeCopy();
  await AsyncStorage.clear();
  await AsyncStorage.multiSet(now.filter((p): p is [string, string] => p[1] !== null));
  return text;
}

describe('refusing files', () => {
  it.each([
    ['cut short', () => file({ plays: {} }).slice(0, 60), /can't be read/],
    ['empty', () => '', /can't be read/],
    ['a picture', () => '\u0089PNG\r\n\u001a\n', /can't be read/],
    ['someone else\'s JSON', () => '{"plays":[]}', /isn't a Roll For Game copy/],
    ['a list', () => '[]', /isn't a Roll For Game copy/],
    ['null', () => 'null', /isn't a Roll For Game copy/],
    ['far too big', () => ' '.repeat(MAX_BACKUP_BYTES + 1), /too big/],
    ['from a newer version', () => file({}, { version: BACKUP_VERSION + 1 }), /newer version/],
    ['without a version', () => file({}, { version: undefined }), /damaged/],
    ['without data', () => file(undefined), /damaged/],
    ['without a date', () => file({}, { savedAt: 'yesterday' }), /damaged/],
    ['with a date no phone can show', () => file({}, { savedAt: 1e300 }), /damaged/],
    ['with a part of the wrong shape', () => file({ plays: [1, 2] }), /damaged/],
    ['with friends that are no list', () => file({ friends: 'sam' }), /damaged/],
  ])('%s', (_what, text, message) => {
    expect(() => readCopy(text())).toThrow(message);
    expect(() => readCopy(text())).toThrow(/Nothing was changed/);
  });

  it('takes only what it knows, and never lets the file choose a storage key', async () => {
    const hostile = `{"app":"roll-for-game","version":1,"savedAt":5,"device":"<b>x</b>","@rfg/evil":1,"data":{
      "__proto__":{"polluted":true},"@rfg/evil":"x","evil":{"a":1},
      "plays":{"__proto__":{"count":5},"constructor":{"count":5},"13":{"count":"9","recent":["x",-1,1e999,7,7]},"../x":{"count":1}},
      "ownPrices":{"13":{"amount":-1,"currency":"USD"},"14":{"amount":1e999,"currency":"USD"},"15":{"amount":3,"currency":"USD","x":1}},
      "gamePrefs":{"13":{"preferredPlayerCounts":["a",0,3],"manualWeight":99,"evil":1},"14":{"preferredPlaytime":"60"}},
      "userGames":[null,{"username":"a/../../settings","added":{"1":{"bggId":"1"}}},{"username":"__proto__","added":{}},
        {"username":" Eve ","added":{"1":{"bggId":"2","title":"wrong id"},"3":{"bggId":"3","title":5,"thumbnail":"https://evil.example/x.png","image":"javascript:alert(1)","minPlayers":"x","source":"evil","playerPollData":[null],"evil":1}},"removedIds":["4",5,"a b"]}],
      "hiddenIds":["9",9,null],"hiddenGames":{"9":{"bggId":"9"},"10":{"bggId":"10"}},
      "enabledStates":{"13":"no","14":false},
      "friends":["ok","OK","","  ",5,"a/b","__proto__"],
      "removedFriendGames":[{"username":"ok","games":[{"bggId":"5"},{"nope":1}]},{"username":7}],
      "settings":{"bggUsername":"x/y","notRecommendedThreshold":-5,"showWishlist":"yes","dealsLocalOnly":false,"loaded":true,"unsaved":{"a":1},"setRollStyle":"x","evil":1},
      "theme":"hotdog"}}`;
    const { data, device } = readCopy(hostile);
    expect(device).toBeNull();
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(data.plays).toEqual({ '13': { count: 1, last: 7, recent: [7] } });
    expect(data.ownPrices).toEqual({ '15': { amount: 3, currency: 'USD', at: 0 } });
    expect(data.gamePrefs).toEqual({ '13': { preferredPlayerCounts: [3], preferredPlaytime: null, manualWeight: null } });
    expect(data.userGames).toHaveLength(1);
    expect(data.userGames[0]).toMatchObject({ username: 'eve', removedIds: ['4'] });
    expect(data.userGames[0].added).toEqual({ '3': expect.objectContaining({ title: '', thumbnail: '', image: '', minPlayers: 0, source: 'own', playerPollData: [] }) });
    expect(data.userGames[0].added['3']).not.toHaveProperty('evil');
    expect(data.hiddenIds).toEqual(['9']);
    expect(Object.keys(data.hiddenGames)).toEqual(['9']);
    expect(data.enabledStates).toEqual({ '14': false });
    expect(data.friends).toEqual(['ok']);
    expect(data.removedFriendGames).toEqual([{ username: 'ok', games: [expect.objectContaining({ bggId: '5' })] }]);
    expect(data.settings).toEqual({ dealsLocalOnly: false });
    expect(data.theme).toBeNull();

    await restoreCopy({ savedAt: 5, device: null, data });
    await flush();
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => !k.startsWith('@rfg/cache/'));
    expect(keys.sort()).toEqual([
      '@rfg/blacklist',
      '@rfg/blacklistInfo',
      '@rfg/enabledStates',
      '@rfg/friends',
      '@rfg/gamePrefs',
      '@rfg/ownPrices',
      '@rfg/plays',
      '@rfg/removedFriendGames',
      '@rfg/settings',
      '@rfg/user/eve/manualAdds',
      '@rfg/user/eve/removedIds',
    ]);
  });

  it('a later format with parts missing or added still reads', () => {
    const { data } = readCopy(`\ufeff${file({ friends: ['a'], somethingNew: 1 })}`);
    expect(data.friends).toEqual(['a']);
    expect(data.plays).toEqual({});
  });
});

describe('when the phone fails', () => {
  it("says so, and makes no copy, when saved data can't be read", async () => {
    await put(MADE);
    const mend = replace('getItem', (real, key) => (key === '@rfg/user/bob%20b/manualAdds' ? Promise.reject(new Error('disk')) : real(key)));
    await expect(makeCopy()).rejects.toThrow(/couldn't be read just now, so no copy was saved/).finally(mend);
  });

  it('names a damaged part instead of leaving it out quietly', async () => {
    await put(MADE);
    await AsyncStorage.setItem('@rfg/plays', '{"v":1,"games":{"13":');
    await AsyncStorage.setItem('@rfg/friends', '"sam"');
    const { damaged, text } = await makeCopy();
    expect(damaged.sort()).toEqual(['friends', 'plays']);
    expect(readCopy(text).data.friends).toEqual([]);
  });

  it("writes nothing when the phone's data can't be read", async () => {
    const copy = readCopy(await copyOf(MADE));
    await put({ '@rfg/gamePrefs': { '1': { preferredPlaytime: 30 } } });
    const before = await allStorage();
    const mend = replace('getItem', (real, key) => (key === '@rfg/gamePrefs' ? Promise.reject(new Error('disk')) : real(key)));
    await expect(restoreCopy(copy)).rejects.toThrow(/nothing was changed/).finally(mend);
    expect(await allStorage()).toEqual(before);
  });

  it('puts everything back when a write fails half way', async () => {
    const copy = readCopy(await copyOf(MADE));
    await put({ '@rfg/enabledStates': { '1': true } });
    const before = await allStorage();
    failHalfWay();
    await expect(restoreCopy(copy)).rejects.toThrow(/Your data is as it was/);
    await flush();
    expect(await allStorage()).toEqual(before);
    expect(usePlaysStore.getState().plays).toEqual({});
  });

  it('says when only part was restored, and restoring again finishes it', async () => {
    const copy = readCopy(await copyOf(MADE));
    failHalfWay();
    const mend = replace('multiRemove', () => Promise.reject(new Error('disk')));
    await expect(restoreCopy(copy)).rejects.toThrow(/Only part of the copy was restored/).finally(mend);
    expect(usePlaysStore.getState().plays['13'].count).toBe(12);
    await restoreCopy(copy);
    expect(await madeOnPhone()).toEqual(MADE);
  });

  it("refuses on Android what it couldn't read back later", async () => {
    const games = Object.fromEntries(Array.from({ length: 700 }, (_, i) => [String(i + 1), game(String(i + 1), { description: 'é'.repeat(1500) })]));
    const copy = readCopy(file({ userGames: [{ username: '', added: games, removedIds: [] }] }));
    setOS('android');
    await expect(restoreCopy(copy)).rejects.toThrow(/too much to keep together/);
    expect(await AsyncStorage.getItem('@rfg/manualAdds')).toBeNull();
    setOS('ios');
    await restoreCopy(copy);
    expect(Object.keys(await get('@rfg/manualAdds'))).toHaveLength(700);
  });
});

describe('work already running', () => {
  it("drops a sync, so it can't show or save what it read before", async () => {
    await put({ '@rfg/settings': { bggUsername: 'Alice' } });
    useSettingsStore.setState({ loaded: false });
    await useSettingsStore.getState().loadSettings();
    let answer!: (items: never[]) => void;
    fetchBase.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    (bggApi.fetchExpansions as unknown as jest.SpyInstance).mockResolvedValueOnce([]);
    const sync = useCollectionStore.getState().syncCollection('Alice', true);
    await flush();
    expect(useCollectionStore.getState().fetchStatus).toBe('loading');
    await restoreCopy(readCopy(await copyOf(MADE)));
    answer([]);
    await sync;
    await flush();
    expect(useCollectionStore.getState().games.map((g) => g.title)).toEqual([full.title, 'House game']);
    expect(await madeOnPhone()).toEqual(MADE);
  });

  it('keeps a play and a price made just before', async () => {
    const copy: Backup = readCopy(await copyOf(MADE));
    usePlaysStore.setState({ loaded: true });
    usePlaysStore.getState().logPlay('13', 'Catan', 5000);
    useOwnPricesStore.getState().setPrice('88', 12, 'USD');
    await restoreCopy(copy);
    expect(usePlaysStore.getState().plays['13']).toMatchObject({ count: 13, last: 5000 });
    expect(useOwnPricesStore.getState().prices).toMatchObject({ '13': { amount: 45.5 }, '88': { amount: 12 } });
  });
});

describe('settings around it', () => {
  it('remembers when a copy was saved, until everything is deleted', async () => {
    await useBackupStore.getState().noteSaved(1234);
    useBackupStore.setState({ lastSaved: null });
    await useBackupStore.getState().loadLastSaved();
    expect(useBackupStore.getState().lastSaved).toBe(1234);
    await deleteAllMyData();
    await useBackupStore.getState().loadLastSaved();
    expect(useBackupStore.getState().lastSaved).toBeNull();
  });

  it("names the file by the phone's date", () => {
    expect(backupFileName(new Date(2027, 0, 5, 0, 1).getTime())).toBe('Roll For Game 2027-01-05.json');
  });

  it("the phone's own backup includes the app's data", () => {
    // AsyncStorage keeps itself out of iCloud Backup unless this is exactly false.
    expect(appConfig.expo.ios.infoPlist.RCTAsyncStorageExcludeFromBackup).toBe(false);
    // Android includes it unless this is false.
    expect(appConfig.expo.android).not.toHaveProperty('allowBackup');
  });
});
