import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ComplexityLabel } from '@/types/bgg';

const ALL_COMPLEXITY: ComplexityLabel[] = [
  'Light',
  'Medium Light',
  'Medium',
  'Medium Heavy',
  'Heavy',
];

type FilterStore = {
  playerCount: number | null;
  complexityLabels: ComplexityLabel[];
  minTime: number;
  maxTime: number;
  includeFriendGames: boolean;
  includeExpansions: boolean;
  mechanismFilter: string[];
  setPlayerCount: (count: number | null) => void;
  toggleComplexityLabel: (label: ComplexityLabel) => void;
  setAllComplexity: () => void;
  setComplexityLabels: (labels: ComplexityLabel[]) => void;
  setMinTime: (min: number) => void;
  setMaxTime: (max: number) => void;
  setIncludeFriendGames: (value: boolean) => void;
  setIncludeExpansions: (value: boolean) => void;
  toggleMechanism: (mech: string) => void;
  clearMechanismFilter: () => void;
  resetFilters: () => void;
  hasActiveFilters: () => boolean;
};

const DEFAULT_STATE = {
  playerCount: null as number | null,
  complexityLabels: [...ALL_COMPLEXITY],
  minTime: 0,
  maxTime: 240,
  includeFriendGames: false,
  includeExpansions: false,
  mechanismFilter: [] as string[],
};

type SavedFilters = typeof DEFAULT_STATE;

export const FILTERS_STORAGE_KEY = '@rfg/filters';

const isNumberOrNull = (v: unknown): v is number | null => v === null || typeof v === 'number';
const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Saved filters, with anything missing or malformed falling back to the default. */
function restoreFilters(saved: Partial<SavedFilters> | undefined): SavedFilters {
  const s = saved ?? {};
  const labels = isStringArray(s.complexityLabels)
    ? (s.complexityLabels.filter((l) => (ALL_COMPLEXITY as string[]).includes(l)) as ComplexityLabel[])
    : [];
  return {
    playerCount: isNumberOrNull(s.playerCount) ? s.playerCount : DEFAULT_STATE.playerCount,
    complexityLabels: labels.length > 0 ? labels : [...ALL_COMPLEXITY],
    minTime: typeof s.minTime === 'number' ? s.minTime : DEFAULT_STATE.minTime,
    maxTime: typeof s.maxTime === 'number' ? s.maxTime : DEFAULT_STATE.maxTime,
    includeFriendGames: typeof s.includeFriendGames === 'boolean' ? s.includeFriendGames : DEFAULT_STATE.includeFriendGames,
    includeExpansions: typeof s.includeExpansions === 'boolean' ? s.includeExpansions : DEFAULT_STATE.includeExpansions,
    mechanismFilter: isStringArray(s.mechanismFilter) ? s.mechanismFilter : [],
  };
}

// Remembered between launches (like themeStore); "Reset" on Roll clears them.
export const useFilterStore = create<FilterStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_STATE,

      setPlayerCount: (count) => set({ playerCount: count }),

      toggleComplexityLabel: (label) => {
        const current = get().complexityLabels;
        // If all selected, tap one → select ONLY that one
        if (current.length === ALL_COMPLEXITY.length) {
          set({ complexityLabels: [label] });
          return;
        }
        const next = current.includes(label)
          ? current.filter((l) => l !== label)
          : [...current, label];
        set({ complexityLabels: next.length > 0 ? next : [...ALL_COMPLEXITY] });
      },

      setAllComplexity: () => set({ complexityLabels: [...ALL_COMPLEXITY] }),

      setComplexityLabels: (labels) => set({ complexityLabels: labels }),

      setMinTime: (min) => set({ minTime: min }),

      setMaxTime: (max) => set({ maxTime: max }),

      setIncludeFriendGames: (value) => set({ includeFriendGames: value }),

      setIncludeExpansions: (value) => set({ includeExpansions: value }),

      toggleMechanism: (mech) => {
        const current = get().mechanismFilter;
        const next = current.includes(mech) ? current.filter((m) => m !== mech) : [...current, mech];
        set({ mechanismFilter: next });
      },

      clearMechanismFilter: () => set({ mechanismFilter: [] }),

      resetFilters: () => set({ ...DEFAULT_STATE }),

      hasActiveFilters: () => {
        const { playerCount, complexityLabels, minTime, maxTime, includeExpansions, mechanismFilter } = get();
        return (
          playerCount !== null ||
          complexityLabels.length < ALL_COMPLEXITY.length ||
          minTime > 0 ||
          maxTime < 240 ||
          includeExpansions !== DEFAULT_STATE.includeExpansions ||
          mechanismFilter.length > 0
        );
      },
    }),
    {
      name: FILTERS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s): SavedFilters => ({
        playerCount: s.playerCount,
        complexityLabels: s.complexityLabels,
        minTime: s.minTime,
        maxTime: s.maxTime,
        includeFriendGames: s.includeFriendGames,
        includeExpansions: s.includeExpansions,
        mechanismFilter: s.mechanismFilter,
      }),
      merge: (persisted, current) => ({
        ...current,
        ...restoreFilters(persisted as Partial<SavedFilters> | undefined),
      }),
    }
  )
);
