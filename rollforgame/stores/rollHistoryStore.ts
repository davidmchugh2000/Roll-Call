import { create } from 'zustand';
import { addToRollHistory, loadRollHistory, saveRollHistory } from '@/services/rollStyle';

/** Recent roll results, newest first, for the "Favor not rolled lately" roll style. */
type RollHistoryState = {
  history: string[];
  loaded: boolean;
  loadHistory: () => Promise<void>;
  /** Notes a game the dice (or a Roll 3 vote) landed on. */
  noteRoll: (id: string) => void;
};

export const useRollHistoryStore = create<RollHistoryState>((set, get) => ({
  history: [],
  loaded: false,

  loadHistory: async () => {
    const saved = await loadRollHistory();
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
}));
