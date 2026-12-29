import AsyncStorage from '@react-native-async-storage/async-storage';
import { appStorageKeys, deleteAllMyData, APP_KEY_PREFIX } from '@/stores/deleteAllData';
import {
  saveBlacklist,
  saveBlacklistInfo,
  saveCollection,
  saveEnabledStates,
  saveFriendCollection,
  saveGamePrefs,
  saveManualAdds,
  saveRemovedFriendGames,
  saveRemovedIds,
} from '@/services/cache';
import { createDeviceCache } from '@/services/deviceCache';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import * as priceMemory from '@/services/priceMemory';
import { rememberPrice, PRICE_MEMORY_KEY } from '@/services/priceMemory';
import * as collectionMerge from '@/services/collectionMerge';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Writes something through every writer the app has, the way the app does. */
async function seedEverything() {
  const g = game('13', { title: 'Catan' });
  await useSettingsStore.getState().setBggUsername('sam');
  await useSettingsStore.getState().setNotRecommendedThreshold(55);
  await saveCollection('sam', [g, game('14')], true);
  await saveFriendCollection('alex', [g], true);
  await saveEnabledStates({ '13': false });
  await saveBlacklist(['99']);
  await saveBlacklistInfo({ '99': game('99') });
  await saveGamePrefs({ '13': { preferredPlaytime: 60 } });
  await saveManualAdds({ '15': game('15') });
  await saveRemovedIds(['16']);
  await saveRemovedFriendGames({ alex: [game('17')] });
  await AsyncStorage.setItem('@rfg/friends', JSON.stringify([{ username: 'alex', enabled: true }]));
  // Older formats a phone may still hold.
  await AsyncStorage.setItem('@rfg/collection/old', '[]');
  await AsyncStorage.setItem('@rfg/customGames', '[]');
  await createDeviceCache<object>('bggThing/v1', { ttlMs: 1000, maxEntries: 10 }).set('13', { name: 'Catan' });
  await createDeviceCache<object>('prices/v1', { ttlMs: 1000, maxEntries: 10 }).set('13', { offers: [] });
  useFilterStore.getState().setPlayerCount(4);
  useFilterStore.getState().toggleMechanism('Dice Rolling');
  useThemeStore.getState().setChoice('pop');
  await flush();

  useCollectionStore.setState({
    games: [g],
    gamePrefs: { '13': { preferredPlaytime: 60 } },
    blacklistedIds: ['99'],
    blacklistedGames: { '99': game('99') },
    removedIds: ['16'],
    removedGames: { '16': game('16') },
    activeUser: 'sam',
    fetchStatus: 'success',
    lastUpdated: 123,
  });
  useFriendsStore.setState({
    friends: [{ username: 'alex', games: [g], lastUpdated: 1, fetchStatus: 'success' }],
    removedFriendGames: { alex: [game('17')] },
  });
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

describe('appStorageKeys', () => {
  it('keeps only the app’s own keys', () => {
    expect(appStorageKeys(['@rfg/settings', 'expo-router/x', '@rfg/v2/collection/sam/rows/0', 'rfg'])).toEqual([
      '@rfg/settings',
      '@rfg/v2/collection/sam/rows/0',
    ]);
  });

  it('covers every key the app writes', async () => {
    await seedEverything();
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.length).toBeGreaterThan(15);
    expect(keys.filter((k) => !k.startsWith(APP_KEY_PREFIX))).toEqual([]);
  });
});

describe('deleteAllMyData', () => {
  it('removes every app key and leaves other keys alone', async () => {
    await seedEverything();
    await AsyncStorage.setItem('someone-else', 'keep');
    await deleteAllMyData();
    await flush();
    expect(await AsyncStorage.getAllKeys()).toEqual(['someone-else']);
  });

  it('puts every store back to a fresh install', async () => {
    await seedEverything();
    await deleteAllMyData();

    const settings = useSettingsStore.getState();
    expect(settings.bggUsername).toBe('');
    expect(settings.notRecommendedThreshold).toBe(40);
    expect(settings.dealsLocalOnly).toBe(true);

    const col = useCollectionStore.getState();
    expect(col.games).toEqual([]);
    expect(col.gamePrefs).toEqual({});
    expect(col.blacklistedIds).toEqual([]);
    expect(col.blacklistedGames).toEqual({});
    expect(col.removedIds).toEqual([]);
    expect(col.removedGames).toEqual({});
    expect(col.activeUser).toBeNull();
    expect(col.fetchStatus).toBe('idle');
    expect(col.lastUpdated).toBeNull();
    expect(typeof col.syncCollection).toBe('function');

    expect(useFriendsStore.getState().friends).toEqual([]);
    expect(useFriendsStore.getState().removedFriendGames).toEqual({});
    expect(useFilterStore.getState().playerCount).toBeNull();
    expect(useFilterStore.getState().mechanismFilter).toEqual([]);
    expect(useFilterStore.getState().hasActiveFilters()).toBe(false);
    expect(useThemeStore.getState().choice).toBe('midnight');
  });

  it('nothing comes back on the next launch', async () => {
    await seedEverything();
    await deleteAllMyData();
    await flush();
    await useSettingsStore.getState().loadSettings();
    await useFriendsStore.getState().loadFriends();
    expect(useSettingsStore.getState().bggUsername).toBe('');
    expect(useFriendsStore.getState().friends).toEqual([]);
    expect(await AsyncStorage.getItem('@rfg/filters')).toBeNull();
    expect(await AsyncStorage.getItem('@rfg/theme')).toBeNull();
  });

  it('forgets plays, roll history and price memory, in memory too', async () => {
    await seedEverything();
    const variant = { currency: 'USD', destination: 'US', mode: 'withShipping' as const, localOnly: true };
    await rememberPrice('13', variant, 40, 1000);
    await usePlaysStore.getState().loadPlays();
    usePlaysStore.getState().logPlay('13', 'Catan', 1000);
    await useRollHistoryStore.getState().loadHistory();
    useRollHistoryStore.getState().noteRoll('13');
    await flush();

    await deleteAllMyData();
    await flush();
    expect(usePlaysStore.getState().plays).toEqual({});
    expect(usePlaysStore.getState().lastLogged).toBeNull();
    expect(useRollHistoryStore.getState().history).toEqual([]);

    // The next user's first actions write only their own data.
    usePlaysStore.getState().logPlay('50', 'New', 2000);
    useRollHistoryStore.getState().noteRoll('50');
    await rememberPrice('50', variant, 20, 2000);
    await flush();
    expect(Object.keys(usePlaysStore.getState().plays)).toEqual(['50']);
    expect(useRollHistoryStore.getState().history).toEqual(['50']);
    const memory = JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!);
    expect(Object.keys(memory.games)).toEqual(['50']);
  });

  it("calls PR 6's resets (price memory, plays, roll history) before removing any key", async () => {
    await seedEverything();
    const spies = [
      jest.spyOn(priceMemory, 'resetPriceMemoryCache'),
      jest.spyOn(usePlaysStore.getState(), 'resetPlays'),
      jest.spyOn(useRollHistoryStore.getState(), 'resetHistory'),
      jest.spyOn(collectionMerge, 'resetSyncAnswerChecks'),
    ];
    const multiRemove = jest.spyOn(AsyncStorage, 'multiRemove');
    const clear = jest.spyOn(AsyncStorage, 'clear');
    const removeItem = jest.spyOn(AsyncStorage, 'removeItem');
    // The storage mock's functions are already jest.fn: forget earlier calls.
    for (const spy of [multiRemove, clear, removeItem]) spy.mockClear();
    try {
      await deleteAllMyData();
      expect(multiRemove).toHaveBeenCalled();
      const firstRemoval = Math.min(
        ...[multiRemove, clear, removeItem].flatMap((s) => s.mock.invocationCallOrder)
      );
      for (const spy of spies) {
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.invocationCallOrder[0]).toBeLessThan(firstRemoval);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('forgets an empty expansion list seen before it: the next one is refused again (L36)', async () => {
    const saved = [game('1'), game('2', { isExpansion: true })];
    expect(collectionMerge.checkSyncAnswer('own:sam', saved, 1, 0)).toMatch(/sync again to confirm/);
    await deleteAllMyData();
    expect(collectionMerge.checkSyncAnswer('own:sam', saved, 1, 0)).toMatch(/sync again to confirm/);
  });

  it('clears the whole storage if the key list cannot be read', async () => {
    await seedEverything();
    jest.spyOn(AsyncStorage, 'getAllKeys').mockRejectedValueOnce(new Error('disk'));
    const clear = jest.spyOn(AsyncStorage, 'clear');
    await deleteAllMyData();
    expect(clear).toHaveBeenCalled();
    expect(useSettingsStore.getState().bggUsername).toBe('');
  });
});
