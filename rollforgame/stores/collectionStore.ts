import { create } from 'zustand';
import type { GameEntry, GamePref } from '@/types/bgg';
import {
  fetchCollection,
  fetchExpansions,
  fetchThingDetails,
  mergeCollectionWithDetails,
  hasAllDetails,
} from '@/services/bggApi';
import {
  saveCollection,
  loadCollection,
  isStorageFullError,
  isCollectionStale,
  getCollectionAge,
  saveEnabledStates,
  loadEnabledStates,
  saveBlacklist,
  loadBlacklist,
  saveBlacklistInfo,
  loadBlacklistInfo,
  saveGamePrefs,
  loadGamePrefs,
  saveManualAdds,
  saveRemovedIds,
  loadOverlays,
  type BlacklistInfo,
  type ManualAdds,
} from '@/services/cache';
import { buildCollection, checkSyncAnswer, enabledStatesOf } from '@/services/collectionMerge';
import { logFailure } from '@/services/safeStorage';

/**
 * Where a sync is, for friendly progress on first run: asking BGG, BGG
 * answered 202 and is preparing the collection, or fetching game details.
 */
export type SyncProgress =
  | { step: 'collection' }
  | { step: 'queued' }
  | { step: 'details'; done: number; total: number };

type CollectionStore = {
  games: GameEntry[];
  blacklistedIds: string[];
  blacklistedGames: BlacklistInfo;
  gamePrefs: Record<string, GamePref>;
  manualAdds: ManualAdds;
  removedIds: string[];
  /** Username whose collection is on screen. */
  activeUser: string | null;
  fetchStatus: 'idle' | 'loading' | 'success' | 'error' | 'queued';
  errorMessage: string | null;
  lastUpdated: number | null;
  /** Set while a sync runs; null otherwise. */
  syncProgress: SyncProgress | null;

  loadFromCache: (username: string) => Promise<void>;
  syncCollection: (username: string, force?: boolean) => Promise<void>;
  toggleGame: (bggId: string) => Promise<void>;
  removeGame: (bggId: string) => Promise<void>;
  addGame: (game: GameEntry) => Promise<void>;
  /** Adds a game made with the custom game form (source 'custom'). */
  addCustomGame: (game: GameEntry) => Promise<void>;
  /** Deletes a custom game outright (it has no BGG entry to hide). */
  removeCustomGame: (bggId: string) => Promise<void>;
  blacklistGame: (bggId: string) => Promise<void>;
  unblacklistGame: (bggId: string) => Promise<void>;
  setGamePref: (bggId: string, pref: GamePref) => Promise<void>;
  /** Turns games on or off: all of them, or only those with these ids. */
  setEnabledForAll: (enabled: boolean, ids?: string[]) => Promise<void>;

};

// One sync per username at a time. Saving a username in Settings and the
// root layout's [bggUsername] effect both start a sync; the second call now
// joins the first instead of running a full second download.
// A forced sync (Force sync, pull to refresh) that finds a plain one running
// waits for it and then downloads, rather than joining a run that may skip
// the download because the cache looked fresh (review L3).
const inFlight = new Map<string, { promise: Promise<void>; force: boolean }>();
// Bumped whenever a sync puts fresh games on screen, so a slower
// loadFromCache that started earlier cannot replace them with older data.
let syncGeneration = 0;

export const useCollectionStore = create<CollectionStore>((set, get) => {
  async function runSync(username: string, force: boolean): Promise<void> {
    const stale = force || (await isCollectionStale(username));
    if (!stale) return;

    set({ fetchStatus: 'loading', errorMessage: null, syncProgress: { step: 'collection' } });
    const onQueued = () => set({ syncProgress: { step: 'queued' } });

    try {
      // Details we already have, including games the user has hidden.
      const saved = (await loadCollection(username)) ?? [];
      const onScreen = get().activeUser === username ? get().games : [];
      const existingMap = new Map([...saved, ...onScreen].map((g) => [g.bggId, g]));

      const [baseItems, expansionItems] = await Promise.all([
        fetchCollection(username, { onQueued }),
        fetchExpansions(username, { onQueued }),
      ]);

      // Never replace a good collection with an empty or partial one. Base
      // games and expansions are separate requests, and BGG sometimes answers
      // one of them with an empty list while it is having problems (H1).
      const allItems = [...baseItems, ...expansionItems];
      // An empty expansion list is accepted on the second sync in a row (checkSyncAnswer).
      const partial = checkSyncAnswer(`own:${username}`, saved, baseItems.length, expansionItems.length);
      if (partial) throw new Error(`${partial} Keeping your saved games.`);
      const ids = allItems.map((i) => i.objectid);
      set({ syncProgress: { step: 'details', done: 0, total: ids.length } });
      const thingDetails = await fetchThingDetails(ids, (done, total) =>
        set({ syncProgress: { step: 'details', done, total } })
      );

      const detailsComplete = hasAllDetails(ids, thingDetails, existingMap);

      const synced = mergeCollectionWithDetails(allItems, thingDetails, 'own', undefined, existingMap);
      // Save BGG's list as-is; the user's own changes are stored separately
      // and applied on top, so they survive every sync and restart.
      // A full phone keeps the saved copy as it was (the save is atomic, M1)
      // and still shows what was downloaded, with a plain message (M3).
      let storageError: string | null = null;
      try {
        await saveCollection(username, synced, detailsComplete);
      } catch (err) {
        if (!isStorageFullError(err)) throw err;
        console.warn('[storage] Saving the collection failed:', err instanceof Error ? err.message : err);
        storageError = "Your phone's storage for this app is full, so the downloaded games couldn't be saved. They're shown until the app closes.";
      }

      // Read the user's changes now, after the network calls, so toggles,
      // removals and adds made during the sync are kept.
      if (get().activeUser && get().activeUser !== username) {
        set(storageError ? { fetchStatus: 'error', errorMessage: storageError } : { fetchStatus: 'success' });
        return;
      }
      const { blacklistedIds, removedIds, manualAdds } = get();
      const enabledStates = { ...(await loadEnabledStates()), ...enabledStatesOf(get().games) };
      const games = buildCollection(synced, { enabledStates, blacklistedIds, removedIds, manualAdds });
      syncGeneration++;
      if (storageError) set({ games, activeUser: username, fetchStatus: 'error', errorMessage: storageError });
      else set({ games, activeUser: username, fetchStatus: 'success', lastUpdated: Date.now() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      set({ fetchStatus: 'error', errorMessage: message });
    } finally {
      set({ syncProgress: null });
    }
  }

  return {
    games: [],
    blacklistedIds: [],
    blacklistedGames: {},
    gamePrefs: {},
    manualAdds: {},
    removedIds: [],
    activeUser: null,
    fetchStatus: 'idle',
    errorMessage: null,
    lastUpdated: null,
    syncProgress: null,

    loadFromCache: async (username) => {
      const generation = syncGeneration;
      if (get().activeUser !== username) {
        // Switching user: don't leave the previous user's games on screen.
        set({ activeUser: username, games: [], lastUpdated: null });
      }
      const [cached, enabledStates, blacklistedIds, blacklistedGames, gamePrefs, { manualAdds, removedIds }, age] =
        await Promise.all([
          loadCollection(username),
          loadEnabledStates(),
          loadBlacklist(),
          loadBlacklistInfo(),
          loadGamePrefs(),
          // Hand-added and removed games are kept per username (review M2).
          loadOverlays(username),
          getCollectionAge(username),
        ]);

      set({ blacklistedIds, blacklistedGames, gamePrefs, manualAdds, removedIds });
      if (generation !== syncGeneration || get().activeUser !== username) return;
      const games = buildCollection(cached ?? [], { enabledStates, blacklistedIds, removedIds, manualAdds });
      set({ games, lastUpdated: age != null ? Date.now() - age : null });
    },

    syncCollection: (username, force = false) => {
      if (!username) return Promise.resolve();
      const running = inFlight.get(username);
      if (running && (running.force || !force)) return running.promise;
      const run = running
        ? running.promise.catch(() => {}).then(() => runSync(username, true))
        : runSync(username, force);
      const entry = { promise: run, force };
      entry.promise = run.finally(() => {
        if (inFlight.get(username) === entry) inFlight.delete(username);
      });
      inFlight.set(username, entry);
      return entry.promise;
    },

    toggleGame: async (bggId) => {
      const games = get().games.map((g) =>
        g.bggId === bggId ? { ...g, enabled: !g.enabled } : g
      );
      set({ games });

      await logFailure('Saving a game toggle', () => saveEnabledStates(enabledStatesOf(games)));
    },

    removeGame: async (bggId) => {
      const games = get().games.filter((g) => g.bggId !== bggId);
      const removedIds = [...get().removedIds.filter((id) => id !== bggId), bggId];
      const manualAdds = { ...get().manualAdds };
      delete manualAdds[bggId];
      set({ games, removedIds, manualAdds });
      await logFailure('Saving a removed game', () =>
        Promise.all([saveRemovedIds(removedIds, get().activeUser), saveManualAdds(manualAdds, get().activeUser), saveEnabledStates(enabledStatesOf(games))])
      );
    },

    blacklistGame: async (bggId) => {
      const game = get().games.find((g) => g.bggId === bggId);
      const blacklistedIds = [...get().blacklistedIds.filter((id) => id !== bggId), bggId];
      const blacklistedGames = game
        ? { ...get().blacklistedGames, [bggId]: game }
        : get().blacklistedGames;
      const games = get().games.filter((g) => g.bggId !== bggId);
      set({ games, blacklistedIds, blacklistedGames });
      await logFailure('Saving an excluded game', async () => {
        await Promise.all([saveBlacklist(blacklistedIds), saveBlacklistInfo(blacklistedGames)]);
        await saveEnabledStates(enabledStatesOf(games));
      });
    },

    unblacklistGame: async (bggId) => {
      const gameToRestore = get().blacklistedGames[bggId];
      const blacklistedIds = get().blacklistedIds.filter((id) => id !== bggId);
      const blacklistedGames = { ...get().blacklistedGames };
      delete blacklistedGames[bggId];
      const games = gameToRestore
        ? [...get().games.filter((g) => g.bggId !== bggId), { ...gameToRestore, enabled: true }]
        : get().games;
      // A custom game excluded in 1.1 lived only in the excluded list (the
      // migration only copied @rfg/customGames), so restoring it must also
      // store it as a hand-added game, or the next restart or sync deletes it (H3).
      const keepAsAdd = gameToRestore?.source === 'custom' && !get().manualAdds[bggId];
      const manualAdds = keepAsAdd ? { ...get().manualAdds, [bggId]: gameToRestore } : get().manualAdds;
      set({ blacklistedIds, blacklistedGames, games, manualAdds });
      await logFailure('Saving a restored game', async () => {
        // The hand-added copy is written before the excluded entry is dropped.
        if (keepAsAdd) await saveManualAdds(manualAdds, get().activeUser);
        await Promise.all([saveBlacklist(blacklistedIds), saveBlacklistInfo(blacklistedGames)]);
        if (gameToRestore) await saveEnabledStates(enabledStatesOf(games));
      });
    },

    setGamePref: async (bggId, pref) => {
      const gamePrefs = { ...get().gamePrefs, [bggId]: pref };
      set({ gamePrefs });
      await logFailure('Saving game preferences', () => saveGamePrefs(gamePrefs));
    },

    addGame: async (game) => {
      const existing = get().games.find((g) => g.bggId === game.bggId);
      if (existing) return;
      const games = [...get().games, game];
      const removedIds = get().removedIds.filter((id) => id !== game.bggId);
      const manualAdds = { ...get().manualAdds, [game.bggId]: game };
      set({ games, removedIds, manualAdds });
      await logFailure('Saving an added game', () =>
        Promise.all([saveRemovedIds(removedIds, get().activeUser), saveManualAdds(manualAdds, get().activeUser), saveEnabledStates(enabledStatesOf(games))])
      );
    },

    // Custom games are hand-added games: stored in manualAdds so they survive
    // every sync and restart, and covered by the same sync-race handling.
    addCustomGame: async (game) => {
      await get().addGame(game);
    },

    removeCustomGame: async (bggId) => {
      const games = get().games.filter((g) => g.bggId !== bggId);
      const manualAdds = { ...get().manualAdds };
      delete manualAdds[bggId];
      set({ games, manualAdds });
      await logFailure('Deleting a custom game', () =>
        Promise.all([saveManualAdds(manualAdds, get().activeUser), saveEnabledStates(enabledStatesOf(games))])
      );
    },

    setEnabledForAll: async (enabled, ids) => {
      const only = ids ? new Set(ids) : null;
      const games = get().games.map((g) => (only && !only.has(g.bggId) ? g : { ...g, enabled }));
      set({ games });
      await logFailure('Saving game toggles', () => saveEnabledStates(enabledStatesOf(games)));
    },

  };
});
