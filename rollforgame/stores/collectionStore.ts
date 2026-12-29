import { create } from 'zustand';
import type { GameEntry, GamePref } from '@/types/bgg';
import {
  fetchCollection,
  fetchExpansions,
  fetchThingDetails,
  mergeCollectionWithDetails,
  hasAllDetails,
  collectionErrorText,
  isUnknownUserError,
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
  normalizeUsername,
  type BlacklistInfo,
  type ManualAdds,
} from '@/services/cache';
import { buildCollection, checkSyncAnswer, enabledStatesOf } from '@/services/collectionMerge';
import { logFailure } from '@/services/safeStorage';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';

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
  /** Username whose collection is on screen ('' when none is set). */
  activeUser: string | null;
  /**
   * The username ('' for none) whose saved hand-added and removed games are
   * in memory, or null before they were read. Until they are, a change to
   * them is merged with the saved lists before writing (review M4).
   */
  overlaysFor: string | null;
  fetchStatus: 'idle' | 'loading' | 'success' | 'error' | 'queued';
  errorMessage: string | null;
  /** The last sync failed because BGG has no such username. */
  noSuchUser: boolean;
  /** The username just left with "Change username", offered for editing ('' when none). */
  leftUsername: string;
  lastUpdated: number | null;
  /** Set while a sync runs; null otherwise. */
  syncProgress: SyncProgress | null;

  loadFromCache: (username: string) => Promise<void>;
  syncCollection: (username: string, force?: boolean) => Promise<void>;
  /**
   * Drops the syncs running now: they save and show nothing more, and any
   * error goes. Pass the username when it is being changed.
   */
  dropSyncs: (leftUsername?: string) => void;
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
// the download because the cache looked fresh (review L3). A sync from
// before "Delete all my data" (an older data epoch) is never joined.
const inFlight = new Map<string, { promise: Promise<void>; force: boolean; epoch: number }>();
// Bumped whenever a sync puts fresh games on screen, so a slower
// loadFromCache that started earlier cannot replace them with older data.
let syncGeneration = 0;
/** The username whose hand-added and removed games are on screen ('' when none is set). */
const scopeOf = (activeUser: string | null) => normalizeUsername(activeUser);
/** How long the first sync keeps trying when BGG can't be reached; someone is waiting for it. */
const FIRST_SYNC_GIVE_UP_MS = 12000;
// Bumped by dropSyncs: a sync started before that is stale.
let dropCount = 0;

export const useCollectionStore = create<CollectionStore>((set, get) => {
  async function runSync(username: string, force: boolean, epoch: number, drops: number): Promise<void> {
    // After "Delete all my data" (see services/dataEpoch.ts) or dropSyncs
    // this sync is stale: it neither saves nor shows anything.
    const current = () => isCurrentEpoch(epoch) && drops === dropCount;
    const setIfCurrent = (partial: Partial<CollectionStore>) => {
      if (current()) set(partial);
    };
    const stale = force || (await isCollectionStale(username));
    if (!stale || !current()) return;

    setIfCurrent({ fetchStatus: 'loading', errorMessage: null, noSuchUser: false, syncProgress: { step: 'collection' } });
    const onQueued = () => setIfCurrent({ syncProgress: { step: 'queued' } });

    try {
      // Details we already have, including games the user has hidden.
      const saved = (await loadCollection(username)) ?? [];
      const onScreen = get().activeUser === username ? get().games : [];
      const existingMap = new Map([...saved, ...onScreen].map((g) => [g.bggId, g]));

      const options = {
        onQueued,
        isCancelled: () => !current(),
        ...(saved.length === 0 && { giveUpAfterMs: FIRST_SYNC_GIVE_UP_MS }),
      };
      const [baseItems, expansionItems] = await Promise.all([
        fetchCollection(username, options),
        fetchExpansions(username, options),
      ]);

      // Never replace a good collection with an empty or partial one. Base
      // games and expansions are separate requests, and BGG sometimes answers
      // one of them with an empty list while it is having problems (H1).
      const allItems = [...baseItems, ...expansionItems];
      // Deleted meanwhile: don't count this answer for the next user (checkSyncAnswer).
      if (!current()) return;
      // An empty expansion list is accepted on the second sync in a row, and
      // an empty collection on the second forced sync in a row (checkSyncAnswer).
      const partial = checkSyncAnswer(`own:${username}`, saved, baseItems.length, expansionItems.length, force);
      if (partial) throw new Error(`${partial} Keeping your saved games.`);
      const ids = allItems.map((i) => i.objectid);
      if (!current()) return;
      setIfCurrent({ syncProgress: { step: 'details', done: 0, total: ids.length } });
      const thingDetails = await fetchThingDetails(
        ids,
        (done, total) => setIfCurrent({ syncProgress: { step: 'details', done, total } }),
        { isCancelled: () => !current() }
      );
      if (!current()) return;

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
      if (!current()) return;

      // Read the user's changes now, after the network calls, so toggles,
      // removals and adds made during the sync are kept.
      if (get().activeUser && get().activeUser !== username) {
        set(storageError ? { fetchStatus: 'error', errorMessage: storageError } : { fetchStatus: 'success' });
        return;
      }
      const loadedStates = await loadEnabledStates();
      if (!current()) return;
      const { blacklistedIds, removedIds, manualAdds } = get();
      const enabledStates = { ...loadedStates, ...enabledStatesOf(get().games) };
      const games = buildCollection(synced, { enabledStates, blacklistedIds, removedIds, manualAdds });
      syncGeneration++;
      if (storageError) set({ games, activeUser: username, fetchStatus: 'error', errorMessage: storageError });
      else set({ games, activeUser: username, fetchStatus: 'success', lastUpdated: Date.now() });
    } catch (err) {
      setIfCurrent({ fetchStatus: 'error', errorMessage: collectionErrorText(err, username), noSuchUser: isUnknownUserError(err) });
    } finally {
      setIfCurrent({ syncProgress: null });
    }
  }

  /**
   * Writes the hand-added and removed games on screen (and `alsoSave`). If
   * the saved lists were never read for this username (no username set, or
   * a tap before loadFromCache finished), they are read first and merged:
   * this run's changes win, nothing saved earlier is dropped (review M4). If
   * they can't be read, nothing is written over them this time.
   */
  async function persistOverlays(what: string, alsoSave?: () => Promise<unknown>): Promise<boolean> {
    let ok = false;
    await logFailure(what, async () => {
      const user = get().activeUser;
      const scope = scopeOf(user);
      if (get().overlaysFor !== scope) {
        const saved = await loadOverlays(user);
        if (scopeOf(get().activeUser) !== scope) return;
        if (!saved.complete) {
          await alsoSave?.();
          throw new Error('the saved hand-added and removed games could not be read, so they were not written over');
        }
        const { manualAdds: mine, removedIds: myRemoved, games, blacklistedIds } = get();
        const manualAdds = { ...saved.manualAdds };
        for (const id of myRemoved) delete manualAdds[id];
        Object.assign(manualAdds, mine);
        const removedIds = [...new Set([...saved.removedIds.filter((id) => !mine[id]), ...myRemoved])];
        // Saved hand-added games show up now too.
        const onScreen = new Set(games.map((g) => g.bggId));
        const hidden = new Set(blacklistedIds);
        const extra = Object.values(manualAdds).filter((g) => !onScreen.has(g.bggId) && !hidden.has(g.bggId));
        set({ manualAdds, removedIds, games: extra.length ? [...games, ...extra] : games, overlaysFor: scope });
      }
      const { manualAdds, removedIds } = get();
      await Promise.all([saveRemovedIds(removedIds, user), saveManualAdds(manualAdds, user), alsoSave?.()]);
      ok = true;
    });
    return ok;
  }

  return {
    games: [],
    blacklistedIds: [],
    blacklistedGames: {},
    gamePrefs: {},
    manualAdds: {},
    removedIds: [],
    activeUser: null,
    overlaysFor: null,
    fetchStatus: 'idle',
    errorMessage: null,
    noSuchUser: false,
    leftUsername: '',
    lastUpdated: null,
    syncProgress: null,

    loadFromCache: async (username) => {
      const generation = syncGeneration;
      const epoch = dataEpoch();
      if (get().activeUser !== username) {
        // Switching user: don't leave the previous user's games on screen.
        set({ activeUser: username, games: [], lastUpdated: null });
      }
      // Reading them again: a change made meanwhile merges with what is saved.
      set({ overlaysFor: null });
      // With no username ('') there is no BGG collection, but hand-added and
      // custom games still load (review M4).
      const [cached, enabledStates, blacklistedIds, blacklistedGames, gamePrefs, overlays, age] =
        await Promise.all([
          username ? loadCollection(username) : null,
          loadEnabledStates(),
          loadBlacklist(),
          loadBlacklistInfo(),
          loadGamePrefs(),
          // Hand-added and removed games are kept per username (review M2).
          loadOverlays(username),
          username ? getCollectionAge(username) : null,
        ]);

      // Deleted while loading: don't bring the old data back into memory.
      if (!isCurrentEpoch(epoch)) return;
      // A change made while this load ran was already merged with the saved
      // lists and written (persistOverlays): keep it.
      const scope = scopeOf(username);
      const sameUser = scopeOf(get().activeUser) === scope;
      const changedMeanwhile = sameUser && get().overlaysFor === scope;
      const { manualAdds, removedIds } = changedMeanwhile ? get() : overlays;
      set({ blacklistedIds, blacklistedGames, gamePrefs, manualAdds, removedIds });
      if (sameUser && !changedMeanwhile && overlays.complete) set({ overlaysFor: scope });
      if (generation !== syncGeneration || get().activeUser !== username) return;
      const games = buildCollection(cached ?? [], { enabledStates, blacklistedIds, removedIds, manualAdds });
      set({ games, lastUpdated: age != null ? Date.now() - age : null });
    },

    syncCollection: (username, force = false) => {
      if (!username) return Promise.resolve();
      const found = inFlight.get(username);
      const running = found && isCurrentEpoch(found.epoch) ? found : undefined;
      if (running && (running.force || !force)) return running.promise;
      // The epoch is taken now, so a forced sync still waiting for a plain one
      // is dropped too if everything is deleted meanwhile.
      const epoch = dataEpoch();
      const drops = dropCount;
      const run = running
        ? running.promise.catch(() => {}).then(() => runSync(username, true, epoch, drops))
        : runSync(username, force, epoch, drops);
      const entry = { promise: run, force, epoch };
      entry.promise = run.finally(() => {
        if (inFlight.get(username) === entry) inFlight.delete(username);
      });
      inFlight.set(username, entry);
      return entry.promise;
    },

    dropSyncs: (leftUsername = '') => {
      dropCount++;
      inFlight.clear();
      set({ fetchStatus: 'idle', errorMessage: null, noSuchUser: false, syncProgress: null, leftUsername });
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
      await persistOverlays('Saving a removed game', () => saveEnabledStates(enabledStatesOf(games)));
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
        if (keepAsAdd && !(await persistOverlays('Saving a restored custom game'))) {
          throw new Error('kept in the excluded list, since it could not be saved as a hand-added game');
        }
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
      await persistOverlays('Saving an added game', () => saveEnabledStates(enabledStatesOf(games)));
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
      await persistOverlays('Deleting a custom game', () => saveEnabledStates(enabledStatesOf(games)));
    },

    setEnabledForAll: async (enabled, ids) => {
      const only = ids ? new Set(ids) : null;
      const games = get().games.map((g) => (only && !only.has(g.bggId) ? g : { ...g, enabled }));
      set({ games });
      await logFailure('Saving game toggles', () => saveEnabledStates(enabledStatesOf(games)));
    },

  };
});
