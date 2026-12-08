import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameEntry, GamePref } from '@/types/bgg';
import { decodeHtml } from './xmlParser';
import { isPlainObject, readSaved } from './safeStorage';

const KEYS = {
  collection: (username: string) => `@rfg/collection/${username}`,
  collectionTimestamp: (username: string) => `@rfg/collection/${username}/timestamp`,
  friendCollection: (username: string) => `@rfg/friend/${username}`,
  friendTimestamp: (username: string) => `@rfg/friend/${username}/timestamp`,
  collectionV2: (username: string) => `@rfg/v2/collection/${username}`,
  friendCollectionV2: (username: string) => `@rfg/v2/friend/${username}`,
  enabledStates: '@rfg/enabledStates',
  blacklist: '@rfg/blacklist',
  blacklistInfo: '@rfg/blacklistInfo',
  gamePrefs: '@rfg/gamePrefs',
  manualAdds: '@rfg/manualAdds',
  removedIds: '@rfg/removedIds',
  removedFriendGames: '@rfg/removedFriendGames',
  /** v1.1 custom games; migrated into manualAdds on first load. */
  legacyCustomGames: '@rfg/customGames',
};

const STALE_MS = 24 * 60 * 60 * 1000; // 24 hours

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

// ---------------------------------------------------------------------------
// Collection storage (v2)
//
// v1 kept each collection as one JSON blob under one key, with every
// description and expansion id. At 1000+ games that is several MB in a single
// row, close to Android's ~2 MB per-row and ~6 MB total AsyncStorage limits.
// v2 stores slim rows in chunks of CHUNK_SIZE games and keeps descriptions in
// their own chunk keys (capped at MAX_DESCRIPTION chars). expansionIds stay in
// the rows: the roll filter uses them to widen a base game's player count by
// its owned expansions and to find an expansion's parent. v1 data is still
// read (titles HTML-decoded, as older builds saved them raw) and is removed on
// the next save.
// ---------------------------------------------------------------------------

export const CHUNK_SIZE = 200;
export const MAX_DESCRIPTION = 2000;

type ChunkMeta = { v: 2; chunks: number; count: number };
type SlimGame = Omit<GameEntry, 'description'>;

const chunkKeys = (prefix: string) => ({
  meta: `${prefix}/meta`,
  rows: (i: number) => `${prefix}/rows/${i}`,
  desc: (i: number) => `${prefix}/desc/${i}`,
});

export function trimDescription(text: string): string {
  if (!text || text.length <= MAX_DESCRIPTION) return text ?? '';
  const cut = text.slice(0, MAX_DESCRIPTION);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > MAX_DESCRIPTION * 0.8 ? space : MAX_DESCRIPTION).trimEnd()}…`;
}

/** Removes fields the app does not need from a stored game. */
export function slimGame(g: GameEntry): SlimGame {
  const { description: _d, ...rest } = g;
  return rest;
}

async function saveChunked(prefix: string, legacyKey: string, games: GameEntry[]): Promise<void> {
  const k = chunkKeys(prefix);
  const oldChunks = chunkCount(await AsyncStorage.getItem(k.meta));

  const pairs: [string, string][] = [];
  const chunks = Math.ceil(games.length / CHUNK_SIZE);
  for (let i = 0; i < chunks; i++) {
    const part = games.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    pairs.push([k.rows(i), JSON.stringify(part.map(slimGame))]);
    const desc: Record<string, string> = {};
    for (const g of part) if (g.description) desc[g.bggId] = trimDescription(g.description);
    pairs.push([k.desc(i), JSON.stringify(desc)]);
  }
  // Write data first and the manifest last, so a crash mid-save leaves the
  // previous manifest pointing at complete data.
  if (pairs.length) await AsyncStorage.multiSet(pairs);
  const meta: ChunkMeta = { v: 2, chunks, count: games.length };
  await AsyncStorage.setItem(k.meta, JSON.stringify(meta));

  const stale: string[] = [legacyKey];
  for (let i = chunks; i < oldChunks; i++) stale.push(k.rows(i), k.desc(i));
  await AsyncStorage.multiRemove(stale);
}

/** Chunks listed in a saved manifest; 0 when there is none or it is unreadable. */
function chunkCount(metaRaw: string | null): number {
  if (!metaRaw) return 0;
  try {
    const n = (JSON.parse(metaRaw) as ChunkMeta | null)?.chunks;
    return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** A saved collection that can't be read. It is re-downloadable, so no copy is kept. */
const CORRUPT = Symbol('corrupt');

async function loadChunked(prefix: string, legacyKey: string): Promise<GameEntry[] | null | typeof CORRUPT> {
  const k = chunkKeys(prefix);
  try {
    const metaRaw = await AsyncStorage.getItem(k.meta);
    if (!metaRaw) {
      const legacy = await AsyncStorage.getItem(legacyKey);
      if (!legacy) return null;
      const parsed: unknown = JSON.parse(legacy);
      if (!Array.isArray(parsed)) return CORRUPT;
      return (parsed as GameEntry[]).map((g) => ({ ...g, title: decodeHtml(g.title) }));
    }
    const meta = JSON.parse(metaRaw) as ChunkMeta | null;
    const chunks = meta?.chunks;
    if (typeof chunks !== 'number' || !Number.isInteger(chunks) || chunks < 0) return CORRUPT;
    const keys: string[] = [];
    for (let i = 0; i < chunks; i++) keys.push(k.rows(i), k.desc(i));
    const values = new Map(await AsyncStorage.multiGet(keys));
    const games: GameEntry[] = [];
    for (let i = 0; i < chunks; i++) {
      const rows: unknown = JSON.parse(values.get(k.rows(i)) ?? '[]');
      const desc: unknown = JSON.parse(values.get(k.desc(i)) ?? '{}');
      if (!Array.isArray(rows)) return CORRUPT;
      const descs = isPlainObject(desc) ? (desc as Record<string, string>) : {};
      for (const r of rows as SlimGame[]) {
        if (!r || typeof r.bggId !== 'string') continue;
        games.push({ ...r, description: descs[r.bggId] ?? '', expansionIds: r.expansionIds ?? [] });
      }
    }
    return games;
  } catch {
    return CORRUPT;
  }
}

/**
 * Loads a chunked collection. An unreadable one loads as nothing saved and
 * its timestamp is cleared, so the next sync downloads it again.
 */
async function loadChunkedOrResync(prefix: string, legacyKey: string, timestampKey: string): Promise<GameEntry[] | null> {
  const games = await loadChunked(prefix, legacyKey);
  if (games !== CORRUPT) return games;
  console.warn(`[storage] ${prefix} could not be read; it will be downloaded again.`);
  try {
    await AsyncStorage.removeItem(timestampKey);
  } catch {
    // The next sync after 24 h fixes it anyway.
  }
  return null;
}

async function removeChunked(prefix: string, legacyKey: string): Promise<void> {
  const k = chunkKeys(prefix);
  const chunks = chunkCount(await AsyncStorage.getItem(k.meta));
  const keys = [k.meta, legacyKey];
  for (let i = 0; i < chunks; i++) keys.push(k.rows(i), k.desc(i));
  await AsyncStorage.multiRemove(keys);
}

/**
 * Saves the collection. Pass markFresh=false when the data is incomplete
 * (e.g. some /thing batches failed) so the next launch syncs again instead of
 * keeping half-filled entries for 24h.
 */
export async function saveCollection(
  username: string,
  games: GameEntry[],
  markFresh = true
): Promise<void> {
  await saveChunked(KEYS.collectionV2(username), KEYS.collection(username), games);
  if (markFresh) {
    await AsyncStorage.setItem(KEYS.collectionTimestamp(username), Date.now().toString());
  } else {
    await AsyncStorage.removeItem(KEYS.collectionTimestamp(username));
  }
}

export async function loadCollection(username: string): Promise<GameEntry[] | null> {
  return loadChunkedOrResync(KEYS.collectionV2(username), KEYS.collection(username), KEYS.collectionTimestamp(username));
}

/**
 * A saved sync time, or null when missing or damaged. A damaged one counts as
 * "never synced" so it is refreshed, not treated as fresh forever (review L25).
 */
function parseTimestamp(ts: string | null): number | null {
  if (!ts) return null;
  const n = parseInt(ts, 10);
  return Number.isFinite(n) ? n : null;
}

export async function isCollectionStale(username: string): Promise<boolean> {
  const ts = await AsyncStorage.getItem(KEYS.collectionTimestamp(username));
  const saved = parseTimestamp(ts);
  if (saved === null) return true;
  return Date.now() - saved > STALE_MS;
}

export async function getCollectionAge(username: string): Promise<number | null> {
  const ts = await AsyncStorage.getItem(KEYS.collectionTimestamp(username));
  const saved = parseTimestamp(ts);
  return saved === null ? null : Date.now() - saved;
}

export async function saveFriendCollection(
  username: string,
  games: GameEntry[],
  markFresh = true
): Promise<void> {
  await saveChunked(KEYS.friendCollectionV2(username), KEYS.friendCollection(username), games);
  if (markFresh) {
    await AsyncStorage.setItem(KEYS.friendTimestamp(username), Date.now().toString());
  } else {
    await AsyncStorage.removeItem(KEYS.friendTimestamp(username));
  }
}

export async function loadFriendCollection(username: string): Promise<GameEntry[] | null> {
  return loadChunkedOrResync(KEYS.friendCollectionV2(username), KEYS.friendCollection(username), KEYS.friendTimestamp(username));
}

export async function clearFriendCollection(username: string): Promise<void> {
  await removeChunked(KEYS.friendCollectionV2(username), KEYS.friendCollection(username));
  await AsyncStorage.removeItem(KEYS.friendTimestamp(username));
}

/** Ms since a friend's collection was last fully synced, or null if never. */
export async function getFriendCollectionAge(username: string): Promise<number | null> {
  const ts = await AsyncStorage.getItem(KEYS.friendTimestamp(username));
  const saved = parseTimestamp(ts);
  return saved === null ? null : Date.now() - saved;
}

export async function isFriendCollectionStale(username: string): Promise<boolean> {
  const ts = await AsyncStorage.getItem(KEYS.friendTimestamp(username));
  const saved = parseTimestamp(ts);
  if (saved === null) return true;
  return Date.now() - saved > STALE_MS;
}

/**
 * Saves on/off states, merged into the saved map rather than replacing it, so
 * games that are briefly missing from the screen (a partial BGG answer, a game
 * still loading) keep their saved state (H1).
 */
export async function saveEnabledStates(states: Record<string, boolean>): Promise<void> {
  const saved = await loadEnabledStates();
  await AsyncStorage.setItem(KEYS.enabledStates, JSON.stringify({ ...saved, ...states }));
}

export async function loadEnabledStates(): Promise<Record<string, boolean>> {
  return (await readSaved<Record<string, boolean>>(KEYS.enabledStates, isPlainObject)) ?? {};
}

export async function saveGamePrefs(prefs: Record<string, GamePref>): Promise<void> {
  await AsyncStorage.setItem(KEYS.gamePrefs, JSON.stringify(prefs));
}

export async function loadGamePrefs(): Promise<Record<string, GamePref>> {
  return (await readSaved<Record<string, GamePref>>(KEYS.gamePrefs, isPlainObject)) ?? {};
}

export async function saveBlacklist(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.blacklist, JSON.stringify(ids));
}

export async function loadBlacklist(): Promise<string[]> {
  return (await readSaved<string[]>(KEYS.blacklist, isStringArray)) ?? [];
}

// Copies kept for restoring/hand-added games cap descriptions like the main
// collection. expansionIds are kept: the roll filter uses them.
function slimEntry(g: GameEntry): GameEntry {
  return { ...g, expansionIds: g.expansionIds ?? [], description: trimDescription(g.description) };
}

function slimMap(map: Record<string, GameEntry>): Record<string, GameEntry> {
  return Object.fromEntries(Object.entries(map).map(([id, g]) => [id, slimEntry(g)]));
}

// Stores the full GameEntry so we can restore games from the blacklist
export type BlacklistInfo = Record<string, GameEntry>;

export async function saveBlacklistInfo(info: BlacklistInfo): Promise<void> {
  await AsyncStorage.setItem(KEYS.blacklistInfo, JSON.stringify(slimMap(info)));
}

export async function loadBlacklistInfo(): Promise<BlacklistInfo> {
  return (await readSaved<BlacklistInfo>(KEYS.blacklistInfo, isPlainObject)) ?? {};
}

// Games the user added by hand (custom games, or anything not in their BGG
// collection), keyed by bggId.
export type ManualAdds = Record<string, GameEntry>;

export async function saveManualAdds(adds: ManualAdds): Promise<void> {
  await AsyncStorage.setItem(KEYS.manualAdds, JSON.stringify(slimMap(adds)));
}

/**
 * Loads hand-added games. v1.1 builds kept custom games as an array under
 * @rfg/customGames; those are folded in here once and the old key removed.
 */
export async function loadManualAdds(): Promise<ManualAdds> {
  const [saved, legacy] = await Promise.all([
    readSaved<ManualAdds>(KEYS.manualAdds, isPlainObject),
    readSaved<GameEntry[]>(KEYS.legacyCustomGames, Array.isArray),
  ]);
  const adds: ManualAdds = saved ?? {};
  // An unreadable legacy list is kept in its .corrupt copy and left in place.
  if (!legacy) return adds;

  const merged: ManualAdds = { ...adds };
  for (const g of legacy) if (g && typeof g.bggId === 'string' && !merged[g.bggId]) merged[g.bggId] = g;
  // Write the new key before removing the old one so a crash loses nothing.
  await saveManualAdds(merged);
  await AsyncStorage.removeItem(KEYS.legacyCustomGames);
  return slimMap(merged);
}

// Games the user removed from their collection in the app (kept hidden even
// though BGG still lists them).
export async function saveRemovedIds(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.removedIds, JSON.stringify(ids));
}

export async function loadRemovedIds(): Promise<string[]> {
  return (await readSaved<string[]>(KEYS.removedIds, isStringArray)) ?? [];
}

// Friend games the user removed, per friend username. The full entry is kept
// so Settings can list and restore them.
export type RemovedFriendGames = Record<string, GameEntry[]>;

export async function saveRemovedFriendGames(removed: RemovedFriendGames): Promise<void> {
  const slim = Object.fromEntries(
    Object.entries(removed).map(([user, games]) => [user, games.map(slimEntry)])
  );
  await AsyncStorage.setItem(KEYS.removedFriendGames, JSON.stringify(slim));
}

export async function loadRemovedFriendGames(): Promise<RemovedFriendGames> {
  const saved = (await readSaved<RemovedFriendGames>(KEYS.removedFriendGames, isPlainObject)) ?? {};
  // Keep only per-friend lists, so one bad entry can't break Settings.
  return Object.fromEntries(Object.entries(saved).filter(([, games]) => Array.isArray(games)));
}

export async function clearUserData(username: string): Promise<void> {
  await removeChunked(KEYS.collectionV2(username), KEYS.collection(username));
  await AsyncStorage.removeItem(KEYS.collectionTimestamp(username));
}
