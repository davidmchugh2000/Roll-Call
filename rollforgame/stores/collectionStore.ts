import { create } from 'zustand';
import type { GameEntry, GamePref } from '@/types/bgg';
import { fetchCollection, isKnownMissing } from '@/services/unknownUsernames';
import {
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
  readEnabledStates,
  saveBlacklist,
  saveBlacklistInfo,
  saveGamePrefs,
  loadGameChoices,
  saveManualAdds,
  saveRemovedIds,
  loadOverlays,
  releaseOverlays,
  normalizeUsername,
  type BlacklistInfo,
  type GameChoices,
  type ManualAdds,
} from '@/services/cache';
import { buildCollection, checkSyncAnswer, enabledStatesOf } from '@/services/collectionMerge';
import { getCachedCatalogDetails } from '@/services/catalogDetails';
import { collectionEntryFor } from '@/services/ownership';
import { getCatalogGame } from '@/services/search';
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

/** One change to the preferences or exclusions, applied on top of what is saved. */
type ChoiceEdit = (choices: GameChoices) => Partial<GameChoices>;

type CollectionStore = {
  games: GameEntry[];
  /** Games the user hid ("Hide from collection"), and the copies Restore puts back. */
  blacklistedIds: string[];
  blacklistedGames: BlacklistInfo;
  gamePrefs: Record<string, GamePref>;
  manualAdds: ManualAdds;
  /** Games removed with an earlier version's "Remove". Hidden too, and only ids were saved. */
  removedIds: string[];
  /** The BGG collection's copies of the removed games, so they can be named and put back. Not saved. */
  removedGames: Record<string, GameEntry>;
  /** Username whose collection is on screen ('' when none is set). */
  activeUser: string | null;
  /**
   * The username ('' for none) whose saved hand-added and removed games are
   * in memory, or null before they were read. Until they are, a change to
   * them is merged with the saved lists before writing (review M4).
   */
  overlaysFor: string | null;
  /**
   * True once the saved preferences and exclusions were read. Until then
   * nothing is written over them; changes wait in unsavedChoices.
   */
  choicesLoaded: boolean;
  unsavedChoices: ChoiceEdit[];
  /**
   * Set when reading the saved on/off switches failed: nothing is written over
   * them until they are read, and this holds the switches changed meanwhile.
   */
  unsavedToggles: Record<string, boolean> | null;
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
  addGame: (game: GameEntry) => Promise<void>;
  /** Fills in the BGG facts of a game added by hand; its switch and rating stay. */
  updateAddedGame: (bggId: string, facts: GameEntry) => Promise<void>;
  /** Adds a game made with the custom game form (source 'custom'). */
  addCustomGame: (game: GameEntry) => Promise<void>;
  /** Deletes a custom game outright (it has no BGG entry to hide). */
  removeCustomGame: (bggId: string) => Promise<void>;
  blacklistGame: (bggId: string) => Promise<void>;
  unblacklistGame: (bggId: string) => Promise<void>;
  /** Brings back games removed with an earlier version's "Remove" (removedIds). */
  restoreRemovedGames: (bggIds: string[]) => Promise<void>;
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
// Hand-added games being passed on from a username BGG never knew (loadFromCache).
let handover: Promise<void> = Promise.resolve();
/** The username whose hand-added and removed games are on screen ('' when none is set). */
const scopeOf = (activeUser: string | null) => normalizeUsername(activeUser);
/** How long the first sync keeps trying when BGG can't be reached; someone is waiting for it. */
const FIRST_SYNC_GIVE_UP_MS = 12000;
// Bumped by dropSyncs: a sync started before that is stale.
let dropCount = 0;

const copiesOf = (games: GameEntry[], ids: string[]): Record<string, GameEntry> => {
  const wanted = new Set(ids);
  return Object.fromEntries(games.filter((g) => wanted.has(g.bggId)).map((g) => [g.bggId, g]));
};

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
      const switches = await readEnabledStates();
      if (!current()) return;
      const { blacklistedIds, removedIds, manualAdds, unsavedToggles } = get();
      // Switches that weren't read show their defaults on screen: only the
      // ones changed since go on top of what has been read now.
      const onTop = switches.complete && unsavedToggles ? unsavedToggles : enabledStatesOf(get().games);
      const enabledStates = { ...switches.states, ...onTop };
      if (switches.complete) adoptToggles();
      const games = buildCollection(synced, { enabledStates, blacklistedIds, removedIds, manualAdds });
      syncGeneration++;
      set({ removedGames: copiesOf(synced, removedIds) });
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
   * they can't be read, nothing is written over them this time. `restored`
   * are ids just taken off the removed list, so the merge leaves them off.
   */
  async function persistOverlays(what: string, alsoSave?: () => Promise<unknown>, restored: string[] = []): Promise<boolean> {
    let ok = false;
    await logFailure(what, async () => {
      const user = get().activeUser;
      const scope = scopeOf(user);
      if (get().overlaysFor !== scope) {
        await handover;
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
        const removedIds = [...new Set([...saved.removedIds.filter((id) => !mine[id] && !restored.includes(id)), ...myRemoved])];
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

  /** The saved switches are read and on screen: saves the ones changed while they weren't. */
  function adoptToggles(): void {
    const waiting = get().unsavedToggles;
    if (!waiting) return;
    set({ unsavedToggles: null });
    if (Object.keys(waiting).length) void logFailure('Saving game toggles', () => saveEnabledStates(waiting));
  }

  /**
   * Call right after changing switches on screen (`changed`); returns the
   * step that saves them. If reading the saved switches failed, they are read
   * first and put on screen under the changes; if they still can't be, nothing
   * is written and the changes are kept for the next try.
   */
  function togglesSaver(games: GameEntry[], changed: Record<string, boolean>): () => Promise<void> {
    const unread = get().unsavedToggles;
    if (unread) set({ unsavedToggles: { ...unread, ...changed } });
    return async () => {
      if (!unread) return saveEnabledStates(enabledStatesOf(games));
      if (!get().unsavedToggles) return; // read and saved meanwhile
      const epoch = dataEpoch();
      const { states, complete } = await readEnabledStates();
      const waiting = get().unsavedToggles;
      if (!isCurrentEpoch(epoch) || !waiting) return;
      if (!complete) throw new Error('the saved on/off switches could not be read, so they were not written over');
      const all = { ...states, ...waiting };
      const onScreen = get().games.map((g) => ({ ...g, enabled: all[g.bggId] ?? g.enabled }));
      set({ games: onScreen, unsavedToggles: null });
      await saveEnabledStates({ ...waiting, ...enabledStatesOf(onScreen) });
    };
  }

  /** Takes over the preferences and exclusions just read, with the changes made meanwhile on top. */
  function adoptChoices({ complete, ...saved }: GameChoices & { complete: boolean }): GameChoices {
    // Read already (they are the same for every username): memory is newer.
    if (get().choicesLoaded) return get();
    const choices = get().unsavedChoices.reduce<GameChoices>((c, edit) => ({ ...c, ...edit(c) }), saved);
    if (complete) set({ ...choices, choicesLoaded: true, unsavedChoices: [] });
    return choices;
  }

  /**
   * Makes and saves one change to the preferences or exclusions. If the saved
   * ones were never read (the read failed at startup, or a tap before it
   * finished), they are read first and the change goes on top. If they still
   * can't be read, the change is kept for this run and tried again with the
   * next one. `first` runs before saving; if it throws, nothing is saved.
   */
  async function changeChoices(what: string, edit: ChoiceEdit, first?: () => Promise<unknown>): Promise<void> {
    set(edit(get()));
    if (!get().choicesLoaded) set({ unsavedChoices: [...get().unsavedChoices, edit] });
    await logFailure(what, async () => {
      if (!get().choicesLoaded) {
        const epoch = dataEpoch();
        const saved = await loadGameChoices();
        if (!isCurrentEpoch(epoch)) return;
        if (!saved.complete) throw new Error('the saved preferences and exclusions could not be read, so they were not written over');
        // Games excluded earlier leave the screen now too.
        const hidden = new Set(adoptChoices(saved).blacklistedIds);
        set({ games: get().games.filter((g) => !hidden.has(g.bggId)) });
      }
      await first?.();
      await saveChoices();
    });
  }

  async function saveChoices(): Promise<void> {
    const { gamePrefs, blacklistedIds, blacklistedGames } = get();
    await Promise.all([saveGamePrefs(gamePrefs), saveBlacklist(blacklistedIds), saveBlacklistInfo(blacklistedGames)]);
  }

  return {
    games: [],
    blacklistedIds: [],
    blacklistedGames: {},
    gamePrefs: {},
    manualAdds: {},
    removedIds: [],
    removedGames: {},
    activeUser: null,
    overlaysFor: null,
    choicesLoaded: false,
    unsavedChoices: [],
    unsavedToggles: null,
    fetchStatus: 'idle',
    errorMessage: null,
    noSuchUser: false,
    leftUsername: '',
    lastUpdated: null,
    syncProgress: null,

    loadFromCache: async (username) => {
      const generation = syncGeneration;
      const epoch = dataEpoch();
      const previous = get().activeUser;
      if (previous !== username) {
        // Switching user: don't leave the previous user's games on screen.
        set({ activeUser: username, games: [], lastUpdated: null });
      }
      // Reading them again: a change made meanwhile merges with what is saved.
      set({ overlaysFor: null });
      if (previous && scopeOf(previous) !== scopeOf(username) && isKnownMissing(previous)) handover = releaseOverlays(previous);
      await handover;
      // With no username ('') there is no BGG collection, but hand-added and
      // custom games still load (review M4).
      const [cached, switches, choices, overlays, age] =
        await Promise.all([
          username ? loadCollection(username) : null,
          readEnabledStates(),
          loadGameChoices(),
          // Hand-added and removed games are kept per username (review M2).
          loadOverlays(username),
          username ? getCollectionAge(username) : null,
        ]);

      // Deleted while loading: don't bring the old data back into memory.
      if (!isCurrentEpoch(epoch)) return;
      const waiting = !get().choicesLoaded && choices.complete && get().unsavedChoices.length > 0;
      const { blacklistedIds, blacklistedGames, gamePrefs } = adoptChoices(choices);
      if (waiting) void logFailure('Saving game preferences', saveChoices);
      // A change made while this load ran was already merged with the saved
      // lists and written (persistOverlays): keep it.
      const scope = scopeOf(username);
      const sameUser = scopeOf(get().activeUser) === scope;
      const changedMeanwhile = sameUser && get().overlaysFor === scope;
      const { manualAdds, removedIds } = changedMeanwhile ? get() : overlays;
      set({ blacklistedIds, blacklistedGames, gamePrefs, manualAdds, removedIds, removedGames: copiesOf(cached ?? [], removedIds) });
      if (sameUser && !changedMeanwhile && overlays.complete) set({ overlaysFor: scope });
      if (generation !== syncGeneration || get().activeUser !== username) return;
      const enabledStates = { ...switches.states, ...get().unsavedToggles };
      const games = buildCollection(cached ?? [], { enabledStates, blacklistedIds, removedIds, manualAdds });
      if (switches.complete) adoptToggles();
      else set({ unsavedToggles: get().unsavedToggles ?? {} });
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
      const changed = games.filter((g) => g.bggId === bggId);

      await logFailure('Saving a game toggle', togglesSaver(games, enabledStatesOf(changed)));
    },

    blacklistGame: async (bggId) => {
      const game = get().games.find((g) => g.bggId === bggId);
      const games = get().games.filter((g) => g.bggId !== bggId);
      set({ games });
      const saveToggles = togglesSaver(games, {});
      await changeChoices('Saving an excluded game', (c) => ({
        blacklistedIds: [...c.blacklistedIds.filter((id) => id !== bggId), bggId],
        blacklistedGames: game ? { ...c.blacklistedGames, [bggId]: game } : c.blacklistedGames,
      }));
      await logFailure('Saving game toggles', saveToggles);
    },

    unblacklistGame: async (bggId) => {
      const gameToRestore = get().blacklistedGames[bggId];
      const games = gameToRestore
        ? [...get().games.filter((g) => g.bggId !== bggId), { ...gameToRestore, enabled: true }]
        : get().games;
      // A custom game excluded in 1.1 lived only in the excluded list (the
      // migration only copied @rfg/customGames), so restoring it must also
      // store it as a hand-added game, or the next restart or sync deletes it (H3).
      const keepAsAdd = gameToRestore?.source === 'custom' && !get().manualAdds[bggId];
      const manualAdds = keepAsAdd ? { ...get().manualAdds, [bggId]: gameToRestore } : get().manualAdds;
      set({ games, manualAdds });
      const saveToggles = gameToRestore && togglesSaver(games, { [bggId]: true });
      const restore: ChoiceEdit = (c) => {
        const { [bggId]: _restored, ...blacklistedGames } = c.blacklistedGames;
        return { blacklistedIds: c.blacklistedIds.filter((id) => id !== bggId), blacklistedGames };
      };
      await changeChoices('Saving a restored game', restore, async () => {
        // The hand-added copy is written before the excluded entry is dropped.
        if (keepAsAdd && !(await persistOverlays('Saving a restored custom game'))) {
          throw new Error('kept in the excluded list, since it could not be saved as a hand-added game');
        }
      });
      if (saveToggles) await logFailure('Saving game toggles', saveToggles);
    },

    restoreRemovedGames: async (bggIds) => {
      const epoch = dataEpoch();
      // A hand-added game isn't in the BGG collection and lost its copy when
      // it was removed. It is hand-added again, from the details still on the
      // phone or just its name, as "Add to my collection" does.
      const rebuilt = await Promise.all(
        bggIds
          .filter((id) => !get().removedGames[id])
          .map(async (id) => {
            const known = getCatalogGame(id);
            const details = await getCachedCatalogDetails(id);
            return collectionEntryFor(id, { details, name: known?.name, year: known?.year });
          })
      );
      if (!isCurrentEpoch(epoch)) return;
      const back = new Set(bggIds);
      const { removedGames: copies, games: shown } = get();
      const restored = [...bggIds.flatMap((id) => copies[id] ?? []), ...rebuilt]
        .filter((g) => !shown.some((s) => s.bggId === g.bggId))
        .map((g) => ({ ...g, enabled: true }));
      const games = [...shown, ...restored];
      const removedIds = get().removedIds.filter((id) => !back.has(id));
      const manualAdds = { ...get().manualAdds, ...Object.fromEntries(rebuilt.map((g) => [g.bggId, g])) };
      set({ games, removedIds, manualAdds, removedGames: copiesOf(Object.values(copies), removedIds) });
      await persistOverlays('Saving restored games', togglesSaver(games, enabledStatesOf(restored)), bggIds);
    },

    setGamePref: async (bggId, pref) => {
      await changeChoices('Saving game preferences', (c) => ({ gamePrefs: { ...c.gamePrefs, [bggId]: pref } }));
    },

    addGame: async (game) => {
      const existing = get().games.find((g) => g.bggId === game.bggId);
      if (existing) return;
      const games = [...get().games, game];
      const removedIds = get().removedIds.filter((id) => id !== game.bggId);
      const manualAdds = { ...get().manualAdds, [game.bggId]: game };
      set({ games, removedIds, manualAdds });
      await persistOverlays('Saving an added game', togglesSaver(games, enabledStatesOf([game])));
    },

    updateAddedGame: async (bggId, facts) => {
      const added = get().manualAdds[bggId];
      if (!added) return;
      const fill = (g: GameEntry) => ({ ...g, ...facts, expansionIds: g.expansionIds, enabled: g.enabled });
      const manualAdds = { ...get().manualAdds, [bggId]: fill(added) };
      const games = get().games.map((g) => (g.bggId === bggId ? fill(g) : g));
      set({ games, manualAdds });
      await persistOverlays('Saving an added game');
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
      await persistOverlays('Deleting a custom game', togglesSaver(games, {}));
    },

    setEnabledForAll: async (enabled, ids) => {
      const only = ids ? new Set(ids) : null;
      const games = get().games.map((g) => (only && !only.has(g.bggId) ? g : { ...g, enabled }));
      set({ games });
      const changed = only ? games.filter((g) => only.has(g.bggId)) : games;
      await logFailure('Saving game toggles', togglesSaver(games, enabledStatesOf(changed)));
    },

  };
});
