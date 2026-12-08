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
  /** Hides the Undo offer, keeping the play. */
  dismissUndo: () => void;
};

// The read in flight, shared by startup and taps made before it lands.
let loading: Promise<void> | null = null;

export const usePlaysStore = create<PlaysState>((set, get) => ({
  plays: {},
  loaded: false,
  loadFailed: false,
  lastLogged: null,

  loadPlays: () => {
    if (get().loaded) return Promise.resolve();
    // One read at a time; taps made meanwhile are merged in when it lands.
    loading ??= (async () => {
      let saved: PlayLog;
      try {
        saved = await readPlays();
      } catch (err) {
        // Not "nothing saved": keep what was tapped in memory, write nothing,
        // and try reading again on the next play (M22).
        console.warn('[plays] could not read the play log; not saving until it can be read:', err);
        set({ loadFailed: true });
        return;
      }
      // A tap made while loading is kept on top of what was saved.
      const now = get().plays;
      let merged = saved;
      for (const [id, entry] of Object.entries(now)) {
        for (const at of entry.recent) if (!saved[id]?.recent.includes(at)) merged = addPlay(merged, id, at);
      }
      set({ plays: merged, loaded: true, loadFailed: false });
      if (merged !== saved) await savePlays(merged);
    })().finally(() => {
      loading = null;
    });
    return loading;
  },

  logPlay: (id, title, at = Date.now()) => {
    // Two taps in the same millisecond would collide in Undo.
    const taken = get().plays[id]?.recent ?? [];
    while (taken.includes(at)) at += 1;
    const plays = addPlay(get().plays, id, at);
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
    const plays = removePlay(get().plays, pending.id, pending.at);
    set({ plays, lastLogged: null });
    if (get().loaded) void savePlays(plays);
  },

  dismissUndo: () => set({ lastLogged: null }),
}));
