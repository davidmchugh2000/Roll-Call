import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameEntry } from '@/types/bgg';
import {
  fetchCollection,
  fetchExpansions,
  fetchThingDetails,
  mergeCollectionWithDetails,
  hasAllDetails,
} from '@/services/bggApi';
import {
  saveFriendCollection,
  loadFriendCollection,
  isFriendCollectionStale,
  getFriendCollectionAge,
  clearFriendCollection,
  saveRemovedFriendGames,
  loadRemovedFriendGames,
} from '@/services/cache';
import { logFailure, readSaved } from '@/services/safeStorage';
import { suspiciousAnswer } from '@/services/collectionMerge';

type FriendEntry = {
  username: string;
  games: GameEntry[];
  lastUpdated: number | null;
  fetchStatus: 'idle' | 'loading' | 'success' | 'error';
};

type FriendsStore = {
  friends: FriendEntry[];
  removedFriendGames: Record<string, GameEntry[]>;
  addFriend: (username: string) => Promise<void>;
  removeFriend: (username: string) => Promise<void>;
  toggleFriendGame: (username: string, bggId: string) => Promise<void>;
  removeFriendGame: (username: string, bggId: string) => Promise<void>;
  restoreFriendGame: (username: string, bggId: string) => Promise<void>;
  setAllFriendGamesEnabled: (username: string, enabled: boolean) => Promise<void>;
  syncFriend: (username: string, force?: boolean) => Promise<void>;
  /**
   * Syncs every friend whose saved collection is stale (or every friend, with
   * force), one at a time. A call while one runs joins it.
   */
  syncAllFriends: (force?: boolean) => Promise<void>;
  /**
   * Background refresh for launch and foreground: runs syncAllFriends unless
   * one is running or one started within AUTO_REFRESH_RETRY_MS. Never throws.
   */
  refreshStaleFriends: () => Promise<void>;
  loadFriends: () => Promise<void>;
};

export const FRIENDS_KEY = '@rfg/friends';

/**
 * Usernames from the saved friends list. Entries are { username } (older
 * builds also saved an `enabled` flag, now ignored); bare strings are read too.
 */
export function savedFriendNames(saved: unknown): string[] {
  if (!Array.isArray(saved)) return [];
  const names: string[] = [];
  for (const entry of saved) {
    const name = typeof entry === 'string' ? entry : (entry as { username?: unknown } | null)?.username;
    if (typeof name === 'string' && name.trim() && !names.some((n) => n.toLowerCase() === name.toLowerCase())) {
      names.push(name);
    }
  }
  return names;
}

/** Pause between friends' syncs, to go easy on BGG's rate limits. */
export const FRIEND_SYNC_GAP_MS = 2000;
/** After an automatic refresh, wait this long before trying another (e.g. BGG was down). */
export const AUTO_REFRESH_RETRY_MS = 60 * 60 * 1000;

// One syncAllFriends at a time; a second call joins the running one.
let syncAllInFlight: Promise<void> | null = null;
let lastAutoRefresh = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const useFriendsStore = create<FriendsStore>((set, get) => ({
  friends: [],
  removedFriendGames: {},

  loadFriends: async () => {
    const [saved, removedFriendGames] = await Promise.all([
      // An unreadable list loads as no friends, and its text is kept in @rfg/friends.corrupt.
      readSaved<unknown[]>(FRIENDS_KEY, Array.isArray),
      loadRemovedFriendGames(),
    ]);
    if (!saved) {
      set({ removedFriendGames });
      return;
    }

    const friends: FriendEntry[] = [];
    for (const username of savedFriendNames(saved)) {
      const [games, age] = await Promise.all([
        loadFriendCollection(username),
        getFriendCollectionAge(username),
      ]);
      friends.push({
        username,
        games: games ?? [],
        lastUpdated: age != null ? Date.now() - age : null,
        fetchStatus: 'idle',
      });
    }

    set({ friends, removedFriendGames });
  },

  addFriend: async (username) => {
    if (get().friends.find((f) => f.username.toLowerCase() === username.toLowerCase())) {
      return;
    }

    const newFriend: FriendEntry = {
      username,
      games: [],
      lastUpdated: null,
      fetchStatus: 'idle',
    };
    set({ friends: [...get().friends, newFriend] });
    await persistFriendsList(get().friends);
    try {
      await get().syncFriend(username, true);
    } catch (err) {
      // Username invalid or network failed — roll back
      const friends = get().friends.filter((f) => f.username !== username);
      set({ friends });
      await persistFriendsList(friends);
      throw err;
    }
  },

  removeFriend: async (username) => {
    const friends = get().friends.filter((f) => f.username !== username);
    set({ friends });
    await persistFriendsList(friends);
    // Don't leave a removed friend's games taking up storage.
    await logFailure(`Clearing ${username}'s games`, () => clearFriendCollection(username));
  },

  removeFriendGame: async (username, bggId) => {
    const friend = get().friends.find((f) => f.username === username);
    const game = friend?.games.find((g) => g.bggId === bggId);
    const prevRemoved = get().removedFriendGames[username] ?? [];
    const removedFriendGames = {
      ...get().removedFriendGames,
      [username]: game ? [...prevRemoved.filter((g) => g.bggId !== bggId), game] : prevRemoved,
    };
    const friends = get().friends.map((f) => {
      if (f.username !== username) return f;
      return { ...f, games: f.games.filter((g) => g.bggId !== bggId) };
    });
    set({ friends, removedFriendGames });
    const updated = friends.find((f) => f.username === username);
    await logFailure('Saving a removed friend game', () =>
      Promise.all([
        updated ? saveFriendCollection(username, updated.games) : Promise.resolve(),
        saveRemovedFriendGames(removedFriendGames),
      ])
    );
  },

  restoreFriendGame: async (username, bggId) => {
    const removed = get().removedFriendGames[username] ?? [];
    const removedFriendGames = {
      ...get().removedFriendGames,
      [username]: removed.filter((g) => g.bggId !== bggId),
    };
    // Put the saved copy straight back instead of re-syncing, so restoring
    // works offline and can't fail. The next sync refreshes its details.
    const game = removed.find((g) => g.bggId === bggId);
    const friends = get().friends.map((f) => {
      if (f.username !== username || !game || f.games.some((g) => g.bggId === bggId)) return f;
      return { ...f, games: [...f.games, { ...game, enabled: true }] };
    });
    set({ friends, removedFriendGames });
    const friend = friends.find((f) => f.username === username);
    await logFailure('Saving a restored friend game', () =>
      Promise.all([
        saveRemovedFriendGames(removedFriendGames),
        friend ? saveFriendCollection(username, friend.games) : Promise.resolve(),
      ])
    );
  },

  setAllFriendGamesEnabled: async (username, enabled) => {
    const friends = get().friends.map((f) => {
      if (f.username !== username) return f;
      return { ...f, games: f.games.map((g) => ({ ...g, enabled })) };
    });
    set({ friends });
    const friend = friends.find((f) => f.username === username);
    if (friend) await logFailure(`Saving ${username}'s games`, () => saveFriendCollection(username, friend.games));
  },

  toggleFriendGame: async (username, bggId) => {
    const friends = get().friends.map((f) => {
      if (f.username !== username) return f;
      return {
        ...f,
        games: f.games.map((g) => (g.bggId === bggId ? { ...g, enabled: !g.enabled } : g)),
      };
    });
    set({ friends });
    const friend = friends.find((f) => f.username === username);
    if (friend) await logFailure(`Saving ${username}'s games`, () => saveFriendCollection(username, friend.games));
  },

  syncFriend: async (username, force = false) => {
    const stale = force || (await isFriendCollectionStale(username));
    if (!stale) return;

    set({
      friends: get().friends.map((f) =>
        f.username === username ? { ...f, fetchStatus: 'loading' } : f
      ),
    });

    try {
      const [baseItems, expansionItems] = await Promise.all([
        fetchCollection(username),
        fetchExpansions(username),
      ]);
      const allItems = [...baseItems, ...expansionItems];
      // Saved details to fall back on if some /thing batches fail, including
      // games the user removed (so a restored game keeps its details).
      const existing = [
        ...(get().friends.find((f) => f.username === username)?.games ?? []),
        ...(get().removedFriendGames[username] ?? []),
      ];
      const existingMap = new Map(existing.map((g) => [g.bggId, g]));
      // An empty base or expansion list while some are saved is treated as a
      // failed sync, so a partial answer can't replace the saved games and
      // their on/off states (H1).
      const partial = suspiciousAnswer(existing, baseItems.length, expansionItems.length);
      if (partial) throw new Error(`${partial} Keeping saved games.`);
      const ids = allItems.map((i) => i.objectid);
      const thingDetails = await fetchThingDetails(ids);

      // Read the user's changes now, after the network calls, so games removed
      // or toggled during the sync are kept.
      const current = get().friends.find((f) => f.username === username);
      if (!current) return; // friend was removed while syncing
      const enabledNow = new Map(current.games.map((g) => [g.bggId, g.enabled]));
      const removedIds = new Set((get().removedFriendGames[username] ?? []).map((g) => g.bggId));
      const games = mergeCollectionWithDetails(allItems, thingDetails, 'friend', username, existingMap)
        .filter((g) => !removedIds.has(g.bggId))
        .map((g) => ({ ...g, enabled: enabledNow.get(g.bggId) ?? g.enabled }));

      await saveFriendCollection(username, games, hasAllDetails(ids, thingDetails, existingMap));
      set({
        friends: get().friends.map((f) =>
          f.username === username
            ? { ...f, games, fetchStatus: 'success', lastUpdated: Date.now() }
            : f
        ),
      });
    } catch (err) {
      set({
        friends: get().friends.map((f) =>
          f.username === username ? { ...f, fetchStatus: 'error' } : f
        ),
      });
      throw err;
    }
  },

  syncAllFriends: (force = false) => {
    if (syncAllInFlight) return syncAllInFlight;
    const run = async () => {
      let synced = false;
      for (const { username } of get().friends) {
        // Skip friends removed meanwhile, and fresh ones without a network call.
        if (!get().friends.some((f) => f.username === username)) continue;
        if (!force && !(await isFriendCollectionStale(username))) continue;
        if (synced) await sleep(FRIEND_SYNC_GAP_MS);
        synced = true;
        try {
          await get().syncFriend(username, true);
        } catch {
          // fetchStatus is 'error' for this friend; carry on with the rest.
        }
      }
    };
    syncAllInFlight = run().finally(() => {
      syncAllInFlight = null;
    });
    return syncAllInFlight;
  },

  refreshStaleFriends: async () => {
    if (syncAllInFlight) return syncAllInFlight;
    if (Date.now() - lastAutoRefresh < AUTO_REFRESH_RETRY_MS) return;
    lastAutoRefresh = Date.now();
    try {
      await get().syncAllFriends();
    } catch {
      // Background refresh: saved collections stay as they are.
    }
  },
}));

/** Saves the list of usernames; a failed write is logged (the list stays for this run). */
function persistFriendsList(friends: FriendEntry[]): Promise<void> {
  const minimal = friends.map(({ username }) => ({ username }));
  return logFailure('Saving the friends list', () => AsyncStorage.setItem(FRIENDS_KEY, JSON.stringify(minimal)));
}
