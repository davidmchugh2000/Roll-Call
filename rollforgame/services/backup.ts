import type { GameEntry, GamePref, GameSource, PlayerPollEntry } from '@/types/bgg';
import { isThemeChoice, type ThemeChoice } from '@/theme/themes';
import { normalizeUsername, trimDescription } from './cache';
import { isPriceId, parseOwnPrices, type OwnPrices } from './ownPrices';
import { MAX_RECENT_PLAYS, parsePlays, type PlayEntry, type PlayLog } from './plays';
import { ALL_COMPLEXITY } from './rollFilter';
import { isPlainObject } from './safeStorage';
import { complexityLabel } from './xmlParser';

/**
 * The backup file ("Save a copy" in Settings): what the user made in the app,
 * as one JSON file. This is the file's format, the checks on a file someone
 * opens, and how a copy is merged into what is on the phone. Reading and
 * writing the phone's storage is in stores/backup.ts.
 *
 * Not in the file: anything the app can download again (your BGG collection,
 * the plays logged on BGG, friends' collections, prices, caches), the BGG token,
 * friends' own ratings, and the settings in NOT_COPIED.
 *
 * A file is untrusted: only known fields with the right types are taken from
 * it, and it never names a storage key.
 */

/** Marks a file as ours. */
export const BACKUP_APP = 'roll-for-game';
/** Raise it when an older app could misread the file; older apps then refuse it. */
export const BACKUP_VERSION = 1;
/** A real copy is far smaller (about 1 KB for each game added by hand, less for the rest). */
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

/** Something the person is told as it is; nothing technical in the message. */
export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

/** A BGG username's hand-added games and those removed with an earlier version ('' is "no username"). */
export type UserGames = { username: string; added: Record<string, GameEntry>; removedIds: string[] };

export type BackupData = {
  plays: PlayLog;
  ownPrices: OwnPrices;
  gamePrefs: Record<string, GamePref>;
  userGames: UserGames[];
  hiddenIds: string[];
  hiddenGames: Record<string, GameEntry>;
  enabledStates: Record<string, boolean>;
  friends: string[];
  removedFriendGames: { username: string; games: GameEntry[] }[];
  /** The BGG username is one of the settings. */
  settings: Record<string, unknown>;
  theme: ThemeChoice | null;
};

export type Backup = {
  savedAt: number;
  /** "iPhone", "iPad" or "Android phone"; null when unknown. */
  device: string | null;
  data: BackupData;
};

const DEVICES = ['iPhone', 'iPad', 'Android phone'];

/** Settings that let the app send game ids to BoardGamePrices: each phone's own choice, so never in a copy. */
const NOT_COPIED = ['showCollectionWorth', 'showWishlist'];

const isFriends = (g: GameEntry | undefined): boolean => g?.source === 'friend' || !!g?.friendUsername;
const withoutRating = (g: GameEntry): GameEntry => ({ ...g, userRating: undefined });

/**
 * `data` without friends' own ratings. A hand-added game's rating is always a
 * friend's: only adding a friend's game ever saved one. A hidden game's can be
 * either, so none is kept; BGG has your own.
 */
function withoutFriendRatings(data: BackupData): BackupData {
  const strip = (games: Record<string, GameEntry>) => Object.fromEntries(Object.entries(games).map(([id, g]) => [id, withoutRating(g)]));
  return {
    ...data,
    userGames: data.userGames.map((u) => ({ ...u, added: strip(u.added) })),
    hiddenGames: strip(data.hiddenGames),
    removedFriendGames: data.removedFriendGames.map((r) => ({ ...r, games: r.games.map(withoutRating) })),
  };
}

export function backupText({ savedAt, device, data: all }: Backup): string {
  const settings = Object.fromEntries(Object.entries(all.settings).filter(([key]) => !NOT_COPIED.includes(key)));
  // An old username with nothing under it has no reason to be in the file.
  const userGames = all.userGames.filter((u) => Object.keys(u.added).length || u.removedIds.length);
  const data = { ...withoutFriendRatings({ ...all, userGames }), settings };
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, savedAt, device, data });
}

/** "Roll For Game 2026-12-29.json", by the phone's own date. */
export function backupFileName(savedAt: number): string {
  const d = new Date(savedAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return `Roll For Game ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
}

/** "December 29", with the year when it isn't this one, in the phone's locale. */
export function copyDateText(at: number, now: number = Date.now()): string {
  const d = new Date(at);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

// ---------------------------------------------------------------------------
// Checking a file
// ---------------------------------------------------------------------------

export const TOO_BIG = "This file is too big to be a Roll For Game copy. Nothing was changed.";
export const NOT_READABLE = "This file can't be read. It may be damaged, or not a Roll For Game copy. Nothing was changed.";
const NOT_OURS = "This file isn't a Roll For Game copy. Nothing was changed.";
const DAMAGED = "This copy is damaged, so it can't be restored. Nothing was changed.";
const NEWER = 'This copy was saved by a newer version of Roll For Game. Update the app, then try again. Nothing was changed.';

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** The latest time a Date can hold. */
const MAX_TIME = 8.64e15;

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const numberIn = (v: unknown, min: number, max: number): number | undefined =>
  isNumber(v) && v >= min && v <= max ? v : undefined;

/** `value`'s entries whose key is a safe game id. */
const byGameId = (value: unknown): [string, unknown][] =>
  isPlainObject(value) ? Object.entries(value).filter(([id]) => isPriceId(id)) : [];

const gameIds = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((id): id is string => typeof id === 'string' && isPriceId(id)))] : [];

const texts = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0).map((x) => x.slice(0, max)) : [];

/** A username that is safe in a storage key, trimmed; null when it isn't one. */
function cleanUsername(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim();
  if (!name || name.length > 60 || /[/\u0000-\u001f\u007f\ud800-\udfff]/.test(name) || name === '__proto__') return null;
  return name;
}

/** Pictures come from BGG only, so a file can't make the app call another site. */
const picture = (v: unknown): string =>
  typeof v === 'string' && v.length < 500 && /^(https:)?\/\/([\w-]+\.)*(geekdo-images|geekdo-static|boardgamegeek)\.com\//.test(v) ? v : '';

function cleanPoll(v: unknown): PlayerPollEntry[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 100).flatMap((p) => {
    if (!isPlainObject(p) || typeof p.numPlayers !== 'string') return [];
    const votes = (n: unknown) => numberIn(n, 0, 1e7) ?? 0;
    return [{ numPlayers: p.numPlayers.slice(0, 10), best: votes(p.best), recommended: votes(p.recommended), notRecommended: votes(p.notRecommended) }];
  });
}

/** A game from a file, or null when it has no usable id. */
function cleanGame(raw: unknown): GameEntry | null {
  if (!isPlainObject(raw) || typeof raw.bggId !== 'string' || !isPriceId(raw.bggId)) return null;
  const averageWeight = numberIn(raw.averageWeight, 0, 5) ?? 0;
  const game: GameEntry = {
    bggId: raw.bggId,
    title: text(raw.title, 300),
    thumbnail: picture(raw.thumbnail),
    image: picture(raw.image),
    minPlayers: numberIn(raw.minPlayers, 0, 999) ?? 0,
    maxPlayers: numberIn(raw.maxPlayers, 0, 999) ?? 0,
    minPlaytime: numberIn(raw.minPlaytime, 0, 100_000) ?? 0,
    maxPlaytime: numberIn(raw.maxPlaytime, 0, 100_000) ?? 0,
    averageWeight,
    complexityLabel: ALL_COMPLEXITY.find((l) => l === raw.complexityLabel) ?? complexityLabel(averageWeight),
    playerPollData: cleanPoll(raw.playerPollData),
    // Senet is from 3500 BC.
    yearPublished: numberIn(raw.yearPublished, -10_000, 10_000) ?? 0,
    description: trimDescription(text(raw.description, 5000)),
    isExpansion: raw.isExpansion === true,
    expansionIds: gameIds(raw.expansionIds),
    enabled: raw.enabled !== false,
    source: (['own', 'friend', 'custom'] as GameSource[]).find((s) => s === raw.source) ?? 'own',
  };
  if (typeof raw.parentGameId === 'string' && isPriceId(raw.parentGameId)) game.parentGameId = raw.parentGameId;
  if (typeof raw.parentGameTitle === 'string') game.parentGameTitle = text(raw.parentGameTitle, 300);
  if (Array.isArray(raw.mechanisms)) game.mechanisms = texts(raw.mechanisms, 100).slice(0, 200);
  const userRating = numberIn(raw.userRating, 0, 10);
  const bggRating = numberIn(raw.bggRating, 0, 10);
  const bggRatingCount = numberIn(raw.bggRatingCount, 0, 1e8);
  if (userRating !== undefined) game.userRating = userRating;
  if (bggRating !== undefined) game.bggRating = bggRating;
  if (bggRatingCount !== undefined) game.bggRatingCount = bggRatingCount;
  const friend = cleanUsername(raw.friendUsername);
  if (friend) game.friendUsername = friend;
  return game;
}

const cleanGames = (v: unknown): GameEntry[] => (Array.isArray(v) ? v : []).flatMap((g) => cleanGame(g) ?? []);

/** Games kept by id; the id a game is filed under is its own. */
function cleanGameMap(v: unknown): Record<string, GameEntry> {
  return Object.fromEntries(byGameId(v).flatMap(([id, raw]) => {
    const game = cleanGame(raw);
    return game?.bggId === id ? [[id, game]] : [];
  }));
}

/** Preferences from a file; null when none are left. The old single player count becomes the list it is read as. */
function cleanPref(raw: unknown): GamePref | null {
  if (!isPlainObject(raw)) return null;
  const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 999;
  const listed = Array.isArray(raw.preferredPlayerCounts) ? [...new Set(raw.preferredPlayerCounts.filter(isCount))] : [];
  const counts = listed.length ? listed : isCount(raw.preferredPlayerCount) ? [raw.preferredPlayerCount] : null;
  const pref: GamePref = {
    preferredPlayerCounts: counts,
    preferredPlaytime: numberIn(raw.preferredPlaytime, 1, 100_000) ?? null,
    manualWeight: numberIn(raw.manualWeight, 1, 5) ?? null,
  };
  return isPrefSet(pref) ? pref : null;
}

const isPrefSet = (p: GamePref): boolean =>
  !!p.preferredPlayerCounts?.length || p.preferredPlayerCount != null || p.preferredPlaytime != null || p.manualWeight != null;

function cleanPlays(v: unknown): PlayLog {
  const games = Object.fromEntries(byGameId(v).flatMap(([id, raw]) => {
    if (!isPlainObject(raw)) return [];
    const recent = Array.isArray(raw.recent) ? [...new Set(raw.recent.filter((t) => isNumber(t) && t <= MAX_TIME))] : [];
    const last = numberIn(raw.last, 1, MAX_TIME) ?? null;
    return [[id, { count: Math.min(isNumber(raw.count) ? raw.count : 0, 100_000), last, recent }]];
  }));
  // Not capped here, so restoring can refuse too many games instead of dropping some.
  return parsePlays(JSON.stringify({ v: 1, games }), Infinity);
}

/**
 * The settings in a file that this app has (`defaults` holds them all), when
 * they are the right type. The settings store checks the values as it does its own.
 */
function cleanSettings(v: unknown, defaults: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!isPlainObject(v)) return out;
  for (const key of Object.keys(defaults)) {
    if (NOT_COPIED.includes(key) || !Object.prototype.hasOwnProperty.call(v, key)) continue;
    const value = v[key];
    if (typeof value !== typeof defaults[key] || typeof value === 'object') continue;
    if (key === 'bggUsername') {
      // No username in the copy leaves the phone's as it is.
      const name = cleanUsername(value);
      if (name) out[key] = name;
    } else if (key === 'notRecommendedThreshold') {
      // The slider's range.
      if (numberIn(value, 20, 60) !== undefined) out[key] = value;
    } else if (typeof value === 'string' ? value.length <= 100 : typeof value === 'boolean' || isNumber(value)) {
      out[key] = value;
    }
  }
  return out;
}

const SECTIONS: { [K in keyof BackupData]: 'map' | 'list' | 'text' } = {
  plays: 'map',
  ownPrices: 'map',
  gamePrefs: 'map',
  userGames: 'list',
  hiddenIds: 'list',
  hiddenGames: 'map',
  enabledStates: 'map',
  friends: 'list',
  removedFriendGames: 'list',
  settings: 'map',
  theme: 'text',
};

/**
 * Reads the text of a file someone opened. Throws a BackupError saying why
 * when it isn't one of our copies, is damaged, or comes from a newer version.
 * `settingDefaults`: every setting this app has, with its default.
 */
export function parseBackup(fileText: string, settingDefaults: Record<string, unknown>): Backup {
  if (fileText.length > MAX_BACKUP_BYTES) throw new BackupError(TOO_BIG);
  let file: unknown;
  try {
    file = JSON.parse(fileText.replace(/^\ufeff/, ''));
  } catch {
    throw new BackupError(NOT_READABLE);
  }
  if (!isPlainObject(file) || file.app !== BACKUP_APP) throw new BackupError(NOT_OURS);
  const { version, savedAt, device, data } = file;
  if (!Number.isInteger(version) || (version as number) < 1) throw new BackupError(DAMAGED);
  if ((version as number) > BACKUP_VERSION) throw new BackupError(NEWER);
  if (!isPlainObject(data) || !isNumber(savedAt) || savedAt <= 0 || savedAt > MAX_TIME) throw new BackupError(DAMAGED);
  // A part may be missing, but one of the wrong shape means the file was damaged or edited.
  for (const [key, kind] of Object.entries(SECTIONS)) {
    const part = Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined;
    if (part === undefined || (kind === 'text' && part === null)) continue;
    const ok = kind === 'map' ? isPlainObject(part) : kind === 'list' ? Array.isArray(part) : typeof part === 'string';
    if (!ok) throw new BackupError(DAMAGED);
  }

  const hiddenIds = gameIds(data.hiddenIds);
  const hidden = new Set(hiddenIds);
  const userGames: UserGames[] = (Array.isArray(data.userGames) ? data.userGames : []).flatMap((u) => {
    if (!isPlainObject(u)) return [];
    const username = u.username === '' ? '' : cleanUsername(u.username);
    return username === null ? [] : [{ username: normalizeUsername(username), added: cleanGameMap(u.added), removedIds: gameIds(u.removedIds) }];
  });
  const friends: string[] = [];
  for (const raw of Array.isArray(data.friends) ? data.friends : []) {
    const name = cleanUsername(raw);
    if (name && !friends.some((f) => sameName(f, name))) friends.push(name);
  }
  return {
    savedAt,
    device: DEVICES.find((d) => d === device) ?? null,
    data: withoutFriendRatings({
      plays: cleanPlays(data.plays),
      ownPrices: parseOwnPrices(data.ownPrices),
      gamePrefs: Object.fromEntries(byGameId(data.gamePrefs).flatMap(([id, raw]) => {
        const pref = cleanPref(raw);
        return pref ? [[id, pref]] : [];
      })),
      userGames,
      hiddenIds,
      hiddenGames: Object.fromEntries(Object.entries(cleanGameMap(data.hiddenGames)).filter(([id]) => hidden.has(id))),
      enabledStates: Object.fromEntries(byGameId(data.enabledStates).filter((e): e is [string, boolean] => typeof e[1] === 'boolean')),
      friends,
      removedFriendGames: (Array.isArray(data.removedFriendGames) ? data.removedFriendGames : []).flatMap((r) => {
        const username = isPlainObject(r) ? cleanUsername(r.username) : null;
        return username ? [{ username, games: cleanGames((r as Record<string, unknown>).games) }] : [];
      }),
      settings: cleanSettings(data.settings, settingDefaults),
      theme: isThemeChoice(data.theme) ? data.theme : null,
    }),
  };
}

// ---------------------------------------------------------------------------
// What the preview says
// ---------------------------------------------------------------------------

export type BackupCounts = {
  plays: number;
  ownPrices: number;
  gamePrefs: number;
  added: number;
  hidden: number;
  friends: number;
  settings: boolean;
};

export function countBackup(data: BackupData): BackupCounts {
  return {
    plays: Object.values(data.plays).reduce((n, p) => n + p.count, 0),
    ownPrices: Object.keys(data.ownPrices).length,
    gamePrefs: Object.values(data.gamePrefs).filter(isPrefSet).length,
    added: data.userGames.reduce((n, u) => n + Object.keys(u.added).length, 0),
    hidden: new Set([...data.hiddenIds, ...data.userGames.flatMap((u) => u.removedIds)]).size,
    friends: data.friends.length,
    settings: Object.keys(data.settings).length > 0 || data.theme !== null,
  };
}

// ---------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------

const sameName = (a: string, b: string) => normalizeUsername(a) === normalizeUsername(b);
const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];

/**
 * One game's plays from two logs, each play once. Only the last
 * MAX_RECENT_PLAYS dates are kept, so older plays are just a number. A date in
 * one log from before the other's oldest date is taken as one of the other's
 * undated plays, and undated plays in both as the same ones: a copy and the
 * phone it came from add up to what was really played. (Two phones with
 * different old plays come out low rather than counting one twice.)
 */
export function mergePlay(phone: PlayEntry | undefined, copy: PlayEntry): PlayEntry {
  if (!phone) return copy;
  const dates = [...new Set([...phone.recent, ...copy.recent])].sort((a, b) => b - a);
  const undated = (own: PlayEntry, other: PlayEntry) => {
    const oldest = own.recent.length ? Math.min(...own.recent) : Infinity;
    return own.count - own.recent.length - other.recent.filter((t) => t < oldest).length;
  };
  return {
    count: dates.length + Math.max(0, undated(phone, copy), undated(copy, phone)),
    last: Math.max(phone.last ?? 0, copy.last ?? 0) || null,
    recent: dates.slice(0, MAX_RECENT_PLAYS),
  };
}

/** The copy's version of a game, with the phone's rating where the copy has none (it leaves friends' ratings out). */
const mergeGame = (mine: GameEntry | undefined, theirs: GameEntry): GameEntry =>
  mine?.userRating !== undefined && theirs.userRating === undefined && isFriends(mine) === isFriends(theirs)
    ? { ...theirs, userRating: mine.userRating }
    : theirs;

const mergeGames = (mine: Record<string, GameEntry>, theirs: Record<string, GameEntry>): Record<string, GameEntry> => ({
  ...mine,
  ...Object.fromEntries(Object.entries(theirs).map(([id, g]) => [id, mergeGame(mine[id], g)])),
});

/**
 * What the phone holds after restoring `copy`: everything on it now plus
 * everything in the copy. Where both have a value the newer price is kept,
 * and for the rest, which has no dates, the copy's. Doing it twice gives the
 * same as doing it once. The play log can come out over its cap: restoreCopy
 * refuses that.
 */
export function mergeBackup(phone: BackupData, copy: BackupData): BackupData {
  const plays: PlayLog = { ...phone.plays };
  for (const [id, entry] of Object.entries(copy.plays)) plays[id] = mergePlay(phone.plays[id], entry);

  const ownPrices = { ...phone.ownPrices };
  for (const [id, price] of Object.entries(copy.ownPrices)) {
    if (!ownPrices[id] || price.at >= ownPrices[id].at) ownPrices[id] = price;
  }

  const gamePrefs = { ...phone.gamePrefs };
  for (const [id, pref] of Object.entries(copy.gamePrefs)) {
    // Each preference by itself: one the copy doesn't have stays as it is.
    const set = Object.fromEntries(Object.entries(pref).filter(([, v]) => v != null));
    gamePrefs[id] = { ...(gamePrefs[id] ?? pref), ...set };
  }

  const userGames = [...phone.userGames];
  for (const theirs of copy.userGames) {
    const i = userGames.findIndex((u) => sameName(u.username, theirs.username));
    const mine = i < 0 ? { username: theirs.username, added: {}, removedIds: [] } : userGames[i];
    const added = mergeGames(mine.added, theirs.added);
    // A game is never both: a hand-added one that counts as removed would lose its details.
    const removedIds = union(mine.removedIds, theirs.removedIds).filter((id) => !added[id]);
    userGames[i < 0 ? userGames.length : i] = { ...mine, added, removedIds };
  }

  const friends = [...phone.friends];
  for (const name of copy.friends) if (!friends.some((f) => sameName(f, name))) friends.push(name);

  const removedFriendGames = [...phone.removedFriendGames];
  for (const theirs of copy.removedFriendGames) {
    const i = removedFriendGames.findIndex((r) => sameName(r.username, theirs.username));
    // Kept under the name as it is spelled in the friends list.
    const username = i < 0 ? friends.find((f) => sameName(f, theirs.username)) ?? theirs.username : removedFriendGames[i].username;
    const byId = new Map((removedFriendGames[i]?.games ?? []).map((g) => [g.bggId, g]));
    for (const g of theirs.games) byId.set(g.bggId, mergeGame(byId.get(g.bggId), g));
    removedFriendGames[i < 0 ? removedFriendGames.length : i] = { username, games: [...byId.values()] };
  }

  return {
    plays,
    ownPrices,
    gamePrefs,
    userGames,
    hiddenIds: union(phone.hiddenIds, copy.hiddenIds),
    hiddenGames: mergeGames(phone.hiddenGames, copy.hiddenGames),
    enabledStates: { ...phone.enabledStates, ...copy.enabledStates },
    friends,
    removedFriendGames,
    settings: { ...phone.settings, ...copy.settings },
    theme: copy.theme ?? phone.theme,
  };
}
