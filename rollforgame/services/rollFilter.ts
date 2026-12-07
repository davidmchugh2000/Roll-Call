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

export type PlayerRange = { min: number; max: number };

/**
 * Whether a single game passes the roll filters (complexity, play time,
 * player count). Does not look at enabled / expansion / source / mechanism
 * flags. `range` overrides the game's own player range (see effectivePlayerRange).
 */
export function gameMatchesFilters(
  game: GameEntry,
  pref: GamePref | undefined,
  opts: RollFilterOptions,
  range: PlayerRange = { min: game.minPlayers, max: game.maxPlayers }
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
      const inRange = range.min <= playerCount && range.max >= playerCount;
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
  /** Keep only games with at least one of these mechanisms. Empty = any. */
  mechanismFilter?: string[];
};

/** Finds an expansion's parent: by parentGameId, else by a base game listing it in expansionIds. */
export function findParent(
  game: GameEntry,
  byId: Map<string, GameEntry>,
  parentOf: Map<string, GameEntry>
): GameEntry | undefined {
  return game.parentGameId ? byId.get(game.parentGameId) : parentOf.get(game.bggId);
}

/**
 * An expansion that can never be rolled on its own: an expansion of an
 * expansion, or a player count extension (needs more players than its parent
 * supports, e.g. a 5-6 player extension).
 */
export function isNeverRollable(game: GameEntry, parent: GameEntry | undefined): boolean {
  if (!game.isExpansion || !parent) return false;
  return parent.isExpansion || game.minPlayers > parent.maxPlayers;
}

/** A game's player range widened by the owned expansions it lists. */
export function effectivePlayerRange(game: GameEntry, byId: Map<string, GameEntry>): PlayerRange {
  const owned = (game.expansionIds ?? [])
    .map((id) => byId.get(id))
    .filter((g): g is GameEntry => g != null);
  return {
    min: Math.min(game.minPlayers, ...owned.map((e) => e.minPlayers)),
    max: Math.max(game.maxPlayers, ...owned.map((e) => e.maxPlayers)),
  };
}

/** Filters a collection down to the games eligible for a roll. */
export function filterGames(
  games: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  opts: CollectionFilterOptions
): GameEntry[] {
  const byId = new Map(games.map((g) => [g.bggId, g]));
  const parentOf = new Map<string, GameEntry>();
  for (const g of games) {
    if (g.isExpansion) continue;
    for (const id of g.expansionIds ?? []) if (!parentOf.has(id)) parentOf.set(id, g);
  }
  const mechanisms = opts.mechanismFilter ?? [];

  return games.filter((game) => {
    if (!game.enabled) return false;
    if (!opts.includeFriendGames && game.source === 'friend') return false;
    if (isNeverRollable(game, findParent(game, byId, parentOf))) return false;
    if (!opts.includeExpansions && game.isExpansion) return false;
    if (mechanisms.length > 0 && !game.mechanisms?.some((m) => mechanisms.includes(m))) return false;
    return gameMatchesFilters(game, gamePrefs[game.bggId], opts, effectivePlayerRange(game, byId));
  });
}

export type RollPoolOptions = Omit<CollectionFilterOptions, 'includeFriendGames'>;

/**
 * The games a roll picks from: your eligible games plus your enabled friends'
 * eligible games, each game once. Friend games go through the same filters
 * (mechanisms included), except the BGG poll check, and never as expansions.
 * A game you own is decided by your own copy and prefs, so a friend's copy
 * never adds it back (or twice); a game two friends own counts once.
 */
export function buildRollPool(
  ownGames: GameEntry[],
  friendGames: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  opts: RollPoolOptions
): GameEntry[] {
  const pool = filterGames(ownGames, gamePrefs, { ...opts, includeFriendGames: false });
  if (friendGames.length === 0) return pool;

  // Filter each friend's games on their own, so one friend's expansions only
  // widen that friend's base games.
  const byFriend = new Map<string, GameEntry[]>();
  for (const g of friendGames) {
    const key = g.friendUsername ?? '';
    const list = byFriend.get(key);
    if (list) list.push(g);
    else byFriend.set(key, [g]);
  }

  const seen = new Set(ownGames.map((g) => g.bggId));
  const friendOpts: CollectionFilterOptions = {
    ...opts,
    includeFriendGames: true,
    includeExpansions: false,
    notRecommendedThreshold: null,
  };
  for (const games of byFriend.values()) {
    for (const g of filterGames(games, gamePrefs, friendOpts)) {
      if (seen.has(g.bggId)) continue;
      seen.add(g.bggId);
      pool.push(g);
    }
  }
  return pool;
}
