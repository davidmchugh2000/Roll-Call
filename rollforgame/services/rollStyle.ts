import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSaved } from './safeStorage';
import { dataEpoch } from './dataEpoch';
import type { GameEntry } from '@/types/bgg';
import { daysSincePlayed, type PlayTimes } from '@/services/plays';

/**
 * Roll style (B4): how the Roll button leans. Pure random is the default; the
 * others weight each game in the pool (see nextPick's `weight`), so every game
 * can still come up, just more or less often. The no-repeats session rules
 * stay the same.
 */
export type RollStyle = 'random' | 'unplayed' | 'topRated' | 'notRolled';

export const ROLL_STYLES: { key: RollStyle; label: string; about: string; caption: string | null }[] = [
  { key: 'random', label: 'Pure random', about: 'Every game that matches is equally likely.', caption: null },
  {
    key: 'unplayed',
    label: 'Favor unplayed',
    about: 'Games you haven\'t logged a play of come up most, then the ones played longest ago.',
    caption: 'Favoring unplayed',
  },
  {
    key: 'topRated',
    label: 'Favor top rated',
    about: 'Higher rated games come up more: your BGG rating, else the BGG average.',
    caption: 'Favoring top rated',
  },
  {
    key: 'notRolled',
    label: 'Favor not rolled lately',
    about: 'Games the dice picked recently come up less, for a while.',
    caption: 'Favoring not rolled lately',
  },
];

export const DEFAULT_ROLL_STYLE: RollStyle = 'random';

/** `v` when it is a known style, else Pure random (for settings saved by older versions). */
export function toRollStyle(v: unknown): RollStyle {
  return ROLL_STYLES.some((s) => s.key === v) ? (v as RollStyle) : DEFAULT_ROLL_STYLE;
}

/** The tiny line under the Roll button, or null for Pure random. */
export function rollStyleCaption(style: RollStyle): string | null {
  return ROLL_STYLES.find((s) => s.key === style)?.caption ?? null;
}

/** Days since played count up to this (a year); never played weighs a step more. */
const UNPLAYED_DAYS_CAP = 365;

/**
 * Favor unplayed: 1 for a game played today, growing with the square root of
 * the weeks since (about 3 after a month, 8 after a year), and never played
 * highest of all.
 */
export function unplayedWeight(days: number | null): number {
  const grow = (d: number) => 1 + Math.sqrt(Math.min(Math.max(d, 0), UNPLAYED_DAYS_CAP) / 7);
  return days === null ? grow(UNPLAYED_DAYS_CAP) + 1 : grow(days);
}

/** A rating used when a game has none (about a typical owned game), so it weighs 1. */
const NEUTRAL_RATING = 7;

/** Favor top rated: doubles with each rating point; 7 weighs 1, 8 weighs 2, 9 weighs 4, 6 weighs 0.5. */
export function ratingWeight(rating: number | undefined): number {
  const r = rating === undefined || !Number.isFinite(rating) ? NEUTRAL_RATING : Math.min(10, Math.max(1, rating));
  return Math.pow(2, r - NEUTRAL_RATING);
}

/** Recent roll results kept for "Favor not rolled lately" (newest first). */
export const ROLL_HISTORY_MAX = 30;
export const ROLL_HISTORY_KEY = '@rfg/rollHistory';

/** Favor not rolled lately: 1 when not in the history; the newest roll 0.1, rising back to 1 as it ages out. */
export function notRolledWeight(history: string[], id: string): number {
  const i = history.indexOf(id);
  return i < 0 ? 1 : 0.1 + (0.9 * i) / ROLL_HISTORY_MAX;
}

/** Puts a rolled game first in the history (once), keeping ROLL_HISTORY_MAX. */
export function addToRollHistory(history: string[], id: string): string[] {
  return [id, ...history.filter((x) => x !== id)].slice(0, ROLL_HISTORY_MAX);
}

export type RollStyleContext = {
  plays: PlayTimes;
  /** Your own ratings by game id (from your collection), used for friends' copies too. */
  myRatings: ReadonlyMap<string, number>;
  history: string[];
  now: number;
};

/** The weight function nextPick uses for a style, or undefined for Pure random. */
export function rollWeight(style: RollStyle, ctx: RollStyleContext): ((g: GameEntry) => number) | undefined {
  switch (style) {
    case 'unplayed':
      return (g) => unplayedWeight(daysSincePlayed(ctx.plays, g.bggId, ctx.now));
    case 'topRated':
      return (g) => ratingWeight(ctx.myRatings.get(g.bggId) ?? (g.source === 'friend' ? undefined : g.userRating) ?? g.bggRating);
    case 'notRolled':
      return (g) => notRolledWeight(ctx.history, g.bggId);
    default:
      return undefined;
  }
}

/** Your ratings by id, from your own games. */
export function ratingsOf(games: GameEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of games) if (g.source !== 'friend' && g.userRating !== undefined) out.set(g.bggId, g.userRating);
  return out;
}

/**
 * Reads the saved history. Throws when storage itself can't be read (unlike
 * loadRollHistory), so the store never writes over a history it hasn't seen.
 */
export async function readRollHistory(): Promise<string[]> {
  // The .corrupt copy of a damaged value is not written after a delete that ran during the read.
  const epoch = dataEpoch();
  const raw = await AsyncStorage.getItem(ROLL_HISTORY_KEY);
  const parsed: unknown = (await parseSaved(ROLL_HISTORY_KEY, raw, Array.isArray, epoch)) ?? [];
  return Array.isArray(parsed)
    ? [...new Set(parsed.filter((x): x is string => typeof x === 'string' && !!x))].slice(0, ROLL_HISTORY_MAX)
    : [];
}

/** The saved history, or an empty one when it can't be read. */
export async function loadRollHistory(): Promise<string[]> {
  try {
    return await readRollHistory();
  } catch {
    return [];
  }
}

export async function saveRollHistory(history: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, JSON.stringify(history.slice(0, ROLL_HISTORY_MAX)));
  } catch {
    // A missed save only makes the next run lean a little less.
  }
}
