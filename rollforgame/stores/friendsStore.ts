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
  readRemovedFriendGames,
  isStorageFullError,
  type RemovedFriendGames,
} from '@/services/cache';
import { logFailure, parseSaved } from '@/services/safeStorage';
import { checkSyncAnswer } from '@/services/collectionMerge';
import { useFilterStore } from '@/stores/filterStore';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';

type FriendEntry = {
  username: string;
  games: GameEntry[];
  lastUpdated: number | null;
  fetchStatus: 'idle' | 'loading' | 'success' | 'error';
  /**
   * Set when the last download couldn't be kept on the phone (storage full,
   * or too many games with the other collections; review M3). The games are
   * in memory for this run; the saved copy, if any, is the older one.
   */
  notSaved?: boolean;
};

/** One change to the removed friend games, applied on top of what is saved. */
type RemovedEdit = (removed: RemovedFriendGames) => RemovedFriendGames;

type FriendsStore = {
  friends: FriendEntry[];
  removedFriendGames: Record<string, GameEntry[]>;
  /**
   * True once the saved removed games were read. Until then nothing is written
   * over them; changes wait in unsavedRemoved.
   */
  removedLoaded: boolean;
  unsavedRemoved: RemovedEdit[];
  addFriend: (username: string) => Promise<void>;
  removeFriend: (username: string) => Promise<void>;
  toggleFriendGame: (username: string, bggId: string) => Promise<void>;
  removeFriendGame: (username: string, bggId: string) => Promise<void>;
  restoreFriendGame: (username: string, bggId: string) => Promise<void>;
  /** Switches all of a friend's games, or only those in ids (a search's shown games). */
  setAllFriendGamesEnabled: (username: string, enabled: boolean, ids?: string[]) => Promise<void>;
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

// One syncAllFriends at a time; a second call joins the running one, unless
// it is forced and the running one is not (M23): then it runs right after; and
// never one that started before "Delete all my data" (an older data epoch):
// that one stops at the next friend.
let syncAllInFlight: { promise: Promise<void>; forced: boolean; epoch: number } | null = null;
let forcedAfterInFlight: { promise: Promise<void>; epoch: number } | null = null;
// One download per friend at a time (the per-friend Sync, pull to refresh and
// the background refresh can overlap); a second call joins it (M23), unless
// it started before "Delete all my data" (an older data epoch).
const friendSyncs = new Map<string, { promise: Promise<void>; epoch: number }>();
let lastAutoRefresh = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const useFriendsStore = create<FriendsStore>((set, get) => ({
  friends: [],
  removedFriendGames: {},
  removedLoaded: false,
  unsavedRemoved: [],

  loadFriends: async () => {
    const epoch = dataEpoch();
    const [saved] = await Promise.all([readFriendsList(), readRemovedList()]);
    if (!saved) return;

    // Each friend loads on its own: one friend's damaged games must not empty
    // the whole list (review M7). A failed friend shows with no games and an
    // error, and the next sync downloads them again.
    const friends: FriendEntry[] = await Promise.all(
      savedFriendNames(saved).map(async (username): Promise<FriendEntry> => {
        try {
          const [games, age] = await Promise.all([loadFriendCollection(username), getFriendCollectionAge(username)]);
          return {
            username,
            games: games ?? [],
            lastUpdated: age != null && Number.isFinite(age) ? Date.now() - age : null,
            fetchStatus: 'idle',
          };
        } catch (err) {
          console.warn(`[storage] ${username}'s saved games could not be read:`, err);
          return { username, games: [], lastUpdated: null, fetchStatus: 'error' };
        }
      })
    );

    // Deleted while loading: don't bring the old friends back.
    if (!isCurrentEpoch(epoch)) return;
    set({ friends });
  },

  addFriend: async (username) => {
    // The saved list couldn't be read at launch: try again first, so adding a
    // friend doesn't write a one-name list over the saved one (review M7).
    if (friendsListUnreadable) await get().loadFriends();
    if (get().friends.find((f) => f.username.toLowerCase() === username.toLowerCase())) {
      return;
    }

    const newFriend: FriendEntry = {
      username,
      games: [],
      lastUpdated: null,
      fetchStatus: 'idle',
    };
    const epoch = dataEpoch();
    set({ friends: [...get().friends, newFriend] });
    await persistFriendsList(get().friends);
    try {
      await get().syncFriend(username, true);
    } catch (err) {
      // Everything was deleted meanwhile: nothing to roll back or save.
      if (!isCurrentEpoch(epoch)) return;
      // Username invalid or network failed — roll back
      const friends = get().friends.filter((f) => f.username !== username);
      set({ friends });
      await persistFriendsList(friends);
      throw err;
    }
  },

  removeFriend: async (username) => {
    const friends = get().friends.filter((f) => f.username !== username);
    // Their removed-games list goes too, so adding them again later starts
    // from their whole BGG collection (review L5). Any spelling of the name.
    const lower = username.trim().toLowerCase();
    const hadRemoved = Object.keys(get().removedFriendGames).some((name) => name.trim().toLowerCase() === lower);
    set({ friends });
    // An unread list may hold some of theirs too.
    const saveRemoved =
      hadRemoved || !get().removedLoaded
        ? removedSaver((removed) =>
            Object.fromEntries(Object.entries(removed).filter(([name]) => name.trim().toLowerCase() !== lower))
          )
        : null;
    useFilterStore.getState().keepOnlyFriends(friends.map((f) => f.username));
    await persistFriendsList(friends);
    // Don't leave a removed friend's games taking up storage.
    await logFailure(`Clearing ${username}'s games`, async () => {
      await clearFriendCollection(username);
      await saveRemoved?.();
    });
  },

  removeFriendGame: async (username, bggId) => {
    const friend = get().friends.find((f) => f.username === username);
    const game = friend?.games.find((g) => g.bggId === bggId);
    const friends = get().friends.map((f) => {
      if (f.username !== username) return f;
      return { ...f, games: f.games.filter((g) => g.bggId !== bggId) };
    });
    set({ friends });
    const saveRemoved = removedSaver((removed) => {
      const prev = removed[username] ?? [];
      return { ...removed, [username]: game ? [...prev.filter((g) => g.bggId !== bggId), game] : prev };
    });
    const updated = friends.find((f) => f.username === username);
    await logFailure('Saving a removed friend game', () =>
      Promise.all([
        updated ? saveFriendCollection(username, updated.games, 'keep') : Promise.resolve(),
        saveRemoved(),
      ])
    );
  },

  restoreFriendGame: async (username, bggId) => {
    const removed = get().removedFriendGames[username] ?? [];
    // Put the saved copy straight back instead of re-syncing, so restoring
    // works offline and can't fail. The next sync refreshes its details.
    const game = removed.find((g) => g.bggId === bggId);
    const friends = get().friends.map((f) => {
      if (f.username !== username || !game || f.games.some((g) => g.bggId === bggId)) return f;
      return { ...f, games: [...f.games, { ...game, enabled: true }] };
    });
    set({ friends });
    const saveRemoved = removedSaver((all) => ({
      ...all,
      [username]: (all[username] ?? []).filter((g) => g.bggId !== bggId),
    }));
    const friend = friends.find((f) => f.username === username);
    await logFailure('Saving a restored friend game', () =>
      Promise.all([
        saveRemoved(),
        friend ? saveFriendCollection(username, friend.games, 'keep') : Promise.resolve(),
      ])
    );
  },

  setAllFriendGamesEnabled: async (username, enabled, ids) => {
    const only = ids ? new Set(ids) : null;
    const friends = get().friends.map((f) => {
      if (f.username !== username) return f;
      return { ...f, games: f.games.map((g) => (!only || only.has(g.bggId) ? { ...g, enabled } : g)) };
    });
    set({ friends });
    const friend = friends.find((f) => f.username === username);
    if (friend) await logFailure(`Saving ${username}'s games`, () => saveFriendCollection(username, friend.games, 'keep'));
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
    if (friend) await logFailure(`Saving ${username}'s games`, () => saveFriendCollection(username, friend.games, 'keep'));
  },

  syncFriend: async (username, force = false) => {
    // After "Delete all my data" this sync neither saves nor shows anything.
    const epoch = dataEpoch();
    const stale = force || (await isFriendCollectionStale(username));
    if (!stale || !isCurrentEpoch(epoch)) return;
    // Already downloading this friend: that download is as fresh as a new one
    // (unless it started before a delete: that one saves nothing, so never join it).
    const running = friendSyncs.get(username);
    if (running && isCurrentEpoch(running.epoch)) return running.promise;
    const entry = { promise: downloadFriend(username, epoch), epoch };
    friendSyncs.set(username, entry);
    try {
      await entry.promise;
    } finally {
      if (friendSyncs.get(username) === entry) friendSyncs.delete(username);
    }
  },

  syncAllFriends: (force = false) => {
    const epoch = dataEpoch();
    if (syncAllInFlight && isCurrentEpoch(syncAllInFlight.epoch)) {
      if (syncAllInFlight.forced || !force) return syncAllInFlight.promise;
      // A pull to refresh during the background (non-forced) refresh: that run
      // may skip everyone as fresh, so force a run right after it (M23).
      if (!forcedAfterInFlight || !isCurrentEpoch(forcedAfterInFlight.epoch)) {
        const after: { promise: Promise<void>; epoch: number } = { promise: Promise.resolve(), epoch };
        after.promise = syncAllInFlight.promise
          .catch(() => undefined)
          .then(() => {
            if (forcedAfterInFlight === after) forcedAfterInFlight = null;
            // Everything was deleted meanwhile: nothing to force.
            if (!isCurrentEpoch(epoch)) return;
            return get().syncAllFriends(true);
          });
        forcedAfterInFlight = after;
      }
      return forcedAfterInFlight.promise;
    }
    const run = async () => {
      let synced = false;
      for (const { username } of get().friends) {
        // Everything was deleted meanwhile: stop.
        if (!isCurrentEpoch(epoch)) return;
        // Skip friends removed meanwhile, and fresh ones without a network call.
        if (!get().friends.some((f) => f.username === username)) continue;
        if (!force && !(await isFriendCollectionStale(username))) continue;
        if (synced) await sleep(FRIEND_SYNC_GAP_MS);
        if (!isCurrentEpoch(epoch)) return;
        synced = true;
        try {
          await get().syncFriend(username, true);
        } catch {
          // fetchStatus is 'error' for this friend; carry on with the rest.
        }
      }
    };
    const entry = { promise: Promise.resolve(), forced: force, epoch };
    entry.promise = run().finally(() => {
      if (syncAllInFlight === entry) syncAllInFlight = null;
    });
    syncAllInFlight = entry;
    return entry.promise;
  },

  refreshStaleFriends: async () => {
    if (syncAllInFlight && isCurrentEpoch(syncAllInFlight.epoch)) return syncAllInFlight.promise;
    if (Date.now() - lastAutoRefresh < AUTO_REFRESH_RETRY_MS) return;
    lastAutoRefresh = Date.now();
    try {
      await get().syncAllFriends();
    } catch {
      // Background refresh: saved collections stay as they are.
    }
  },
}));

/**
 * Reads the saved removed games and puts this run's changes on top. After a
 * failed read, what is in memory stays and nothing is written over the list.
 */
async function readRemovedList(): Promise<void> {
  const { setState: set, getState: get } = useFriendsStore;
  const epoch = dataEpoch();
  const saved = await readRemovedFriendGames();
  // Deleted while reading: don't bring the old data back.
  if (!isCurrentEpoch(epoch) || !saved.complete) return;
  // Read before: memory is newer.
  if (get().removedLoaded) return;
  const waiting = get().unsavedRemoved;
  const removed = waiting.reduce((list, edit) => edit(list), saved.removed);
  // Games removed earlier leave the screen now too.
  const friends = get().friends.map((f) => {
    const gone = new Set((removed[f.username] ?? []).map((g) => g.bggId));
    return gone.size ? { ...f, games: f.games.filter((g) => !gone.has(g.bggId)) } : f;
  });
  set({ friends, removedFriendGames: removed, removedLoaded: true, unsavedRemoved: [] });
  if (waiting.length) await logFailure('Saving removed friend games', () => saveRemovedFriendGames(removed));
}

/**
 * Makes one change to the removed friend games and returns the step that
 * saves it. If the saved list was never read, the change is kept and the list
 * read first; if it still can't be read, nothing is written over it.
 */
function removedSaver(edit: RemovedEdit): () => Promise<void> {
  const { setState: set, getState: get } = useFriendsStore;
  const unread = !get().removedLoaded;
  set({
    removedFriendGames: edit(get().removedFriendGames),
    ...(unread && { unsavedRemoved: [...get().unsavedRemoved, edit] }),
  });
  const removed = get().removedFriendGames;
  return async () => {
    if (!unread) return saveRemovedFriendGames(removed);
    await readRemovedList();
    if (!get().removedLoaded) console.warn("[storage] Not saving removed friend games: the saved ones couldn't be read.");
  };
}

// A friend's download (syncFriend checks staleness and the per-friend guard first).
/** Downloads one friend's games; after "Delete all my data" (a new epoch) it neither saves nor shows anything. */
async function downloadFriend(username: string, epoch: number): Promise<void> {
  const { setState: set, getState: get } = useFriendsStore;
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
    // Deleted meanwhile: don't count this answer for the next user (checkSyncAnswer).
    if (!isCurrentEpoch(epoch)) return;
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
    // their on/off states (H1); an empty expansion list is accepted on the
    // second sync in a row (checkSyncAnswer).
    const partial = checkSyncAnswer(`friend:${username}`, existing, baseItems.length, expansionItems.length);
    if (partial) throw new Error(`${partial} Keeping saved games.`);
    const ids = allItems.map((i) => i.objectid);
    const thingDetails = await fetchThingDetails(ids, undefined, { isCancelled: () => !isCurrentEpoch(epoch) });
    if (!isCurrentEpoch(epoch)) return;

    // Read the user's changes now, after the network calls, so games removed
    // or toggled during the sync are kept.
    if (!get().removedLoaded) await readRemovedList();
    if (!isCurrentEpoch(epoch)) return;
    const current = get().friends.find((f) => f.username === username);
    if (!current) return; // friend was removed while syncing
    const enabledNow = new Map(current.games.map((g) => [g.bggId, g.enabled]));
    const removedIds = new Set((get().removedFriendGames[username] ?? []).map((g) => g.bggId));
    const games = mergeCollectionWithDetails(allItems, thingDetails, 'friend', username, existingMap)
      .filter((g) => !removedIds.has(g.bggId))
      .map((g) => ({ ...g, enabled: enabledNow.get(g.bggId) ?? g.enabled }));

    // A full phone (or a friend too big to keep with the other collections)
    // must not lose the download: the games stay for this run (review M3).
    let notSaved = false;
    try {
      await saveFriendCollection(username, games, hasAllDetails(ids, thingDetails, existingMap));
    } catch (err) {
      if (!isStorageFullError(err)) throw err;
      console.warn(`[storage] ${username}'s games are not kept offline:`, err instanceof Error ? err.message : err);
      notSaved = true;
    }
    if (!isCurrentEpoch(epoch)) return;
    set({
      friends: get().friends.map((f) => {
        if (f.username !== username) return f;
        const { notSaved: _old, ...rest } = f;
        return { ...rest, games, fetchStatus: 'success', lastUpdated: Date.now(), ...(notSaved ? { notSaved } : {}) };
      }),
    });
  } catch (err) {
    if (!isCurrentEpoch(epoch)) return;
    set({
      friends: get().friends.map((f) =>
        f.username === username ? { ...f, fetchStatus: 'error' } : f
      ),
    });
    throw err;
  }
}

// True while the saved friends list could not be read (a storage error, not
// a damaged value: that one is kept in @rfg/friends.corrupt and loads as no
// friends). While it is set the list is never written, so it can't be lost.
let friendsListUnreadable = false;

/** The saved friends list, or null when there is none, it is damaged, or the read failed. */
async function readFriendsList(): Promise<unknown[] | null> {
  const epoch = dataEpoch();
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(FRIENDS_KEY);
  } catch (err) {
    console.warn(`[storage] ${FRIENDS_KEY} could not be read; friends are not saved until it can be:`, err);
    friendsListUnreadable = true;
    return null;
  }
  friendsListUnreadable = false;
  // An unreadable list loads as no friends, and its text is kept in @rfg/friends.corrupt.
  return parseSaved<unknown[]>(FRIENDS_KEY, raw, Array.isArray, epoch);
}

/** Saves the list of usernames; a failed write is logged (the list stays for this run). */
function persistFriendsList(friends: FriendEntry[]): Promise<void> {
  if (friendsListUnreadable) {
    console.warn(`[storage] Not saving the friends list: the saved one couldn't be read.`);
    return Promise.resolve();
  }
  const minimal = friends.map(({ username }) => ({ username }));
  return logFailure('Saving the friends list', () => AsyncStorage.setItem(FRIENDS_KEY, JSON.stringify(minimal)));
}
