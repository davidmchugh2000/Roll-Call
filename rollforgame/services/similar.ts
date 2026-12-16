import type { GameEntry, GamePref } from '@/types/bgg';

/**
 * "Roll something similar" on the game page: which games in the roll pool are
 * close to this one, and a random pick among the closest. Offline: it only
 * reads what the collection (and the page's cached details) already hold.
 *
 * A game's closeness is a weighted mix of shared mechanics (Jaccard), weight
 * and play time. BGG categories are not used: collection games don't keep
 * them, only the page's own details do.
 */

/** The game the page shows, reduced to what similarity needs. */
export type SimilarSource = {
  id: string;
  mechanisms: string[];
  /** BGG weight (or the player's own rating); 0 = unknown. */
  weight: number;
  minPlaytime: number;
  maxPlaytime: number;
  /** The base game's id, when this game is an expansion. */
  baseId?: string | null;
  /** Ids of this game's expansions that are known. */
  expansionIds?: string[];
};

/**
 * How much each part counts. A guess: mechanics say most about how a game
 * plays; weight next; length last. Parts the source has no data for are
 * left out and the rest scaled up.
 */
export const SIMILARITY_WEIGHTS = { mechanics: 0.6, weight: 0.25, time: 0.15 } as const;
/** Below this a game isn't "similar" at all (a guess). */
export const MIN_SIMILARITY = 0.4;
/** The pick is random among this many closest games, so it varies. */
export const SIMILAR_TOP_N = 5;
/** A weight gap this big (or more) counts as nothing alike. */
const WEIGHT_SPAN = 1.5;
/** One game this many times longer than the other counts as nothing alike. */
const TIME_RATIO_SPAN = 4;
/** Within this, the reason line says "similar weight". */
const SIMILAR_WEIGHT_GAP = 0.5;
/** Within this ratio, the reason line says "similar length". */
const SIMILAR_TIME_RATIO = 1.5;

/** Whether a game has enough data to look for similar ones. */
export function canFindSimilar(source: Pick<SimilarSource, 'mechanisms' | 'weight'>): boolean {
  return source.mechanisms.length > 0 || source.weight > 0;
}

/** |A ∩ B| / |A ∪ B|; 0 when either is empty. */
export function jaccard(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let shared = 0;
  for (const x of setA) if (setB.has(x)) shared++;
  return shared / (setA.size + setB.size - shared);
}

/** 1 for the same weight, falling to 0 at WEIGHT_SPAN apart. Null when either is unknown. */
export function weightSimilarity(a: number, b: number): number | null {
  if (!(a > 0) || !(b > 0)) return null;
  return Math.max(0, 1 - Math.abs(a - b) / WEIGHT_SPAN);
}

/** A game's usual length: the middle of its range, or whichever end is known. 0 = unknown. */
export function typicalPlaytime(min: number, max: number): number {
  if (min > 0 && max > 0) return (min + max) / 2;
  return Math.max(min, max, 0);
}

/**
 * 1 for the same length, falling to 0 when one is TIME_RATIO_SPAN times the
 * other (on a log scale, so 30 vs 60 min is as close as 2 vs 4 hours).
 * Null when either is unknown.
 */
export function playtimeSimilarity(a: number, b: number): number | null {
  if (!(a > 0) || !(b > 0)) return null;
  return Math.max(0, 1 - Math.abs(Math.log(a / b)) / Math.log(TIME_RATIO_SPAN));
}

/** The game itself, its base game, its expansions and other expansions of its base. */
export function isSameFamily(source: SimilarSource, game: GameEntry): boolean {
  if (game.bggId === source.id) return true;
  if (game.parentGameId === source.id) return true;
  if (source.expansionIds?.includes(game.bggId)) return true;
  if (game.expansionIds?.includes(source.id)) return true;
  if (source.baseId) {
    if (game.bggId === source.baseId) return true;
    if (game.parentGameId === source.baseId) return true;
  }
  return false;
}

const effectiveWeight = (game: GameEntry, prefs?: Record<string, GamePref>) =>
  prefs?.[game.bggId]?.manualWeight ?? game.averageWeight;

/**
 * How close a game is to the source, 0 to 1. Each part the source has data
 * for counts; a candidate missing that data scores 0 on it.
 *
 * Shared mechanics are required when both games have mechanics: if neither
 * is shared the score is 0 (same weight and length alone say nothing about
 * how a game plays). When one side has no mechanics data we can't tell, so
 * it's judged on the remaining parts (a source without mechanics only on
 * weight and time; a candidate without scores 0 on the mechanics part).
 */
export function similarityScore(source: SimilarSource, game: GameEntry, weight: number = game.averageWeight): number {
  let total = 0;
  let max = 0;
  if (source.mechanisms.length > 0) {
    if (game.mechanisms && game.mechanisms.length > 0 && jaccard(source.mechanisms, game.mechanisms) === 0) return 0;
    max += SIMILARITY_WEIGHTS.mechanics;
    total += SIMILARITY_WEIGHTS.mechanics * jaccard(source.mechanisms, game.mechanisms ?? []);
  }
  if (source.weight > 0) {
    max += SIMILARITY_WEIGHTS.weight;
    total += SIMILARITY_WEIGHTS.weight * (weightSimilarity(source.weight, weight) ?? 0);
  }
  const sourceTime = typicalPlaytime(source.minPlaytime, source.maxPlaytime);
  if (sourceTime > 0) {
    max += SIMILARITY_WEIGHTS.time;
    total +=
      SIMILARITY_WEIGHTS.time *
      (playtimeSimilarity(sourceTime, typicalPlaytime(game.minPlaytime, game.maxPlaytime)) ?? 0);
  }
  // Time alone says nothing about how a game plays.
  if (max <= SIMILARITY_WEIGHTS.time) return 0;
  return total / max;
}

export type SimilarMatch = { game: GameEntry; score: number };

/**
 * Pool games close enough to the source, closest first (ties by title).
 * Leaves out the source's own family and games scoring under minScore.
 */
export function rankSimilar(
  source: SimilarSource,
  pool: GameEntry[],
  opts: { minScore?: number; prefs?: Record<string, GamePref> } = {}
): SimilarMatch[] {
  const minScore = opts.minScore ?? MIN_SIMILARITY;
  const seen = new Set<string>();
  const matches: SimilarMatch[] = [];
  for (const game of pool) {
    if (seen.has(game.bggId) || isSameFamily(source, game)) continue;
    seen.add(game.bggId);
    const score = similarityScore(source, game, effectiveWeight(game, opts.prefs));
    if (score >= minScore) matches.push({ game, score });
  }
  return matches.sort((a, b) => b.score - a.score || a.game.title.localeCompare(b.game.title));
}

/** Joins names as "A", "A and B" or "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Why a game was picked, e.g. "Shares Engine Building and Hand Management ·
 * similar weight". Names at most two shared mechanics ("and 3 more").
 */
export function similarReason(source: SimilarSource, game: GameEntry, weight: number = game.averageWeight): string {
  const parts: string[] = [];
  const theirs = new Set(game.mechanisms ?? []);
  const shared = source.mechanisms.filter((m, i) => theirs.has(m) && source.mechanisms.indexOf(m) === i);
  if (shared.length > 0) {
    const named = shared.slice(0, 2);
    const more = shared.length - named.length;
    parts.push(`Shares ${more > 0 ? `${named.join(', ')} and ${more} more` : joinNames(named)}`);
  }
  if (source.weight > 0 && weight > 0 && Math.abs(source.weight - weight) <= SIMILAR_WEIGHT_GAP) {
    parts.push('similar weight');
  }
  const a = typicalPlaytime(source.minPlaytime, source.maxPlaytime);
  const b = typicalPlaytime(game.minPlaytime, game.maxPlaytime);
  if (a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) <= SIMILAR_TIME_RATIO) parts.push('similar length');
  if (parts.length === 0) return 'The closest match in your games';
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export type SimilarPick =
  | { kind: 'pick'; game: GameEntry; reason: string; score: number }
  /** Nothing to roll from once this game and its family are left out. */
  | { kind: 'empty-pool' }
  /** Games to roll from, but none close enough. */
  | { kind: 'none-close' };

/**
 * Picks a similar game at random among the SIMILAR_TOP_N closest, weighted by
 * score squared so closer games come up more often. Games in `avoid` (shown
 * already) are skipped while others are left; once all were shown, any of
 * the top games can come back except the last one shown.
 */
export function pickSimilar(
  source: SimilarSource,
  pool: GameEntry[],
  opts: {
    random?: () => number;
    topN?: number;
    minScore?: number;
    avoid?: string[];
    prefs?: Record<string, GamePref>;
  } = {}
): SimilarPick {
  const random = opts.random ?? Math.random;
  if (!pool.some((g) => !isSameFamily(source, g))) return { kind: 'empty-pool' };
  const top = rankSimilar(source, pool, opts).slice(0, opts.topN ?? SIMILAR_TOP_N);
  if (top.length === 0) return { kind: 'none-close' };

  const avoid = opts.avoid ?? [];
  let candidates = top.filter((m) => !avoid.includes(m.game.bggId));
  if (candidates.length === 0) {
    const last = avoid[avoid.length - 1];
    candidates = top.length > 1 ? top.filter((m) => m.game.bggId !== last) : top;
  }

  const weights = candidates.map((m) => m.score * m.score);
  const sum = weights.reduce((a, b) => a + b, 0);
  let r = Math.min(Math.max(random(), 0), 0.999999) * sum;
  let chosen = candidates[candidates.length - 1];
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r < 0) {
      chosen = candidates[i];
      break;
    }
  }
  const weight = effectiveWeight(chosen.game, opts.prefs);
  return { kind: 'pick', game: chosen.game, score: chosen.score, reason: similarReason(source, chosen.game, weight) };
}
