import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameEntry, GamePref } from '@/types/bgg';
import { decodeHtml } from './xmlParser';
import { isPlainObject, parseSaved, readSaved } from './safeStorage';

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

/**
 * The manifest. `gen` names the generation the chunks were written under;
 * saves from before generations had none and used `<prefix>/rows/<i>`.
 */
type ChunkMeta = { v: 2; chunks: number; count: number; gen?: number };
type SlimGame = Omit<GameEntry, 'description'>;

const metaKey = (prefix: string) => `${prefix}/meta`;
const chunkKeys = (prefix: string, gen: number | undefined) => {
  const base = gen ? `${prefix}/g${gen}` : prefix;
  return {
    rows: (i: number) => `${base}/rows/${i}`,
    desc: (i: number) => `${base}/desc/${i}`,
  };
};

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

/** A parsed manifest, or null when there is none or it is unreadable. */
function parseMeta(metaRaw: string | null): ChunkMeta | null {
  if (!metaRaw) return null;
  try {
    const meta = JSON.parse(metaRaw) as ChunkMeta | null;
    const okInt = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
    if (!meta || !okInt(meta.chunks) || (meta.gen !== undefined && !okInt(meta.gen))) return null;
    return meta;
  } catch {
    return null;
  }
}

/**
 * Saves a chunked collection atomically (review M1). The chunks go under a new
 * generation, so the ones the current manifest points at are never touched;
 * the manifest is flipped to the new generation last, in one write. A crash or
 * a failed write before that leaves the old manifest pointing at complete old
 * data. Leftovers (the old generation, or a half-written one from an earlier
 * crash) are removed afterwards.
 */
async function saveChunked(prefix: string, legacyKey: string, games: GameEntry[]): Promise<void> {
  const old = parseMeta(await AsyncStorage.getItem(metaKey(prefix)));
  const gen = (old?.gen ?? 0) + 1;
  const k = chunkKeys(prefix, gen);

  const pairs: [string, string][] = [];
  const chunks = Math.ceil(games.length / CHUNK_SIZE);
  for (let i = 0; i < chunks; i++) {
    const part = games.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    pairs.push([k.rows(i), JSON.stringify(part.map(slimGame))]);
    const desc: Record<string, string> = {};
    for (const g of part) if (g.description) desc[g.bggId] = trimDescription(g.description);
    pairs.push([k.desc(i), JSON.stringify(desc)]);
  }
  if (pairs.length) await AsyncStorage.multiSet(pairs);
  const meta: ChunkMeta = { v: 2, chunks, count: games.length, gen };
  await AsyncStorage.multiSet([[metaKey(prefix), JSON.stringify(meta)]]);

  // The new data is in place; anything else under the prefix is garbage.
  const keep = new Set([metaKey(prefix), ...pairs.map(([key]) => key)]);
  try {
    const stale = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(`${prefix}/`) && !keep.has(key));
    await AsyncStorage.multiRemove([legacyKey, ...stale]);
  } catch (err) {
    // Leftovers only cost space; the next save tries again.
    console.warn(`[storage] Could not remove old chunks of ${prefix}:`, err instanceof Error ? err.message : err);
  }
}

/** A saved collection that can't be read. It is re-downloadable, so no copy is kept. */
const CORRUPT = Symbol('corrupt');

async function loadChunked(prefix: string, legacyKey: string): Promise<GameEntry[] | null | typeof CORRUPT> {
  try {
    const metaRaw = await AsyncStorage.getItem(metaKey(prefix));
    if (!metaRaw) {
      const legacy = await AsyncStorage.getItem(legacyKey);
      if (!legacy) return null;
      const parsed: unknown = JSON.parse(legacy);
      if (!Array.isArray(parsed)) return CORRUPT;
      return (parsed as GameEntry[]).map((g) => ({ ...g, title: decodeHtml(g.title) }));
    }
    // An unreadable manifest counts as no data (and a resync), never as an error forever.
    const meta = parseMeta(metaRaw);
    if (!meta) return CORRUPT;
    const { chunks } = meta;
    const k = chunkKeys(prefix, meta.gen);
    const keys: string[] = [];
    for (let i = 0; i < chunks; i++) keys.push(k.rows(i), k.desc(i));
    const values = new Map(await AsyncStorage.multiGet(keys));
    const games: GameEntry[] = [];
    let rowCount = 0;
    for (let i = 0; i < chunks; i++) {
      const rowsRaw = values.get(k.rows(i));
      // A missing chunk would silently drop up to CHUNK_SIZE games (M1).
      if (rowsRaw == null) return CORRUPT;
      const rows: unknown = JSON.parse(rowsRaw);
      const desc: unknown = JSON.parse(values.get(k.desc(i)) ?? '{}');
      if (!Array.isArray(rows)) return CORRUPT;
      rowCount += rows.length;
      const descs = isPlainObject(desc) ? (desc as Record<string, string>) : {};
      for (const r of rows as SlimGame[]) {
        if (!r || typeof r.bggId !== 'string') continue;
        games.push({ ...r, description: descs[r.bggId] ?? '', expansionIds: r.expansionIds ?? [] });
      }
    }
    if (typeof meta.count === 'number' && meta.count !== rowCount) return CORRUPT;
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

/** Removes a chunked collection: its manifest, every generation's chunks and the legacy blob. */
async function removeChunked(prefix: string, legacyKey: string): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(`${prefix}/`));
  await AsyncStorage.multiRemove([metaKey(prefix), legacyKey, ...keys]);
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

/**
 * A BGG username as used in storage keys: trimmed and lower-cased, since BGG
 * usernames are not case-sensitive.
 */
export function normalizeUsername(username: string | null | undefined): string {
  return (username ?? '').trim().toLowerCase();
}

/**
 * Where a user's hand-added and removed games are kept (review M2). Each BGG
 * username has its own; with no username they use the old global keys, which
 * also hold everything saved before this split. That "no username" data is
 * attached to the next username that loads (see loadOverlays), once.
 */
function overlayKey(kind: 'manualAdds' | 'removedIds', username?: string | null): string {
  const user = normalizeUsername(username);
  return user ? `@rfg/user/${encodeURIComponent(user)}/${kind}` : KEYS[kind];
}

// Games the user added by hand (custom games, or anything not in their BGG
// collection), keyed by bggId.
export type ManualAdds = Record<string, GameEntry>;

export async function saveManualAdds(adds: ManualAdds, username?: string | null): Promise<void> {
  await AsyncStorage.setItem(overlayKey('manualAdds', username), JSON.stringify(slimMap(adds)));
}

/** Hand-added games for a username (or for no username). See loadOverlays. */
export async function loadManualAdds(username?: string | null): Promise<ManualAdds> {
  return (await loadOverlays(username)).manualAdds;
}

// Games the user removed from their collection in the app (kept hidden even
// though BGG still lists them).
export async function saveRemovedIds(ids: string[], username?: string | null): Promise<void> {
  await AsyncStorage.setItem(overlayKey('removedIds', username), JSON.stringify(ids));
}

export async function loadRemovedIds(username?: string | null): Promise<string[]> {
  return (await loadOverlays(username)).removedIds;
}

export type Overlays = {
  manualAdds: ManualAdds;
  removedIds: string[];
  /** False when a saved value could not be read (a storage error): don't write over it this run. */
  complete: boolean;
};

/** Reads a saved value; `ok` is false only when the read itself failed. */
async function readChecked<T>(key: string, isValid: (v: unknown) => boolean): Promise<{ value: T | null; ok: boolean }> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch (err) {
    console.warn(`[storage] ${key} could not be read:`, err instanceof Error ? err.message : err);
    return { value: null, ok: false };
  }
  return { value: await parseSaved<T>(key, raw, isValid), ok: true };
}

/**
 * Loads a username's hand-added and removed games. Two one-time moves happen
 * here, each writing the new key before removing the old one so a crash loses
 * nothing, and neither runs if any read failed:
 * - v1.1 custom games (an array under @rfg/customGames) join the hand-added games;
 * - data under the global keys (saved before games were kept per username,
 *   or while no username was set) is attached to this username (M2).
 */
export async function loadOverlays(username?: string | null): Promise<Overlays> {
  const scoped = !!normalizeUsername(username);
  const [own, ownRemoved, global, globalRemoved, legacy] = await Promise.all([
    readChecked<ManualAdds>(overlayKey('manualAdds', username), isPlainObject),
    readChecked<string[]>(overlayKey('removedIds', username), isStringArray),
    scoped ? readChecked<ManualAdds>(KEYS.manualAdds, isPlainObject) : Promise.resolve({ value: null, ok: true }),
    scoped ? readChecked<string[]>(KEYS.removedIds, isStringArray) : Promise.resolve({ value: null, ok: true }),
    readChecked<GameEntry[]>(KEYS.legacyCustomGames, Array.isArray),
  ]);
  const complete = own.ok && ownRemoved.ok && global.ok && globalRemoved.ok && legacy.ok;
  const manualAdds: ManualAdds = { ...(own.value ?? {}) };
  const removed = new Set(ownRemoved.value ?? []);
  if (!complete) return { manualAdds: slimMap(manualAdds), removedIds: [...removed], complete };

  let addsChanged = false;
  let removedChanged = false;
  // This username's own data wins over what is attached to it.
  for (const g of [...Object.values(global.value ?? {}), ...(legacy.value ?? [])]) {
    if (g && typeof g.bggId === 'string' && !manualAdds[g.bggId] && !removed.has(g.bggId)) {
      manualAdds[g.bggId] = g;
      addsChanged = true;
    }
  }
  for (const id of globalRemoved.value ?? []) {
    if (!manualAdds[id] && !removed.has(id)) {
      removed.add(id);
      removedChanged = true;
    }
  }
  const removedIds = [...removed];
  try {
    if (addsChanged) await saveManualAdds(manualAdds, username);
    if (removedChanged) await saveRemovedIds(removedIds, username);
    const moved: string[] = [];
    // An unreadable legacy or global value is kept in its .corrupt copy and left in place.
    if (legacy.value) moved.push(KEYS.legacyCustomGames);
    if (scoped && global.value) moved.push(KEYS.manualAdds);
    if (scoped && globalRemoved.value) moved.push(KEYS.removedIds);
    if (moved.length) await AsyncStorage.multiRemove(moved);
  } catch (err) {
    // The old keys stay and the move is tried again next time.
    console.warn('[storage] Moving saved hand-added/removed games failed:', err instanceof Error ? err.message : err);
  }
  return { manualAdds: slimMap(manualAdds), removedIds, complete };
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
