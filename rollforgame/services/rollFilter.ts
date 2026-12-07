import type { ComplexityLabel, GameEntry, GamePref } from '@/types/bgg';
import { complexityLabel } from './xmlParser';

/** Number of complexity labels; selecting all of them means "Any". */
export const COMPLEXITY_LABEL_COUNT = 5;

/** Slider ceiling for play time. A max of this value means "Any". */
export const MAX_TIME_ANY = 240;

/** Minimum BGG poll votes before the "Not Recommended" check applies. */
export const MIN_POLL_VOTES = 10;

export type RollFilterOptions = {
  playerCount: number | null;
  complexityLabels: ComplexityLabel[];
  minTime: number;
  maxTime: number;
  /**
   * Exclude a game when this % (or more) of BGG voters rate the chosen player
   * count "Not Recommended". Pass null to skip the poll check entirely.
   */
  notRecommendedThreshold: number | null;
};

/** Resolves per-game preferred player counts, migrating the old single-value pref. */
export function preferredPlayerCounts(pref: GamePref | undefined): number[] | null {
  return (
    pref?.preferredPlayerCounts ??
    (pref?.preferredPlayerCount != null ? [pref.preferredPlayerCount] : null)
  );
}

/**
 * Whether a single game passes the roll filters (complexity, play time,
 * player count). Does not look at enabled / expansion / source flags.
 */
export function gameMatchesFilters(
  game: GameEntry,
  pref: GamePref | undefined,
  opts: RollFilterOptions
): boolean {
  const { playerCount, complexityLabels, minTime, maxTime, notRecommendedThreshold } = opts;

  // Complexity: "Any" (all labels) includes unknown-weight games;
  // a specific selection excludes games with no known weight.
  const effectiveWeight = pref?.manualWeight ?? game.averageWeight;
  const isAnyComplexity = complexityLabels.length === COMPLEXITY_LABEL_COUNT;
  if (!isAnyComplexity) {
    if (effectiveWeight === 0) return false;
    if (!complexityLabels.includes(complexityLabel(effectiveWeight))) return false;
  }

  // Play time: a preferred play time overrides the BGG range.
  const prefPlaytime = pref?.preferredPlaytime ?? null;
  if (prefPlaytime != null) {
    if (minTime > 0 && prefPlaytime < minTime) return false;
    if (maxTime < MAX_TIME_ANY && prefPlaytime > maxTime) return false;
  } else {
    if (minTime > 0 && game.maxPlaytime > 0 && game.maxPlaytime < minTime) return false;
    if (maxTime < MAX_TIME_ANY && game.minPlaytime > maxTime) return false;
  }

  // Player count: preferred counts override the BGG range and poll.
  if (playerCount !== null) {
    const prefPcs = preferredPlayerCounts(pref);
    if (prefPcs && prefPcs.length > 0) {
      if (!prefPcs.includes(playerCount)) return false;
    } else {
      const inRange = game.minPlayers <= playerCount && game.maxPlayers >= playerCount;
      if (!inRange) return false;

      if (notRecommendedThreshold != null && game.playerPollData.length > 0) {
        const poll = game.playerPollData.find(
          (p) => p.numPlayers === String(playerCount) || p.numPlayers === `${playerCount}+`
        );
        if (poll) {
          const total = poll.best + poll.recommended + poll.notRecommended;
          if (total >= MIN_POLL_VOTES) {
            const notRecPct = (poll.notRecommended / total) * 100;
            if (notRecPct >= notRecommendedThreshold) return false;
          }
        }
      }
    }
  }

  return true;
}

export type CollectionFilterOptions = RollFilterOptions & {
  includeExpansions: boolean;
  includeFriendGames: boolean;
};

/** Filters a collection down to the games eligible for a roll. */
export function filterGames(
  games: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  opts: CollectionFilterOptions
): GameEntry[] {
  return games.filter((game) => {
    if (!game.enabled) return false;
    if (!opts.includeExpansions && game.isExpansion) return false;
    if (!opts.includeFriendGames && game.source === 'friend') return false;
    return gameMatchesFilters(game, gamePrefs[game.bggId], opts);
  });
}
