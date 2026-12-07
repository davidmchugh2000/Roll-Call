import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { resetPriceMemoryCache } from '@/services/priceMemory';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';

/**
 * Every key the app writes starts with this: settings, theme, Roll filters,
 * friends, collections (v1 blobs and v2 chunks), enabled states, exclusions,
 * preferences, manual adds, removed games, the play log, roll history, price
 * memory, and the device caches for BGG details and prices (@rfg/cache/...).
 */
export const APP_KEY_PREFIX = '@rfg/';

/** What the confirmation says before deleting. */
export const DELETE_ALL_MESSAGE =
  "This removes your username, saved collections, friends, play log, preferences, exclusions and cached prices from this phone. It can't be undone.";

/** The app's own keys among all AsyncStorage keys. */
export function appStorageKeys(keys: readonly string[]): string[] {
  return keys.filter((k) => k.startsWith(APP_KEY_PREFIX));
}

/** True while a sync could write data back right after a delete. */
export function isSyncRunning(): boolean {
  return (
    useCollectionStore.getState().fetchStatus === 'loading' ||
    useFriendsStore.getState().friends.some((f) => f.fetchStatus === 'loading')
  );
}

/** Puts every in-memory store back to how a fresh install starts. */
export function resetAllStores(): void {
  for (const store of [
    useSettingsStore,
    useCollectionStore,
    useFriendsStore,
    useFilterStore,
    useThemeStore,
    usePlaysStore,
    useRollHistoryStore,
  ] as const) {
    // getInitialState holds the defaults and the actions, so replace is safe.
    (store.setState as (s: unknown, replace: true) => void)(store.getInitialState(), true);
  }
  // Price memory keeps a copy for the app's run; drop it so it isn't written back.
  resetPriceMemoryCache();
}

/**
 * "Delete all my data": resets every store, then removes all of the app's
 * keys from this phone. Stores go first, because the persisted ones (filters,
 * theme) write their defaults back on reset; the removal after that clears
 * those too. If the key list can't be read, the whole storage is cleared
 * (the app is its only user).
 */
export async function deleteAllMyData(): Promise<void> {
  resetAllStores();
  let keys: string[] | null = null;
  try {
    keys = appStorageKeys(await AsyncStorage.getAllKeys());
  } catch {
    keys = null;
  }
  if (keys == null) await AsyncStorage.clear();
  else if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  await Promise.all([useFilterStore.persist.clearStorage(), useThemeStore.persist.clearStorage()]);
}
