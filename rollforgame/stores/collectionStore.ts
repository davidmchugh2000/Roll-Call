import { create } from 'zustand';
import type { GameEntry, GamePref, ComplexityLabel } from '@/types/bgg';
import {
  fetchCollection,
  fetchExpansions,
  fetchThingDetails,
  mergeCollectionWithDetails,
  hasAllDetails,
} from '@/services/bggApi';
import { filterGames } from '@/services/rollFilter';
import {
  saveCollection,
  loadCollection,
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
  loadManualAdds,
  saveRemovedIds,
  loadRemovedIds,
  type BlacklistInfo,
  type ManualAdds,
} from '@/services/cache';
import { buildCollection, enabledStatesOf } from '@/services/collectionMerge';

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
  toggleGame: (bggId: string) => void;
  removeGame: (bggId: string) => void;
  addGame: (game: GameEntry) => void;
  /** Adds a game made with the custom game form (source 'custom'). */
  addCustomGame: (game: GameEntry) => Promise<void>;
  /** Deletes a custom game outright (it has no BGG entry to hide). */
  removeCustomGame: (bggId: string) => Promise<void>;
  blacklistGame: (bggId: string) => void;
  unblacklistGame: (bggId: string) => void;
  setGamePref: (bggId: string, pref: GamePref) => void;
  /** Turns games on or off: all of them, or only those with these ids. */
  setEnabledForAll: (enabled: boolean, ids?: string[]) => void;

  getFilteredGames: (opts: {
    playerCount: number | null;
    complexityLabels: ComplexityLabel[];
    minTime: number;
    maxTime: number;
    notRecommendedThreshold: number;
    includeExpansions: boolean;
    includeFriendGames: boolean;
    mechanismFilter?: string[];
  }) => GameEntry[];
};

// One sync per username at a time. Saving a username in Settings and the
// root layout's [bggUsername] effect both start a sync; the second call now
// joins the first instead of running a full second download.
const inFlight = new Map<string, Promise<void>>();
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

      const allItems = [...baseItems, ...expansionItems];
      const ids = allItems.map((i) => i.objectid);
      set({ syncProgress: { step: 'details', done: 0, total: ids.length } });
      const thingDetails = await fetchThingDetails(ids, (done, total) =>
        set({ syncProgress: { step: 'details', done, total } })
      );

      // Never replace a good collection with an empty one: BGG sometimes
      // answers with an empty list while it is having problems.
      if (allItems.length === 0 && saved.length > 0) {
        throw new Error('BGG returned an empty collection. Keeping your saved games.');
      }
      const detailsComplete = hasAllDetails(ids, thingDetails, existingMap);

      const synced = mergeCollectionWithDetails(allItems, thingDetails, 'own', undefined, existingMap);
      // Save BGG's list as-is; the user's own changes are stored separately
      // and applied on top, so they survive every sync and restart.
      await saveCollection(username, synced, detailsComplete);

      // Read the user's changes now, after the network calls, so toggles,
      // removals and adds made during the sync are kept.
      if (get().activeUser && get().activeUser !== username) {
        set({ fetchStatus: 'success' });
        return;
      }
      const { blacklistedIds, removedIds, manualAdds } = get();
      const enabledStates = { ...(await loadEnabledStates()), ...enabledStatesOf(get().games) };
      const games = buildCollection(synced, { enabledStates, blacklistedIds, removedIds, manualAdds });
      syncGeneration++;
      set({ games, activeUser: username, fetchStatus: 'success', lastUpdated: Date.now() });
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
      const [cached, enabledStates, blacklistedIds, blacklistedGames, gamePrefs, manualAdds, removedIds, age] =
        await Promise.all([
          loadCollection(username),
          loadEnabledStates(),
          loadBlacklist(),
          loadBlacklistInfo(),
          loadGamePrefs(),
          loadManualAdds(),
          loadRemovedIds(),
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
      if (running) return running;
      const p = runSync(username, force).finally(() => inFlight.delete(username));
      inFlight.set(username, p);
      return p;
    },

    toggleGame: async (bggId) => {
      const games = get().games.map((g) =>
        g.bggId === bggId ? { ...g, enabled: !g.enabled } : g
      );
      set({ games });

      const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
      await saveEnabledStates(states);
    },

    removeGame: async (bggId) => {
      const games = get().games.filter((g) => g.bggId !== bggId);
      const removedIds = [...get().removedIds.filter((id) => id !== bggId), bggId];
      const manualAdds = { ...get().manualAdds };
      delete manualAdds[bggId];
      set({ games, removedIds, manualAdds });
      await Promise.all([
        saveRemovedIds(removedIds),
        saveManualAdds(manualAdds),
        saveEnabledStates(enabledStatesOf(games)),
      ]);
    },

    blacklistGame: async (bggId) => {
      const game = get().games.find((g) => g.bggId === bggId);
      const blacklistedIds = [...get().blacklistedIds.filter((id) => id !== bggId), bggId];
      const blacklistedGames = game
        ? { ...get().blacklistedGames, [bggId]: game }
        : get().blacklistedGames;
      const games = get().games.filter((g) => g.bggId !== bggId);
      set({ games, blacklistedIds, blacklistedGames });
      await Promise.all([
        saveBlacklist(blacklistedIds),
        saveBlacklistInfo(blacklistedGames),
      ]);
      const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
      await saveEnabledStates(states);
    },

    unblacklistGame: async (bggId) => {
      const gameToRestore = get().blacklistedGames[bggId];
      const blacklistedIds = get().blacklistedIds.filter((id) => id !== bggId);
      const blacklistedGames = { ...get().blacklistedGames };
      delete blacklistedGames[bggId];
      const games = gameToRestore
        ? [...get().games, { ...gameToRestore, enabled: true }]
        : get().games;
      set({ blacklistedIds, blacklistedGames, games });
      await Promise.all([
        saveBlacklist(blacklistedIds),
        saveBlacklistInfo(blacklistedGames),
      ]);
      if (gameToRestore) {
        const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
        await saveEnabledStates(states);
      }
    },

    setGamePref: async (bggId, pref) => {
      const gamePrefs = { ...get().gamePrefs, [bggId]: pref };
      set({ gamePrefs });
      await saveGamePrefs(gamePrefs);
    },

    addGame: async (game) => {
      const existing = get().games.find((g) => g.bggId === game.bggId);
      if (existing) return;
      const games = [...get().games, game];
      const removedIds = get().removedIds.filter((id) => id !== game.bggId);
      const manualAdds = { ...get().manualAdds, [game.bggId]: game };
      set({ games, removedIds, manualAdds });
      await Promise.all([
        saveRemovedIds(removedIds),
        saveManualAdds(manualAdds),
        saveEnabledStates(enabledStatesOf(games)),
      ]);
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
      await Promise.all([saveManualAdds(manualAdds), saveEnabledStates(enabledStatesOf(games))]);
    },

    setEnabledForAll: async (enabled, ids) => {
      const only = ids ? new Set(ids) : null;
      const games = get().games.map((g) => (only && !only.has(g.bggId) ? g : { ...g, enabled }));
      set({ games });
      const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
      await saveEnabledStates(states);
    },

    getFilteredGames: (opts) => filterGames(get().games, get().gamePrefs, opts),
  };
});
