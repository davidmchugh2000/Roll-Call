import { create } from 'zustand';
import { addToRollHistory, readRollHistory, saveRollHistory } from '@/services/rollStyle';

/** Recent roll results, newest first, for the "Favor not rolled lately" roll style. */
type RollHistoryState = {
  history: string[];
  loaded: boolean;
  loadHistory: () => Promise<void>;
  /** Notes a game the dice (or a Roll 3 vote) landed on. */
  noteRoll: (id: string) => void;
  /**
   * Empties the history in memory, for a "Delete all my data" (call it before
   * removing ROLL_HISTORY_KEY). A load already running is dropped, so it can't
   * save the deleted history back.
   */
  resetHistory: () => void;
};

// Bumped by resetHistory: a load started before it is ignored.
let generation = 0;

export const useRollHistoryStore = create<RollHistoryState>((set, get) => ({
  history: [],
  loaded: false,

  loadHistory: async () => {
    const gen = generation;
    let saved: string[];
    try {
      saved = await readRollHistory();
    } catch (err) {
      // Not "nothing saved": keep rolls in memory, write nothing, and try
      // reading again on the next roll (as plays do, review M22).
      console.warn('[rollHistory] could not read the roll history; not saving until it can be read:', err);
      return;
    }
    if (gen !== generation) return; // reset meanwhile: the saved history is being deleted
    // Rolls made while loading go on top of what was saved.
    let merged = saved;
    for (const id of [...get().history].reverse()) merged = addToRollHistory(merged, id);
    set({ history: merged, loaded: true });
    if (merged !== saved) await saveRollHistory(merged);
  },

  noteRoll: (id) => {
    const history = addToRollHistory(get().history, id);
    set({ history });
    // Never write over the saved history before it is read.
    if (get().loaded) void saveRollHistory(history);
    else void get().loadHistory();
  },

  resetHistory: () => {
    generation++;
    set({ history: [], loaded: true });
  },
}));
