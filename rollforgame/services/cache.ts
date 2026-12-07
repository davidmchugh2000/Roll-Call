import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameEntry, GamePref } from '@/types/bgg';

const KEYS = {
  collection: (username: string) => `@rfg/collection/${username}`,
  collectionTimestamp: (username: string) => `@rfg/collection/${username}/timestamp`,
  friendCollection: (username: string) => `@rfg/friend/${username}`,
  friendTimestamp: (username: string) => `@rfg/friend/${username}/timestamp`,
  enabledStates: '@rfg/enabledStates',
  blacklist: '@rfg/blacklist',
  blacklistInfo: '@rfg/blacklistInfo',
  gamePrefs: '@rfg/gamePrefs',
  manualAdds: '@rfg/manualAdds',
  removedIds: '@rfg/removedIds',
};

const STALE_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Saves the collection. Pass markFresh=false when the data is incomplete
 * (e.g. some /thing batches failed) so the next launch syncs again instead of
 * keeping half-filled entries for 24h.
 */
export async function saveCollection(
  username: string,
  games: GameEntry[],
  markFresh = true
): Promise<void> {
  await AsyncStorage.setItem(KEYS.collection(username), JSON.stringify(games));
  if (markFresh) {
    await AsyncStorage.setItem(KEYS.collectionTimestamp(username), Date.now().toString());
  } else {
    await AsyncStorage.removeItem(KEYS.collectionTimestamp(username));
  }
}

export async function loadCollection(username: string): Promise<GameEntry[] | null> {
  const raw = await AsyncStorage.getItem(KEYS.collection(username));
  if (!raw) return null;
  return JSON.parse(raw) as GameEntry[];
}

export async function isCollectionStale(username: string): Promise<boolean> {
  const ts = await AsyncStorage.getItem(KEYS.collectionTimestamp(username));
  if (!ts) return true;
  return Date.now() - parseInt(ts, 10) > STALE_MS;
}

export async function getCollectionAge(username: string): Promise<number | null> {
  const ts = await AsyncStorage.getItem(KEYS.collectionTimestamp(username));
  if (!ts) return null;
  return Date.now() - parseInt(ts, 10);
}

export async function saveFriendCollection(
  username: string,
  games: GameEntry[],
  markFresh = true
): Promise<void> {
  await AsyncStorage.setItem(KEYS.friendCollection(username), JSON.stringify(games));
  if (markFresh) {
    await AsyncStorage.setItem(KEYS.friendTimestamp(username), Date.now().toString());
  } else {
    await AsyncStorage.removeItem(KEYS.friendTimestamp(username));
  }
}

export async function loadFriendCollection(username: string): Promise<GameEntry[] | null> {
  const raw = await AsyncStorage.getItem(KEYS.friendCollection(username));
  if (!raw) return null;
  return JSON.parse(raw) as GameEntry[];
}

export async function isFriendCollectionStale(username: string): Promise<boolean> {
  const ts = await AsyncStorage.getItem(KEYS.friendTimestamp(username));
  if (!ts) return true;
  return Date.now() - parseInt(ts, 10) > STALE_MS;
}

export async function saveEnabledStates(states: Record<string, boolean>): Promise<void> {
  await AsyncStorage.setItem(KEYS.enabledStates, JSON.stringify(states));
}

export async function loadEnabledStates(): Promise<Record<string, boolean>> {
  const raw = await AsyncStorage.getItem(KEYS.enabledStates);
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, boolean>;
}

export async function saveGamePrefs(prefs: Record<string, GamePref>): Promise<void> {
  await AsyncStorage.setItem(KEYS.gamePrefs, JSON.stringify(prefs));
}

export async function loadGamePrefs(): Promise<Record<string, GamePref>> {
  const raw = await AsyncStorage.getItem(KEYS.gamePrefs);
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, GamePref>;
}

export async function saveBlacklist(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.blacklist, JSON.stringify(ids));
}

export async function loadBlacklist(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEYS.blacklist);
  if (!raw) return [];
  return JSON.parse(raw) as string[];
}

// Stores the full GameEntry so we can restore games from the blacklist
export type BlacklistInfo = Record<string, GameEntry>;

export async function saveBlacklistInfo(info: BlacklistInfo): Promise<void> {
  await AsyncStorage.setItem(KEYS.blacklistInfo, JSON.stringify(info));
}

export async function loadBlacklistInfo(): Promise<BlacklistInfo> {
  const raw = await AsyncStorage.getItem(KEYS.blacklistInfo);
  if (!raw) return {};
  return JSON.parse(raw) as BlacklistInfo;
}

// Games the user added by hand (not in their BGG collection), keyed by bggId.
export type ManualAdds = Record<string, GameEntry>;

export async function saveManualAdds(adds: ManualAdds): Promise<void> {
  await AsyncStorage.setItem(KEYS.manualAdds, JSON.stringify(adds));
}

export async function loadManualAdds(): Promise<ManualAdds> {
  const raw = await AsyncStorage.getItem(KEYS.manualAdds);
  if (!raw) return {};
  return JSON.parse(raw) as ManualAdds;
}

// Games the user removed from their collection in the app (kept hidden even
// though BGG still lists them).
export async function saveRemovedIds(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.removedIds, JSON.stringify(ids));
}

export async function loadRemovedIds(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEYS.removedIds);
  if (!raw) return [];
  return JSON.parse(raw) as string[];
}

export async function clearUserData(username: string): Promise<void> {
  await AsyncStorage.multiRemove([
    KEYS.collection(username),
    KEYS.collectionTimestamp(username),
  ]);
}
