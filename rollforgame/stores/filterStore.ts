import { create } from 'zustand';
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

export const useFilterStore = create<FilterStore>((set, get) => ({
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
    const { playerCount, complexityLabels, minTime, maxTime } = get();
    return (
      playerCount !== null ||
      complexityLabels.length < ALL_COMPLEXITY.length ||
      minTime > 0 ||
      maxTime < 240
    );
  },
}));
