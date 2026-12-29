import { create } from 'zustand';
import { addPlay, readPlays, removePlay, savePlays, type PlayLog } from '@/services/plays';

/** The play just logged, while its "Undo" is offered. */
export type PendingUndo = { id: string; title: string; at: number };

type PlaysState = {
  plays: PlayLog;
  /** True once the saved log has been read; until then nothing is written. */
  loaded: boolean;
  /** The last read failed (a storage error). Plays are kept in memory and the read is retried on the next play. */
  loadFailed: boolean;
  /** The last "We played this", until Undo times out or is used. */
  lastLogged: PendingUndo | null;
  loadPlays: () => Promise<void>;
  /** Logs a play now (or at `at`) and offers Undo for it. Returns the time logged. */
  logPlay: (id: string, title: string, at?: number) => number;
  /** Takes back the play offered for Undo. */
  undoLastPlay: () => void;
  /** Logs `play` for the time `to` instead, and offers Undo for that. */
  movePlay: (play: PendingUndo, to: number) => void;
  /** Removes one logged play of `id`, the one at `at` (a play logged by mistake). */
  removePlayAt: (id: string, at: number) => void;
  /** Hides the Undo offer, keeping the play. */
  dismissUndo: () => void;
  /**
   * Empties the log in memory, for a "Delete all my data" (call it before
   * removing PLAYS_KEY). A read already running is dropped, so it can't save
   * the deleted plays back.
   */
  resetPlays: () => void;
};

// The read in flight, shared by startup and taps made before it lands.
let loading: Promise<void> | null = null;
// Bumped by resetPlays: a read started before it is ignored.
let generation = 0;
// Plays removed before the saved log was read: taken out again once it is, so
// a removed play can't come back with the read (or a retried one).
let removedBeforeLoad: { id: string; at: number }[] = [];
// The log around the last play logged. Undo puts `before` back when nothing
// changed since: a full list of dates drops its oldest one, which can be the
// play just logged for an earlier day, and removePlay can't get that back.
let lastAdded: { id: string; at: number; before: PlayLog; after: PlayLog } | null = null;

function takeBack(plays: PlayLog, id: string, at: number): PlayLog {
  const exact = lastAdded && lastAdded.after === plays && lastAdded.id === id && lastAdded.at === at;
  return exact ? lastAdded!.before : removePlay(plays, id, at);
}

export const usePlaysStore = create<PlaysState>((set, get) => ({
  plays: {},
  loaded: false,
  loadFailed: false,
  lastLogged: null,

  loadPlays: () => {
    if (get().loaded) return Promise.resolve();
    // One read at a time; taps made meanwhile are merged in when it lands.
    loading ??= (async () => {
      const gen = generation;
      let saved: PlayLog;
      try {
        saved = await readPlays();
      } catch (err) {
        // Not "nothing saved": keep what was tapped in memory, write nothing,
        // and try reading again on the next play (M22).
        console.warn('[plays] could not read the play log; not saving until it can be read:', err);
        if (gen === generation) set({ loadFailed: true });
        return;
      }
      if (gen !== generation) return; // reset meanwhile: the saved log is being deleted
      // A tap made while loading is kept on top of what was saved.
      const now = get().plays;
      let merged = saved;
      for (const [id, entry] of Object.entries(now)) {
        for (const at of entry.recent) if (!saved[id]?.recent.includes(at)) merged = addPlay(merged, id, at);
      }
      for (const { id, at } of removedBeforeLoad) merged = removePlay(merged, id, at);
      removedBeforeLoad = [];
      set({ plays: merged, loaded: true, loadFailed: false });
      if (merged !== saved) await savePlays(merged);
    })();
    const run = loading;
    void run.finally(() => {
      if (loading === run) loading = null;
    });
    return run;
  },

  logPlay: (id, title, at = Date.now()) => {
    // Two taps in the same millisecond would collide in Undo.
    const taken = get().plays[id]?.recent ?? [];
    while (taken.includes(at)) at += 1;
    const before = get().plays;
    const plays = addPlay(before, id, at);
    lastAdded = { id, at, before, after: plays };
    set({ plays, lastLogged: { id, title, at } });
    // Never write over the saved log before it is read: loading (or retrying a
    // failed read) merges this tap in and saves.
    if (get().loaded) void savePlays(plays);
    else void get().loadPlays();
    return at;
  },

  undoLastPlay: () => {
    const pending = get().lastLogged;
    if (!pending) return;
    const plays = takeBack(get().plays, pending.id, pending.at);
    set({ plays, lastLogged: null });
    if (get().loaded) void savePlays(plays);
    else removedBeforeLoad.push({ id: pending.id, at: pending.at });
  },

  movePlay: ({ id, title, at }, to) => {
    get().removePlayAt(id, at);
    get().logPlay(id, title, to);
  },

  removePlayAt: (id, at) => {
    const plays = takeBack(get().plays, id, at);
    if (plays === get().plays) return;
    const pending = get().lastLogged;
    set({ plays, lastLogged: pending && pending.id === id && pending.at === at ? null : pending });
    if (get().loaded) void savePlays(plays);
    else {
      removedBeforeLoad.push({ id, at });
      void get().loadPlays();
    }
  },

  dismissUndo: () => set({ lastLogged: null }),

  resetPlays: () => {
    generation++;
    loading = null;
    removedBeforeLoad = [];
    lastAdded = null;
    set({ plays: {}, loaded: true, loadFailed: false, lastLogged: null });
  },
}));
