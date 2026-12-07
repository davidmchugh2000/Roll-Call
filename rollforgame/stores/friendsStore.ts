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
  clearFriendCollection,
  saveRemovedFriendGames,
  loadRemovedFriendGames,
} from '@/services/cache';

type FriendEntry = {
  username: string;
  enabled: boolean;
  games: GameEntry[];
  lastUpdated: number | null;
  fetchStatus: 'idle' | 'loading' | 'success' | 'error';
};

type FriendsStore = {
  friends: FriendEntry[];
  removedFriendGames: Record<string, GameEntry[]>;
  addFriend: (username: string) => Promise<void>;
  removeFriend: (username: string) => void;
  toggleFriend: (username: string) => void;
  toggleFriendGame: (username: string, bggId: string) => void;
  removeFriendGame: (username: string, bggId: string) => void;
  restoreFriendGame: (username: string, bggId: string) => Promise<void>;
  setAllFriendGamesEnabled: (username: string, enabled: boolean) => Promise<void>;
  syncFriend: (username: string, force?: boolean) => Promise<void>;
  syncAllFriends: () => Promise<void>;
  getAllFriendGames: () => GameEntry[];
  loadFriends: () => Promise<void>;
};

const FRIENDS_KEY = '@rfg/friends';

export const useFriendsStore = create<FriendsStore>((set, get) => ({
  friends: [],
  removedFriendGames: {},

  loadFriends: async () => {
    const [raw, removedFriendGames] = await Promise.all([
      AsyncStorage.getItem(FRIENDS_KEY),
      loadRemovedFriendGames(),
    ]);
    if (!raw) return;

    const saved: { username: string; enabled: boolean }[] = JSON.parse(raw);
    const friends: FriendEntry[] = [];

    for (const { username, enabled } of saved) {
      const games = (await loadFriendCollection(username)) ?? [];
      friends.push({
        username,
        enabled,
        games,
        lastUpdated: null,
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
      enabled: true,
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
    await clearFriendCollection(username);
  },

  toggleFriend: async (username) => {
    const friends = get().friends.map((f) =>
      f.username === username ? { ...f, enabled: !f.enabled } : f
    );
    set({ friends });
    await persistFriendsList(friends);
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
    await Promise.all([
      updated ? saveFriendCollection(username, updated.games) : Promise.resolve(),
      saveRemovedFriendGames(removedFriendGames),
    ]);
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
    await Promise.all([
      saveRemovedFriendGames(removedFriendGames),
      friend ? saveFriendCollection(username, friend.games) : Promise.resolve(),
    ]);
  },

  setAllFriendGamesEnabled: async (username, enabled) => {
    const friends = get().friends.map((f) => {
      if (f.username !== username) return f;
      return { ...f, games: f.games.map((g) => ({ ...g, enabled })) };
    });
    set({ friends });
    const friend = friends.find((f) => f.username === username);
    if (friend) await saveFriendCollection(username, friend.games);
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
    if (friend) await saveFriendCollection(username, friend.games);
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
      if (allItems.length === 0 && existingMap.size > 0) {
        throw new Error('BGG returned an empty collection. Keeping saved games.');
      }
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

  syncAllFriends: async () => {
    for (const friend of get().friends) {
      await get().syncFriend(friend.username);
    }
  },

  getAllFriendGames: () => {
    return get().friends.filter((f) => f.enabled).flatMap((f) => f.games);
  },
}));

async function persistFriendsList(friends: FriendEntry[]) {
  const minimal = friends.map(({ username, enabled }) => ({ username, enabled }));
  await AsyncStorage.setItem(FRIENDS_KEY, JSON.stringify(minimal));
}
