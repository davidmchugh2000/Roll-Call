import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { reportHydrationErrors, safeAsyncStorage } from '@/services/safeStorage';
import type { ComplexityLabel } from '@/types/bgg';
import { playerCountForPeople } from '@/services/rollFilter';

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
  includeExpansions: boolean;
  mechanismFilter: string[];
  /** Who's playing (Game Night): you, and friends by username. */
  meIsPlaying: boolean;
  playingFriends: string[];
  /** True once Players was picked by hand; then Who's playing leaves it alone. */
  playerCountManual: boolean;
  /** Sets Players by hand. Picking "Any" (null) hands Players back to Who's playing. */
  setPlayerCount: (count: number | null) => void;
  /**
   * Toggles a person in Who's playing: null is you, else a friend's username.
   * `friendNames` are the current friends, so removed friends drop out.
   * The last person can't be unpicked.
   */
  togglePlaying: (person: string | null, friendNames: string[]) => void;
  /**
   * Drops friends who are no longer in the friends list from Who's playing,
   * and re-derives Players unless it was set by hand (review M9).
   */
  keepOnlyFriends: (friendNames: string[]) => void;
  toggleComplexityLabel: (label: ComplexityLabel) => void;
  setAllComplexity: () => void;
  setComplexityLabels: (labels: ComplexityLabel[]) => void;
  setMinTime: (min: number) => void;
  setMaxTime: (max: number) => void;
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
  includeExpansions: false,
  mechanismFilter: [] as string[],
  meIsPlaying: true,
  playingFriends: [] as string[],
  playerCountManual: false,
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
    includeExpansions: typeof s.includeExpansions === 'boolean' ? s.includeExpansions : DEFAULT_STATE.includeExpansions,
    mechanismFilter: isStringArray(s.mechanismFilter) ? s.mechanismFilter : [],
    meIsPlaying: typeof s.meIsPlaying === 'boolean' ? s.meIsPlaying : DEFAULT_STATE.meIsPlaying,
    playingFriends: isStringArray(s.playingFriends) ? s.playingFriends : [],
    playerCountManual: typeof s.playerCountManual === 'boolean' ? s.playerCountManual : DEFAULT_STATE.playerCountManual,
  };
}

/**
 * Who's playing after a tap, and what it does to Players. The rule:
 * picking people sets Players to how many are picked (you included; just
 * you means Any), unless Players was set by hand since. A hand-picked count
 * stays until Players goes back to Any, or Reset.
 */
export function afterTogglePlaying(
  state: Pick<SavedFilters, 'meIsPlaying' | 'playingFriends' | 'playerCount' | 'playerCountManual'>,
  person: string | null,
  friendNames: string[]
): Pick<SavedFilters, 'meIsPlaying' | 'playingFriends' | 'playerCount'> {
  let meIsPlaying = state.meIsPlaying;
  let playingFriends = state.playingFriends.filter((n) => friendNames.includes(n));
  if (person === null) {
    meIsPlaying = !meIsPlaying;
  } else if (playingFriends.includes(person)) {
    playingFriends = playingFriends.filter((n) => n !== person);
  } else if (friendNames.includes(person)) {
    playingFriends = [...playingFriends, person];
  }
  // Keep at least one person picked.
  if (!meIsPlaying && playingFriends.length === 0) {
    meIsPlaying = state.meIsPlaying;
    playingFriends = state.playingFriends.filter((n) => friendNames.includes(n));
    if (!meIsPlaying && playingFriends.length === 0) meIsPlaying = true;
  }
  const who = { meIsPlaying, playingFriends };
  return {
    ...who,
    playerCount: state.playerCountManual ? state.playerCount : playerCountForPeople(who),
  };
}

// Remembered between launches (like themeStore); "Reset" on Roll clears them.
export const useFilterStore = create<FilterStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_STATE,

      setPlayerCount: (count) => set({ playerCount: count, playerCountManual: count !== null }),

      togglePlaying: (person, friendNames) => set(afterTogglePlaying(get(), person, friendNames)),

      keepOnlyFriends: (friendNames) => {
        const s = get();
        const playingFriends = s.playingFriends.filter((n) => friendNames.includes(n));
        if (playingFriends.length === s.playingFriends.length) return;
        const who = { meIsPlaying: s.meIsPlaying || playingFriends.length === 0, playingFriends };
        set({ ...who, playerCount: s.playerCountManual ? s.playerCount : playerCountForPeople(who) });
      },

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

      setIncludeExpansions: (value) => set({ includeExpansions: value }),

      toggleMechanism: (mech) => {
        const current = get().mechanismFilter;
        const next = current.includes(mech) ? current.filter((m) => m !== mech) : [...current, mech];
        set({ mechanismFilter: next });
      },

      clearMechanismFilter: () => set({ mechanismFilter: [] }),

      resetFilters: () => set({ ...DEFAULT_STATE }),

      hasActiveFilters: () => {
        const { playerCount, complexityLabels, minTime, maxTime, includeExpansions, mechanismFilter, meIsPlaying, playingFriends } = get();
        return (
          playerCount !== null ||
          !meIsPlaying ||
          playingFriends.length > 0 ||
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
      storage: createJSONStorage(() => safeAsyncStorage),
      onRehydrateStorage: reportHydrationErrors<FilterStore>(FILTERS_STORAGE_KEY),
      partialize: (s): SavedFilters => ({
        playerCount: s.playerCount,
        complexityLabels: s.complexityLabels,
        minTime: s.minTime,
        maxTime: s.maxTime,
        includeExpansions: s.includeExpansions,
        mechanismFilter: s.mechanismFilter,
        meIsPlaying: s.meIsPlaying,
        playingFriends: s.playingFriends,
        playerCountManual: s.playerCountManual,
      }),
      merge: (persisted, current) => ({
        ...current,
        ...restoreFilters(persisted as Partial<SavedFilters> | undefined),
      }),
    }
  )
);
