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
  type BlacklistInfo,
} from '@/services/cache';

type CollectionStore = {
  games: GameEntry[];
  blacklistedIds: string[];
  blacklistedGames: BlacklistInfo;
  gamePrefs: Record<string, GamePref>;
  fetchStatus: 'idle' | 'loading' | 'success' | 'error' | 'queued';
  errorMessage: string | null;
  lastUpdated: number | null;

  loadFromCache: (username: string) => Promise<void>;
  syncCollection: (username: string, force?: boolean) => Promise<void>;
  toggleGame: (bggId: string) => void;
  removeGame: (bggId: string) => void;
  addGame: (game: GameEntry) => void;
  blacklistGame: (bggId: string) => void;
  unblacklistGame: (bggId: string) => void;
  setGamePref: (bggId: string, pref: GamePref) => void;
  setEnabledForAll: (enabled: boolean) => void;

  getFilteredGames: (opts: {
    playerCount: number | null;
    complexityLabels: ComplexityLabel[];
    minTime: number;
    maxTime: number;
    notRecommendedThreshold: number;
    includeExpansions: boolean;
    includeFriendGames: boolean;
  }) => GameEntry[];
};

export const useCollectionStore = create<CollectionStore>((set, get) => ({
  games: [],
  blacklistedIds: [],
  blacklistedGames: {},
  gamePrefs: {},
  fetchStatus: 'idle',
  errorMessage: null,
  lastUpdated: null,

  loadFromCache: async (username) => {
    const [cached, enabledStates, blacklistedIds, blacklistedGames, gamePrefs, age] = await Promise.all([
      loadCollection(username),
      loadEnabledStates(),
      loadBlacklist(),
      loadBlacklistInfo(),
      loadGamePrefs(),
      getCollectionAge(username),
    ]);

    set({ blacklistedIds, blacklistedGames, gamePrefs });

    if (cached) {
      const blacklistSet = new Set(blacklistedIds);
      const merged = cached
        .filter((g) => !blacklistSet.has(g.bggId))
        .map((g) => ({
          ...g,
          enabled: enabledStates[g.bggId] ?? g.enabled,
        }));
      set({ games: merged, lastUpdated: age ? Date.now() - age : null });
    }
  },

  syncCollection: async (username, force = false) => {
    if (!username) return;

    const stale = force || (await isCollectionStale(username));
    if (!stale) return;

    set({ fetchStatus: 'loading', errorMessage: null });

    try {
      const enabledStates = await loadEnabledStates();
      const existingMap = new Map(get().games.map((g) => [g.bggId, g]));

      const [baseItems, expansionItems] = await Promise.all([
        fetchCollection(username),
        fetchExpansions(username),
      ]);

      const allItems = [...baseItems, ...expansionItems];
      const ids = allItems.map((i) => i.objectid);
      const thingDetails = await fetchThingDetails(ids);

      // Never replace a good collection with an empty one: BGG sometimes
      // answers with an empty list while it is having problems.
      if (allItems.length === 0 && existingMap.size > 0) {
        throw new Error('BGG returned an empty collection. Keeping your saved games.');
      }
      const detailsComplete = hasAllDetails(ids, thingDetails, existingMap);

      const blacklistSet = new Set(get().blacklistedIds);
      const games = mergeCollectionWithDetails(
        allItems,
        thingDetails,
        'own',
        undefined,
        existingMap
      )
        .filter((g) => !blacklistSet.has(g.bggId))
        .map((g) => ({
          ...g,
          enabled: enabledStates[g.bggId] ?? g.enabled,
        }));

      await saveCollection(username, games, detailsComplete);
      set({ games, fetchStatus: 'success', lastUpdated: Date.now() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      set({ fetchStatus: 'error', errorMessage: message });
    }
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
    set({ games });

    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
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
    set({ games });

    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
  },

  setEnabledForAll: async (enabled) => {
    const games = get().games.map((g) => ({ ...g, enabled }));
    set({ games });
    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
  },

  getFilteredGames: (opts) => filterGames(get().games, get().gamePrefs, opts),
}));
