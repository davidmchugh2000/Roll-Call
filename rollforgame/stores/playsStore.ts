import { create } from 'zustand';
import { addPlay, loadPlays, removePlay, savePlays, type PlayLog } from '@/services/plays';

/** The play just logged, while its "Undo" is offered. */
export type PendingUndo = { id: string; title: string; at: number };

type PlaysState = {
  plays: PlayLog;
  loaded: boolean;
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

export const usePlaysStore = create<PlaysState>((set, get) => ({
  plays: {},
  loaded: false,
  lastLogged: null,

  loadPlays: async () => {
    const saved = await loadPlays();
    // A tap made while loading is kept on top of what was saved.
    const now = get().plays;
    let merged = saved;
    for (const [id, entry] of Object.entries(now)) {
      for (const at of entry.recent) if (!saved[id]?.recent.includes(at)) merged = addPlay(merged, id, at);
    }
    set({ plays: merged, loaded: true });
    if (merged !== saved) await savePlays(merged);
  },

  logPlay: (id, title, at = Date.now()) => {
    // Two taps in the same millisecond would collide in Undo.
    const taken = get().plays[id]?.recent ?? [];
    while (taken.includes(at)) at += 1;
    const plays = addPlay(get().plays, id, at);
    set({ plays, lastLogged: { id, title, at } });
    // Never write over the saved log before it is read: loading merges this tap in and saves.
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
