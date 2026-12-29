import { fetchPlaysPage } from './bggApi';
import { isPlainObject } from './safeStorage';
import { MAX_RECENT_PLAYS, type PlayEntry, type PlayLog, type PlayTimes } from './plays';

/**
 * Plays the user logged on BGG, read (never written) for their own username
 * and kept apart from the phone's play log: they can be downloaded again, so
 * they aren't in a backup copy, and what BGG changes never touches a play
 * logged here. combinePlays adds the two up, counting a play in both once.
 *
 * GUESS: written from BGG's documentation; a real answer was never seen.
 */

export const BGG_PLAYS_KEY = '@rfg/bggPlays';
/** Pages of 100, newest plays first: older plays than these are left out. */
export const MAX_PLAY_PAGES = 100;
const PAGE_SIZE = 100;
/** Days read again each time, so late entries, edits and deletions on BGG arrive. */
export const REREAD_DAYS = 30;

/** A calendar day as a number (days since 1970); 0 when BGG has no date. */
type Day = number;
/** One game's plays: how many on each day, newest first. */
export type PlayDays = [day: Day, quantity: number][];
export type BggPlayGames = Record<string, PlayDays>;

export type BggPlays = {
  /** Whose plays these are (normalizeUsername). */
  user: string;
  /** When BGG was last asked (ms), and last asked for everything. */
  readAt: number;
  fullAt: number;
  games: BggPlayGames;
};

const DAY_MS = 86400000;

/** The calendar day of `at` on this phone. */
export function dayOfTime(at: number): Day {
  const d = new Date(at);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

/** Noon on `day` on this phone (ms). */
export function noonOf(day: Day): number {
  const d = new Date(day * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12).getTime();
}

/** "2026-12-05" as a day; 0 for BGG's "0000-00-00" and anything else that isn't a date. */
export function parseDay(date: string): Day {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(date);
  const day = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS : 0;
  return m && +m[1] >= 1970 && day > 0 ? day : 0;
}

const dayText = (day: Day): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

/** The saved plays, or null when there are none or they are damaged (they are then read from BGG again). */
export function parseBggPlays(raw: string | null): BggPlays | null {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? 'null');
  } catch {
    return null;
  }
  if (!isPlainObject(saved) || saved.v !== 1 || !isPlainObject(saved.games)) return null;
  const { user, readAt, fullAt, games } = saved;
  if (typeof user !== 'string' || typeof readAt !== 'number' || typeof fullAt !== 'number') return null;
  const ok = Object.values(games as object).every(
    (days) => Array.isArray(days) && days.every((d) => Array.isArray(d) && d.length === 2 && d.every(isCount))
  );
  return ok ? { user, readAt, fullAt, games: games as BggPlayGames } : null;
}

export const bggPlaysText = (plays: BggPlays): string => JSON.stringify({ v: 1, ...plays });

/**
 * Asks BGG for `user`'s plays, page by page: all of them, or with `saved`
 * those from REREAD_DAYS before the last time, which replace what was saved
 * for those days. Throws when any page fails, so a part never passes for all.
 */
export async function readBggPlays(
  user: string,
  saved: BggPlays | null,
  now: number,
  isCancelled: () => boolean
): Promise<BggPlays> {
  const from = saved ? dayOfTime(Math.min(saved.readAt, now)) - REREAD_DAYS : 0;
  const counts = new Map<string, Map<Day, number>>();
  const add = (id: string, day: Day, quantity: number) => {
    const days = counts.get(id) ?? new Map<Day, number>();
    counts.set(id, days.set(day, (days.get(day) ?? 0) + quantity));
  };
  for (const [id, days] of Object.entries(saved?.games ?? {})) for (const [day, n] of days) if (day < from) add(id, day, n);

  // A play logged on BGG meanwhile moves the others down, so one can be on two pages.
  const seen = new Set<string>();
  for (let page = 1; page <= MAX_PLAY_PAGES; page++) {
    const { total, plays } = await fetchPlaysPage(user, page, { mindate: saved ? dayText(from) : undefined, isCancelled });
    const fresh = plays.filter((p) => !seen.has(p.id));
    for (const p of fresh) {
      seen.add(p.id);
      const day = parseDay(p.date);
      // An unfinished game doesn't count as played; one left out of win statistics does.
      if (!p.incomplete && p.quantity > 0 && day >= from && /^\d{1,9}$/.test(p.gameId)) add(p.gameId, day, p.quantity);
    }
    if (fresh.length === 0 || plays.length < PAGE_SIZE || (total > 0 && page * PAGE_SIZE >= total)) break;
  }

  const games: BggPlayGames = {};
  for (const [id, days] of counts) games[id] = [...days].sort((a, b) => b[0] - a[0]);
  return { user, readAt: now, fullAt: saved ? saved.fullAt : now, games };
}

/** The day a BGG play counts for, or 0: a date after tomorrow is a typo on BGG. */
const knownDay = (day: Day, today: Day): Day => (day <= today + 1 ? day : 0);

function countByDay(times: number[]): Map<Day, number> {
  const out = new Map<Day, number>();
  for (const t of times) out.set(dayOfTime(t), (out.get(dayOfTime(t)) ?? 0) + 1);
  return out;
}

/**
 * One game's plays from both places. For each day the larger of the two
 * counts is taken, not the sum. The phone keeps only its latest dates and a
 * number for the plays before them; that number is held against BGG's plays
 * from the same time in the same way.
 */
function combineEntry(phone: PlayEntry | undefined, days: PlayDays, today: Day): PlayTimes[string] {
  const own = countByDay(phone?.recent ?? []);
  const undated = Math.max(0, (phone?.count ?? 0) - (phone?.recent.length ?? 0));
  // The days the phone's undated plays can be on.
  const oldUntil = undated > 0 ? Math.min(...own.keys()) : -Infinity;
  const bgg = new Map<Day, number>();
  for (const [d, n] of days) bgg.set(knownDay(d, today), (bgg.get(knownDay(d, today)) ?? 0) + n);

  let count = 0;
  let old = 0;
  let ownOld = undated;
  for (const day of new Set([...own.keys(), ...bgg.keys()])) {
    const most = Math.max(own.get(day) ?? 0, bgg.get(day) ?? 0);
    if (day === 0 || day <= oldUntil) {
      old += most;
      ownOld += own.get(day) ?? 0;
    } else count += most;
  }
  const newest = Math.max(...bgg.keys());
  return {
    count: count + Math.max(old, ownOld),
    last: Math.max(phone?.last ?? 0, newest > 0 ? noonOf(newest) : 0) || null,
  };
}

/** Every game's count and last date from the phone's log and BGG's plays together. */
export function combinePlays(phone: PlayLog, bgg: BggPlayGames, today: Day): PlayTimes {
  const out: PlayTimes = { ...phone };
  for (const [id, days] of Object.entries(bgg)) if (days.length) out[id] = combineEntry(phone[id], days, today);
  return out;
}

export type PlayRow = { at: number; times: number; bgg: boolean };

/** The latest dates for the game page: each play on the phone, and what BGG has beyond those. */
export function playRows(phone: PlayEntry | undefined, days: PlayDays, today: Day): PlayRow[] {
  const own = countByDay(phone?.recent ?? []);
  const extra = days
    .filter(([d]) => knownDay(d, today) > 0)
    .map(([d, n]) => ({ at: noonOf(d), times: n - (own.get(d) ?? 0), bgg: true }))
    .filter((r) => r.times > 0);
  return [...(phone?.recent ?? []).map((at) => ({ at, times: 1, bgg: false })), ...extra]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_RECENT_PLAYS);
}
