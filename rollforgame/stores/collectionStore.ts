import { create } from 'zustand';
import type { GameEntry, GamePref, ComplexityLabel } from '@/types/bgg';
import {
  fetchCollection,
  fetchExpansions,
  fetchThingDetails,
  mergeCollectionWithDetails,
} from '@/services/bggApi';
import { complexityLabel, decodeHtml } from '@/services/xmlParser';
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
  saveCustomGames,
  loadCustomGames,
  type BlacklistInfo,
} from '@/services/cache';

type CollectionStore = {
  games: GameEntry[];
  customGames: GameEntry[];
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
  addCustomGame: (game: GameEntry) => Promise<void>;
  removeCustomGame: (bggId: string) => Promise<void>;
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
    mechanismFilter?: string[];
  }) => GameEntry[];
};

export const useCollectionStore = create<CollectionStore>((set, get) => ({
  games: [],
  customGames: [],
  blacklistedIds: [],
  blacklistedGames: {},
  gamePrefs: {},
  fetchStatus: 'idle',
  errorMessage: null,
  lastUpdated: null,

  loadFromCache: async (username) => {
    const [cached, enabledStates, blacklistedIds, blacklistedGames, gamePrefs, age, customGames] = await Promise.all([
      loadCollection(username),
      loadEnabledStates(),
      loadBlacklist(),
      loadBlacklistInfo(),
      loadGamePrefs(),
      getCollectionAge(username),
      loadCustomGames(),
    ]);

    set({ blacklistedIds, blacklistedGames, gamePrefs, customGames });

    if (cached) {
      const blacklistSet = new Set(blacklistedIds);
      const bggGames = cached
        .filter((g) => !blacklistSet.has(g.bggId))
        .map((g) => ({ ...g, title: decodeHtml(g.title), enabled: enabledStates[g.bggId] ?? g.enabled }));
      const customFiltered = customGames.filter((g) => !blacklistSet.has(g.bggId));
      set({ games: [...bggGames, ...customFiltered], lastUpdated: age ? Date.now() - age : null });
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

      await saveCollection(username, games);
      // Re-merge custom games (not affected by BGG sync)
      const customFiltered = get().customGames.filter((g) => !blacklistSet.has(g.bggId));
      set({ games: [...games, ...customFiltered], fetchStatus: 'success', lastUpdated: Date.now() });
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
    const customGames = get().customGames.filter((g) => g.bggId !== bggId);
    set({ games, customGames, blacklistedIds, blacklistedGames });
    await Promise.all([
      saveBlacklist(blacklistedIds),
      saveBlacklistInfo(blacklistedGames),
      saveCustomGames(customGames),
    ]);
    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
  },

  unblacklistGame: async (bggId) => {
    const gameToRestore = get().blacklistedGames[bggId];
    const blacklistedIds = get().blacklistedIds.filter((id) => id !== bggId);
    const blacklistedGames = { ...get().blacklistedGames };
    delete blacklistedGames[bggId];
    const restored = gameToRestore ? { ...gameToRestore, enabled: true } : null;
    const games = restored ? [...get().games, restored] : get().games;
    const customGames = (restored?.source === 'custom')
      ? [...get().customGames, restored]
      : get().customGames;
    set({ blacklistedIds, blacklistedGames, games, customGames });
    const saves: Promise<void>[] = [
      saveBlacklist(blacklistedIds),
      saveBlacklistInfo(blacklistedGames),
    ];
    if (restored?.source === 'custom') saves.push(saveCustomGames(customGames));
    await Promise.all(saves);
    if (restored) {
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

  addCustomGame: async (game) => {
    const customGames = [...get().customGames, game];
    const games = [...get().games, game];
    set({ customGames, games });
    await saveCustomGames(customGames);
    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
  },

  removeCustomGame: async (bggId) => {
    const customGames = get().customGames.filter((g) => g.bggId !== bggId);
    const games = get().games.filter((g) => g.bggId !== bggId);
    set({ customGames, games });
    await saveCustomGames(customGames);
    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
  },

  setEnabledForAll: async (enabled) => {
    const games = get().games.map((g) => ({ ...g, enabled }));
    set({ games });
    const states = Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
    await saveEnabledStates(states);
  },

  getFilteredGames: ({
    playerCount,
    complexityLabels,
    minTime,
    maxTime,
    notRecommendedThreshold,
    includeExpansions,
    includeFriendGames,
    mechanismFilter = [],
  }) => {
    const allGames = get().games;
    return allGames.filter((game) => {
      if (!game.enabled) return false;
      if (!includeFriendGames && game.source === 'friend') return false;

      // Expansions of expansions (e.g. Seafarers 5-6 Player Extension) are never
      // rollable — they only contribute to their parent expansion's player count range.
      if (game.isExpansion) {
        // Expansion-of-expansion or player count extension — never rollable standalone
        const parent = game.parentGameId
          ? allGames.find((g) => g.bggId === game.parentGameId)
          : allGames.find((g) => !g.isExpansion && g.expansionIds.includes(game.bggId)); // reverse lookup
        if (parent?.isExpansion) return false;
        if (parent && game.minPlayers > parent.maxPlayers) return false;
      }

      if (!includeExpansions && game.isExpansion) return false;
      if (mechanismFilter.length > 0 && !game.mechanisms?.some((m) => mechanismFilter.includes(m))) return false;

      const pref = get().gamePrefs[game.bggId];

      // Complexity filter — "Any" (all 5 labels) includes unknown-weight games;
      // a specific selection excludes games with no known weight
      const effectiveWeight = pref?.manualWeight ?? game.averageWeight;
      const isAnyComplexity = complexityLabels.length === 5;
      if (!isAnyComplexity) {
        if (effectiveWeight === 0) return false;
        if (!complexityLabels.includes(complexityLabel(effectiveWeight))) return false;
      }

      const prefPlaytime = pref?.preferredPlaytime ?? null;
      if (prefPlaytime != null) {
        if (minTime > 0 && prefPlaytime < minTime) return false;
        if (maxTime < 240 && prefPlaytime > maxTime) return false;
      } else {
        if (minTime > 0 && game.maxPlaytime > 0 && game.maxPlaytime < minTime) return false;
        if (maxTime < 240 && game.minPlaytime > maxTime) return false;
      }

      if (playerCount !== null) {
        // Migrate old single-value pref to array
        const prefPcs = pref?.preferredPlayerCounts ??
          (pref?.preferredPlayerCount != null ? [pref.preferredPlayerCount] : null);

        if (prefPcs && prefPcs.length > 0) {
          if (!prefPcs.includes(playerCount)) return false;
        } else {
          // Expand range if owned expansions cover more player counts
          const allGames = get().games;
          const ownedExpansions = game.expansionIds
            .map((id) => allGames.find((g) => g.bggId === id))
            .filter((g): g is GameEntry => g != null);
          const effectiveMin = ownedExpansions.length > 0
            ? Math.min(game.minPlayers, ...ownedExpansions.map((e) => e.minPlayers))
            : game.minPlayers;
          const effectiveMax = ownedExpansions.length > 0
            ? Math.max(game.maxPlayers, ...ownedExpansions.map((e) => e.maxPlayers))
            : game.maxPlayers;

          const inRange = effectiveMin <= playerCount && effectiveMax >= playerCount;
          if (!inRange) return false;

          if (game.playerPollData.length > 0) {
            const poll = game.playerPollData.find(
              (p) => p.numPlayers === String(playerCount) || p.numPlayers === `${playerCount}+`
            );
            if (poll) {
              const total = poll.best + poll.recommended + poll.notRecommended;
              if (total >= 10) {
                const notRecPct = (poll.notRecommended / total) * 100;
                if (notRecPct >= notRecommendedThreshold) return false;
              }
            }
          }
        }
      }

      return true;
    });
  },
}));
