import AsyncStorage from '@react-native-async-storage/async-storage';
import { isPlainObject, parseSaved } from './safeStorage';
import { dataEpoch } from './dataEpoch';

/**
 * The play log (B3): "We played this" taps, kept on the phone only, per game
 * id (a BGG id, or a custom game's id). Small on purpose: a count, the last
 * date and a few recent dates per game, for at most MAX_PLAYED_GAMES games.
 */

export const PLAYS_KEY = '@rfg/plays';
/** Recent play dates kept per game (newest first); the count goes on past it. */
export const MAX_RECENT_PLAYS = 10;
/** Games kept; past this the ones played longest ago are dropped. */
export const MAX_PLAYED_GAMES = 2000;
/** How long "Undo" stays up after a tap. */
export const UNDO_MS = 5000;

export type PlayEntry = {
  count: number;
  /** When it was last played (ms), or null when the only dates were undone. */
  last: number | null;
  /** Recent play times (ms), newest first, at most MAX_RECENT_PLAYS. */
  recent: number[];
};

export type PlayLog = Record<string, PlayEntry>;

/** What sorting, rolling and the summary line need; also made from the phone's and BGG's plays together (services/bggPlays.ts). */
export type PlayTimes = Record<string, Pick<PlayEntry, 'count' | 'last'> & { recent?: number[] }>;

/** The saved shape: versioned so a later change can migrate it. */
type SavedPlays = { v: 1; games: PlayLog };

const isTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** One saved entry made safe, or null when nothing usable is left. */
function cleanEntry(raw: unknown): PlayEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const recent = (Array.isArray(r.recent) ? r.recent.filter(isTime) : []).sort((a, b) => b - a).slice(0, MAX_RECENT_PLAYS);
  const last = isTime(r.last) ? Math.max(r.last, recent[0] ?? 0) : recent[0] ?? null;
  const count = Math.max(typeof r.count === 'number' && Number.isFinite(r.count) ? Math.floor(r.count) : 0, recent.length);
  if (count <= 0) return null;
  return { count, last, recent };
}

/** Parses whatever was saved (any version, or junk) into a play log of at most `max` games. */
export function parsePlays(raw: string | null, max = MAX_PLAYED_GAMES): PlayLog {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  // v1 is { v: 1, games }; a bare map of entries is read too.
  const games =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? 'games' in (parsed as object)
        ? (parsed as { games: unknown }).games
        : parsed
      : null;
  if (!games || typeof games !== 'object' || Array.isArray(games)) return {};
  const out: PlayLog = {};
  for (const [id, entry] of Object.entries(games as Record<string, unknown>)) {
    const clean = id ? cleanEntry(entry) : null;
    if (clean) out[id] = clean;
  }
  return capPlays(out, max);
}

/** Keeps the MAX_PLAYED_GAMES games played most recently. */
export function capPlays(log: PlayLog, max = MAX_PLAYED_GAMES): PlayLog {
  const ids = Object.keys(log);
  if (ids.length <= max) return log;
  const keep = ids.sort((a, b) => (log[b].last ?? 0) - (log[a].last ?? 0)).slice(0, max);
  return Object.fromEntries(keep.map((id) => [id, log[id]]));
}

/** Logs one play of `id` at `at`. */
export function addPlay(log: PlayLog, id: string, at: number): PlayLog {
  const prev = log[id];
  const recent = [at, ...(prev?.recent ?? [])].sort((a, b) => b - a).slice(0, MAX_RECENT_PLAYS);
  const entry: PlayEntry = { count: (prev?.count ?? 0) + 1, last: Math.max(at, prev?.last ?? 0), recent };
  return capPlays({ ...log, [id]: entry });
}

/** Takes back the play of `id` logged at `at` (Undo). Does nothing if there is no such play. */
export function removePlay(log: PlayLog, id: string, at: number): PlayLog {
  const prev = log[id];
  if (!prev) return log;
  const i = prev.recent.indexOf(at);
  if (i < 0) return log;
  const recent = prev.recent.filter((_, j) => j !== i);
  const count = prev.count - 1;
  if (count <= 0) {
    const { [id]: _gone, ...rest } = log;
    return rest;
  }
  // The undone play was the last one: the next most recent date takes over.
  const last = prev.last === at ? recent[0] ?? null : prev.last;
  return { ...log, [id]: { count, last, recent } };
}

/**
 * The time to log for a play on the calendar day of `day`: now when that is
 * today (or later, so never a future play), else shortly after noon, which
 * stays that day in nearby time zones. The minutes are the current ones, so
 * two plays logged for one day differ.
 */
export function playTimeOn(day: Date, now: number): number {
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).getTime();
  if (new Date(now).toDateString() === day.toDateString() || noon > now) return now;
  return noon + (now % 3_600_000);
}

/** Whole calendar days from `then` to `now`, in local time (0 = same day). */
export function daysBetween(then: number, now: number): number {
  const a = new Date(then);
  const b = new Date(now);
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.max(0, Math.round((db - da) / 86400000));
}

/** "today", "yesterday", "12 days ago", "3 months ago", "2 years ago". */
export function daysAgoText(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return years === 1 ? 'a year ago' : `${years} years ago`;
}

/** The game page's quiet line: "Played 3 times · last 12 days ago", "Played once · yesterday", or "Not played yet". */
export function playSummary(entry: PlayTimes[string] | undefined, now: number): string {
  if (!entry || entry.count <= 0) return 'Not played yet';
  const times = entry.count === 1 ? 'once' : entry.count === 2 ? 'twice' : `${entry.count} times`;
  if (!entry.last) return `Played ${times}`;
  return `Played ${times} · ${entry.count === 1 ? '' : 'last '}${daysAgoText(daysBetween(entry.last, now))}`;
}

/**
 * Days since `id` was last played, or null when it never was (or the date is
 * unknown). Used by the "Not played lately" sort and the "Favor unplayed" roll style.
 */
export function daysSincePlayed(log: PlayTimes, id: string, now: number): number | null {
  const last = log[id]?.last;
  return last ? daysBetween(last, now) : null;
}

/**
 * Sort order for "Not played lately": never played first (keeping the input
 * order among them), then the longest since last played.
 */
export function byNotPlayedLately<T>(items: T[], idOf: (t: T) => string, log: PlayTimes): T[] {
  const lastOf = (t: T) => log[idOf(t)]?.last ?? 0;
  return items
    .map((t, i) => ({ t, i, last: lastOf(t) }))
    .sort((a, b) => a.last - b.last || a.i - b.i)
    .map((x) => x.t);
}

/**
 * Reads the saved log. Throws when storage itself can't be read (unlike
 * loadPlays), so the store can tell "nothing saved" from "couldn't read" and
 * never write a new log over one it hasn't seen (M22).
 */
export async function readPlays(): Promise<PlayLog> {
  const epoch = dataEpoch();
  const raw = await AsyncStorage.getItem(PLAYS_KEY);
  // Unreadable text is kept in @rfg/plays.corrupt before the next play is saved
  // over it (not after a "Delete all my data" that ran during the read).
  return (await parseSaved(PLAYS_KEY, raw, isPlainObject, epoch)) ? parsePlays(raw) : {};
}

/** The saved log, or an empty one when it can't be read. */
export async function loadPlays(): Promise<PlayLog> {
  try {
    return await readPlays();
  } catch {
    return {};
  }
}

export async function savePlays(log: PlayLog): Promise<void> {
  const saved: SavedPlays = { v: 1, games: log };
  try {
    await AsyncStorage.setItem(PLAYS_KEY, JSON.stringify(saved));
  } catch {
    // Kept in memory for this run; the next tap tries again.
  }
}
