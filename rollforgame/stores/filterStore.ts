import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { reportHydrationErrors, safeAsyncStorage } from '@/services/safeStorage';
import { ALL_COMPLEXITY, MAX_TIME_ANY, OLD_MAX_TIME_ANY, TIME_STEPS, toggleLabel } from '@/services/rollFilter';
import type { ComplexityLabel } from '@/types/bgg';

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
  /** True once Players was picked by hand. Who's playing never changes Players (David: it moved it off Any). */
  playerCountManual: boolean;
  /**
   * "Bring back": roll games the BGG poll leaves out at this player count too.
   * Not saved, and off again once Players changes.
   */
  includePollLeftOut: boolean;
  bringBackPollLeftOut: () => void;
  /** Sets Players by hand; null is Any. */
  setPlayerCount: (count: number | null) => void;
  /**
   * Toggles a person in Who's playing: null is you, else a friend's username.
   * `friendNames` are the current friends, so removed friends drop out.
   * The last person can't be unpicked.
   */
  togglePlaying: (person: string | null, friendNames: string[]) => void;
  /**
   * Drops friends who are no longer in the friends list from Who's playing,
   * leaving Players as it is.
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
  /** Resets the filters but keeps who's playing. */
  clearFilters: () => void;
  /** True when a filter is set, not counting who's playing. */
  hasFiltersToClear: () => boolean;
  hasActiveFilters: () => boolean;
};

const DEFAULT_STATE = {
  playerCount: null as number | null,
  complexityLabels: [...ALL_COMPLEXITY],
  minTime: 0,
  maxTime: MAX_TIME_ANY,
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

/**
 * Saved filters from an older version: before version 2 a longest play time
 * of 240 meant "Any", so it becomes MAX_TIME_ANY instead of "up to 4 hours".
 */
export function migrateFilters(persisted: unknown, version: number): Partial<SavedFilters> {
  const s = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<SavedFilters>;
  if (version < 2 && s.maxTime === OLD_MAX_TIME_ANY) return { ...s, maxTime: MAX_TIME_ANY };
  return s;
}

/** Saved filters, with anything missing or malformed falling back to the default. */
export function restoreFilters(saved: Partial<SavedFilters> | undefined): SavedFilters {
  const s = saved ?? {};
  const labels = isStringArray(s.complexityLabels)
    ? (s.complexityLabels.filter((l) => (ALL_COMPLEXITY as string[]).includes(l)) as ComplexityLabel[])
    : [];
  return {
    // A count Who's playing set (not picked by hand) goes back to Any: Who's playing no longer sets Players.
    playerCount: isNumberOrNull(s.playerCount) && s.playerCountManual !== false ? s.playerCount : DEFAULT_STATE.playerCount,
    complexityLabels: labels.length > 0 ? labels : [...ALL_COMPLEXITY],
    // Only slider stops: the slider can't show any other value, so it would say "Any" while filtering.
    minTime: TIME_STEPS.includes(s.minTime as number) && s.minTime !== MAX_TIME_ANY ? (s.minTime as number) : DEFAULT_STATE.minTime,
    maxTime: TIME_STEPS.includes(s.maxTime as number) && s.maxTime !== 0 ? (s.maxTime as number) : DEFAULT_STATE.maxTime,
    includeExpansions: typeof s.includeExpansions === 'boolean' ? s.includeExpansions : DEFAULT_STATE.includeExpansions,
    mechanismFilter: isStringArray(s.mechanismFilter) ? s.mechanismFilter : [],
    meIsPlaying: typeof s.meIsPlaying === 'boolean' ? s.meIsPlaying : DEFAULT_STATE.meIsPlaying,
    playingFriends: isStringArray(s.playingFriends) ? s.playingFriends : [],
    playerCountManual: typeof s.playerCountManual === 'boolean' ? s.playerCountManual : DEFAULT_STATE.playerCountManual,
  };
}

/**
 * Who's playing after a tap. It picks whose games are rolled and never
 * changes Players, which stays as set (Any by default).
 */
export function afterTogglePlaying(
  state: Pick<SavedFilters, 'meIsPlaying' | 'playingFriends' | 'playerCount' | 'playerCountManual'>,
  person: string | null,
  friendNames: string[]
): Pick<SavedFilters, 'meIsPlaying' | 'playingFriends'> {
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
  return { meIsPlaying, playingFriends };
}

// Remembered between launches (like themeStore); "Reset" on Roll clears them.
export const useFilterStore = create<FilterStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_STATE,
      includePollLeftOut: false,

      bringBackPollLeftOut: () => set({ includePollLeftOut: true }),

      setPlayerCount: (count) => set({ playerCount: count, playerCountManual: count !== null, includePollLeftOut: false }),

      togglePlaying: (person, friendNames) => set(afterTogglePlaying(get(), person, friendNames)),

      keepOnlyFriends: (friendNames) => {
        const s = get();
        const playingFriends = s.playingFriends.filter((n) => friendNames.includes(n));
        if (playingFriends.length === s.playingFriends.length) return;
        set({ meIsPlaying: s.meIsPlaying || playingFriends.length === 0, playingFriends });
      },

      toggleComplexityLabel: (label) => {
        set({ complexityLabels: toggleLabel(get().complexityLabels, label) });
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

      resetFilters: () => set({ ...DEFAULT_STATE, includePollLeftOut: false }),

      clearFilters: () => {
        const { meIsPlaying, playingFriends } = get();
        set({ ...DEFAULT_STATE, includePollLeftOut: false, meIsPlaying, playingFriends });
      },

      hasActiveFilters: () => {
        const { meIsPlaying, playingFriends, hasFiltersToClear } = get();
        return !meIsPlaying || playingFriends.length > 0 || hasFiltersToClear();
      },

      hasFiltersToClear: () => {
        const { playerCount, complexityLabels, minTime, maxTime, includeExpansions, mechanismFilter } = get();
        return (
          playerCount !== null ||
          complexityLabels.length < ALL_COMPLEXITY.length ||
          minTime > 0 ||
          maxTime < MAX_TIME_ANY ||
          includeExpansions !== DEFAULT_STATE.includeExpansions ||
          mechanismFilter.length > 0
        );
      },
    }),
    {
      name: FILTERS_STORAGE_KEY,
      // 2: play time "Any" moved from 240 to MAX_TIME_ANY when 4h and 6h stops came in.
      version: 2,
      migrate: (persisted, version) => migrateFilters(persisted, version),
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
