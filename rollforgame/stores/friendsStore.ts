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
  addFriend: (username: string) => Promise<void>;
  removeFriend: (username: string) => void;
  toggleFriend: (username: string) => void;
  toggleFriendGame: (username: string, bggId: string) => void;
  syncFriend: (username: string, force?: boolean) => Promise<void>;
  syncAllFriends: () => Promise<void>;
  getAllFriendGames: () => GameEntry[];
  loadFriends: () => Promise<void>;
};

const FRIENDS_KEY = '@rfg/friends';

export const useFriendsStore = create<FriendsStore>((set, get) => ({
  friends: [],

  loadFriends: async () => {
    const raw = await AsyncStorage.getItem(FRIENDS_KEY);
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

    set({ friends });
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
    await get().syncFriend(username, true);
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
      const existing = get().friends.find((f) => f.username === username)?.games ?? [];
      const existingMap = new Map(existing.map((g) => [g.bggId, g]));
      if (allItems.length === 0 && existingMap.size > 0) {
        throw new Error('BGG returned an empty collection. Keeping saved games.');
      }
      const ids = allItems.map((i) => i.objectid);
      const thingDetails = await fetchThingDetails(ids);
      const games = mergeCollectionWithDetails(allItems, thingDetails, 'friend', username, existingMap);

      await saveFriendCollection(username, games, hasAllDetails(ids, thingDetails, existingMap));
      set({
        friends: get().friends.map((f) =>
          f.username === username
            ? { ...f, games, fetchStatus: 'success', lastUpdated: Date.now() }
            : f
        ),
      });
    } catch {
      set({
        friends: get().friends.map((f) =>
          f.username === username ? { ...f, fetchStatus: 'error' } : f
        ),
      });
    }
  },

  syncAllFriends: async () => {
    for (const friend of get().friends) {
      await get().syncFriend(friend.username);
    }
  },

  getAllFriendGames: () => {
    return get()
      .friends.filter((f) => f.enabled)
      .flatMap((f) => f.games);
  },
}));

async function persistFriendsList(friends: FriendEntry[]) {
  const minimal = friends.map(({ username, enabled }) => ({ username, enabled }));
  await AsyncStorage.setItem(FRIENDS_KEY, JSON.stringify(minimal));
}
