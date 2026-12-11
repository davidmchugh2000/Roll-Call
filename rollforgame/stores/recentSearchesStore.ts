import { create } from 'zustand';
import { addRecent, loadRecentSearches, saveRecentSearches } from '@/services/recentSearches';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';

/**
 * Recent searches (Search tab), kept in a store rather than in the screen so
 * "Delete all my data" can reset them: the Search tab stays mounted, and its
 * own copy would otherwise be saved back on the next search.
 */
type RecentSearchesState = {
  recent: string[];
  loaded: boolean;
  /** Reads the saved list once; searches noted before it finishes stay in front. */
  loadRecent: () => Promise<void>;
  /** Notes a search that led to a game. */
  noteSearch: (query: string) => void;
  clearRecent: () => void;
};

export const useRecentSearchesStore = create<RecentSearchesState>((set, get) => ({
  recent: [],
  loaded: false,

  loadRecent: async () => {
    if (get().loaded) return;
    const epoch = dataEpoch();
    const saved = await loadRecentSearches();
    // Deleted while loading: keep the fresh start.
    if (!isCurrentEpoch(epoch) || get().loaded) return;
    const now = get().recent;
    const merged = now.reduceRight((acc, q) => addRecent(acc, q), saved);
    set({ recent: merged, loaded: true });
    if (now.length) await saveRecentSearches(merged);
  },

  noteSearch: (query) => {
    const recent = addRecent(get().recent, query);
    if (recent === get().recent) return;
    set({ recent });
    // Never write over the saved list before it is read: loading merges this in and saves.
    if (get().loaded) void saveRecentSearches(recent);
    else void get().loadRecent();
  },

  clearRecent: () => {
    set({ recent: [], loaded: true });
    void saveRecentSearches([]);
  },
}));
