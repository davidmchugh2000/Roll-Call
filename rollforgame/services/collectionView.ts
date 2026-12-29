/**
 * Sorting and filtering the Collection tab (app/(tabs)/collection.tsx). The
 * players, complexity and play time filters are the Roll screen's own, so a
 * game fits here when it would fit a roll.
 */
import { filtersByComplexity } from '@/services/wishlistView';
import {
  ALL_COMPLEXITY,
  MAX_TIME_ANY,
  effectivePlayerRange,
  gameMatchesFilters,
  playerCountMeansAtLeast,
} from '@/services/rollFilter';
import type { ComplexityLabel, GameEntry, GamePref } from '@/types/bgg';

export type CollectionSort = 'name' | 'complexity' | 'players' | 'time' | 'played' | 'rated';

/** Sort chips, in order. `spoken` completes "Sort by" for screen readers. */
export const COLLECTION_SORTS: { key: CollectionSort; label: string; spoken: string }[] = [
  { key: 'name', label: 'A–Z', spoken: 'name' },
  { key: 'complexity', label: 'Complexity', spoken: 'weight' },
  { key: 'players', label: 'Players', spoken: 'players' },
  { key: 'time', label: 'Time', spoken: 'play time' },
  { key: 'played', label: 'Not played lately', spoken: 'not played lately' },
  { key: 'rated', label: 'My rating', spoken: 'your rating' },
];

export type CollectionFilters = {
  /** null is any; 8 means 8 or more, as on Roll. */
  playerCount: number | null;
  complexityLabels: ComplexityLabel[];
  minTime: number;
  maxTime: number;
  /** Games with at least one of these; empty means any. */
  mechanisms: string[];
};

export const NO_COLLECTION_FILTERS: CollectionFilters = {
  playerCount: null,
  complexityLabels: ALL_COMPLEXITY,
  minTime: 0,
  maxTime: MAX_TIME_ANY,
  mechanisms: [],
};

/** How many filters are on, for the number on the button. */
export function collectionFilterCount(f: CollectionFilters): number {
  return [
    f.playerCount !== null,
    filtersByComplexity(f),
    f.minTime > 0 || f.maxTime < MAX_TIME_ANY,
    f.mechanisms.length > 0,
  ].filter(Boolean).length;
}

/**
 * The games of `games` that pass the filters. As on Roll, your own settings
 * for a game come before BGG's, expansions you own widen a game's player
 * count, and the player poll can rule a count out. Switched-off games count.
 */
export function filterCollection(
  games: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  f: CollectionFilters,
  notRecommendedThreshold: number
): GameEntry[] {
  if (collectionFilterCount(f) === 0) return games;
  const byId = new Map(games.map((g) => [g.bggId, g]));
  const opts = { ...f, notRecommendedThreshold, playerCountAtLeast: playerCountMeansAtLeast(f.playerCount, true) };
  return games.filter(
    (g) =>
      (f.mechanisms.length === 0 || !!g.mechanisms?.some((m) => f.mechanisms.includes(m))) &&
      gameMatchesFilters(g, gamePrefs[g.bggId], opts, effectivePlayerRange(g, byId))
  );
}
