import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { resetBggPlays } from '@/stores/bggPlaysStore';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { useRecentSearchesStore } from '@/stores/recentSearchesStore';
import { resetPriceMemoryCache } from '@/services/priceMemory';
import { resetCollectionWorthCache } from '@/services/collectionWorth';
import { resetSyncAnswerChecks } from '@/services/collectionMerge';
import { applyAppIcon } from '@/services/appIcon';
import { clearSharedCopies } from '@/services/backupFile';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { useBackupStore } from '@/stores/backup';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';

/**
 * Every key the app writes starts with this: settings, theme, Roll filters,
 * friends, collections (v1 blobs and v2 chunks), enabled states, exclusions,
 * preferences, manual adds, removed games, the play log, BGG plays, the user's own
 * prices, roll history, price memory, collection worth prices, recent searches, when a copy was last saved, and the device caches for BGG details and prices (@rfg/cache/...).
 */
export const APP_KEY_PREFIX = '@rfg/';

/** What the confirmation says before deleting. */
export const DELETE_ALL_MESSAGE =
  "This removes your username, saved collections, friends, play log, recent searches, preferences, your own prices, hidden games and cached prices from this phone. It can't be undone. Copies you saved elsewhere stay where they are.";

/** The app's own keys among all AsyncStorage keys. */
export function appStorageKeys(keys: readonly string[]): string[] {
  return keys.filter((k) => k.startsWith(APP_KEY_PREFIX));
}

/** Puts every in-memory store back to how a fresh install starts. */
export function resetAllStores(): void {
  for (const store of [
    useSettingsStore,
    useCollectionStore,
    useFriendsStore,
    useFilterStore,
    useThemeStore,
    useRecentSearchesStore,
    useBackupStore,
  ] as const) {
    // getInitialState holds the defaults and the actions, so replace is safe.
    (store.setState as (s: unknown, replace: true) => void)(store.getInitialState(), true);
  }
  // Price memory, the play log, own prices and roll history have their own resets (PR 6,
  // review L37): each also drops a load or save already running, so it can't
  // bring the deleted data back. Call them before the keys are removed.
  resetPriceMemoryCache();
  resetCollectionWorthCache();
  usePlaysStore.getState().resetPlays();
  resetBggPlays();
  useOwnPricesStore.getState().reset();
  useRollHistoryStore.getState().resetHistory();
  // Empty expansion lists seen this run (L36): the next user starts over.
  resetSyncAnswerChecks();
}

/**
 * "Delete all my data": starts a new data epoch, resets every store, then
 * removes all of the app's keys from this phone.
 *
 * The new epoch makes work already running (a BGG sync, a cache load, a
 * device-cache fetch) drop its result instead of writing it back when it
 * finishes (services/dataEpoch.ts), so Delete doesn't have to wait for a
 * sync. Stores go next, because the persisted ones (filters, theme) write
 * their defaults back on reset; the removal after that clears those too. If
 * the key list can't be read, the whole storage is cleared (the app is its
 * only user).
 */
export async function deleteAllMyData(): Promise<void> {
  startNewDataEpoch();
  resetAllStores();
  // A theme icon goes back to the regular one. Not awaited: iOS may hold it
  // until its own "icon changed" message is closed.
  void applyAppIcon(null);
  clearSharedCopies();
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
