import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameEntry, GamePref } from '@/types/bgg';
import { decodeHtml } from './xmlParser';
import { isPlainObject, parseSaved, readSaved } from './safeStorage';
import { dataEpoch, isCurrentEpoch } from './dataEpoch';
import { serialised } from './deviceCache';

// Collection keys use the trimmed, lower-cased username: BGG usernames are
// not case-sensitive, so "Alice" and "alice" share one cache (review L4).
// Keys saved under another spelling move over on first use (moveCaseKeys).
const KEYS = {
  collection: (username: string) => `@rfg/collection/${normalizeUsername(username)}`,
  collectionTimestamp: (username: string) => `@rfg/collection/${normalizeUsername(username)}/timestamp`,
  friendCollection: (username: string) => `@rfg/friend/${normalizeUsername(username)}`,
  friendTimestamp: (username: string) => `@rfg/friend/${normalizeUsername(username)}/timestamp`,
  collectionV2: (username: string) => `@rfg/v2/collection/${normalizeUsername(username)}`,
  friendCollectionV2: (username: string) => `@rfg/v2/friend/${normalizeUsername(username)}`,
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
// row, close to Android's ~2 MB per-row and 6 MB total AsyncStorage limits.
// v2 stores rows in chunks of CHUNK_SIZE games. Since review M3 the rows are
// compact (short field names, the player poll as number arrays, defaults left
// out) and descriptions are not stored with collections at all: the game page
// fetches them from BGG (and caches them) when it opens. expansionIds stay:
// the roll filter uses them to widen a base game's player count by its owned
// expansions and to find an expansion's parent. Older v2 rows and v1 data
// are still read (v1 titles HTML-decoded, as older builds saved them raw);
// v1 is removed on the next save.
// ---------------------------------------------------------------------------

export const CHUNK_SIZE = 200;
export const MAX_DESCRIPTION = 2000;

/**
 * The manifest. `gen` names the generation the chunks were written under;
 * saves from before generations had none and used `<prefix>/rows/<i>`.
 */
type ChunkMeta = { v: 2; chunks: number; count: number; gen?: number; bytes?: number };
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

/**
 * A game as stored in a collection chunk (review M3): short keys, defaults
 * left out, the player poll as [players, best, recommended, not recommended].
 * About half the size of the full object.
 */
type StoredRow = {
  i: string;
  t: string;
  th?: string;
  im?: string;
  /** [min players, max players, min playtime, max playtime] */
  n: [number, number, number, number];
  w: number;
  c: GameEntry['complexityLabel'];
  y: number;
  pp?: [string, number, number, number][];
  x?: 1;
  pa?: string;
  pt?: string;
  e?: string[];
  m?: string[];
  ur?: number;
  br?: number;
  bc?: number;
  off?: 1;
  s?: GameEntry['source'];
  f?: string;
};

export function encodeRow(g: GameEntry): StoredRow {
  const r: StoredRow = {
    i: g.bggId,
    t: g.title,
    n: [g.minPlayers, g.maxPlayers, g.minPlaytime, g.maxPlaytime],
    w: g.averageWeight,
    c: g.complexityLabel,
    y: g.yearPublished,
  };
  if (g.thumbnail) r.th = g.thumbnail;
  if (g.image) r.im = g.image;
  if (g.playerPollData?.length) r.pp = g.playerPollData.map((p) => [p.numPlayers, p.best, p.recommended, p.notRecommended]);
  if (g.isExpansion) r.x = 1;
  if (g.parentGameId !== undefined) r.pa = g.parentGameId;
  if (g.parentGameTitle !== undefined) r.pt = g.parentGameTitle;
  if (g.expansionIds?.length) r.e = g.expansionIds;
  if (g.mechanisms !== undefined) r.m = g.mechanisms;
  if (g.userRating !== undefined) r.ur = g.userRating;
  if (g.bggRating !== undefined) r.br = g.bggRating;
  if (g.bggRatingCount !== undefined) r.bc = g.bggRatingCount;
  if (!g.enabled) r.off = 1;
  if (g.source !== 'own') r.s = g.source;
  if (g.friendUsername !== undefined) r.f = g.friendUsername;
  return r;
}

/** A stored row back to a game; reads compact rows and older full objects. null when unusable. */
export function decodeRow(raw: unknown, description = ''): GameEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.bggId === 'string') {
    // A row saved before review M3: the full object without its description.
    const g = o as unknown as SlimGame;
    return { ...g, description, expansionIds: g.expansionIds ?? [] };
  }
  const r = o as unknown as StoredRow;
  if (typeof r.i !== 'string' || !Array.isArray(r.n)) return null;
  const g: GameEntry = {
    bggId: r.i,
    title: r.t ?? '',
    thumbnail: r.th ?? '',
    image: r.im ?? '',
    minPlayers: r.n[0],
    maxPlayers: r.n[1],
    minPlaytime: r.n[2],
    maxPlaytime: r.n[3],
    averageWeight: r.w,
    complexityLabel: r.c,
    playerPollData: (r.pp ?? []).map(([numPlayers, best, recommended, notRecommended]) => ({ numPlayers, best, recommended, notRecommended })),
    yearPublished: r.y,
    description,
    isExpansion: r.x === 1,
    expansionIds: r.e ?? [],
    enabled: r.off !== 1,
    source: r.s ?? 'own',
  };
  if (r.pa !== undefined) g.parentGameId = r.pa;
  if (r.pt !== undefined) g.parentGameTitle = r.pt;
  if (r.m !== undefined) g.mechanisms = r.m;
  if (r.ur !== undefined) g.userRating = r.ur;
  if (r.br !== undefined) g.bggRating = r.br;
  if (r.bc !== undefined) g.bggRatingCount = r.bc;
  if (r.f !== undefined) g.friendUsername = r.f;
  return g;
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
/** The stored chunks of a collection, and their size in characters. */
export function encodeChunks(games: GameEntry[]): { rows: string[]; bytes: number } {
  const rows: string[] = [];
  for (let i = 0; i < games.length; i += CHUNK_SIZE) rows.push(JSON.stringify(games.slice(i, i + CHUNK_SIZE).map(encodeRow)));
  return { rows, bytes: rows.reduce((n, r) => n + r.length, 0) };
}

async function saveChunked(prefix: string, legacyKey: string, games: GameEntry[], encoded = encodeChunks(games)): Promise<void> {
  const old = parseMeta(await AsyncStorage.getItem(metaKey(prefix)));
  const gen = (old?.gen ?? 0) + 1;
  const k = chunkKeys(prefix, gen);

  const pairs: [string, string][] = encoded.rows.map((rows, i) => [k.rows(i), rows]);
  const chunks = pairs.length;
  if (pairs.length) await AsyncStorage.multiSet(pairs);
  const meta: ChunkMeta = { v: 2, chunks, count: games.length, gen, bytes: encoded.bytes };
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
    // Only saves from before generations (and review M3) kept descriptions.
    const withDesc = meta.gen === undefined;
    const keys: string[] = [];
    for (let i = 0; i < chunks; i++) keys.push(k.rows(i), ...(withDesc ? [k.desc(i)] : []));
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
      for (const r of rows) {
        const id = (r as { bggId?: unknown } | null)?.bggId;
        const g = decodeRow(r, typeof id === 'string' ? descs[id] ?? '' : '');
        if (g) games.push(g);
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
 * Loads, saves and removals of one collection run one at a time, in the order
 * they were asked for. Two overlapping saves would pick the same generation
 * and each remove the other's chunks as leftovers, losing the collection.
 * Work still waiting when "Delete all my data" runs is dropped (undefined).
 */
function inOrder<T>(prefix: string, work: () => Promise<T>): Promise<T | undefined> {
  const epoch = dataEpoch();
  return serialised(prefix, async () => (isCurrentEpoch(epoch) ? work() : undefined));
}

type CacheKind = 'collection' | 'friend';
// Spellings already checked this run ("collection:Alice").
const caseChecked = new Set<string>();

/**
 * Moves a collection saved under another spelling of the username ("Alice",
 * " alice") to the normalised keys, once per spelling and run (review L4).
 * The copy is written before the old keys are removed; if the normalised
 * keys already hold data, the old spelling's leftovers are just removed.
 * Never throws: a failure is logged and tried again next run.
 */
async function moveCaseKeys(kind: CacheKind, username: string): Promise<void> {
  const norm = normalizeUsername(username);
  if (!norm || username === norm || caseChecked.has(`${kind}:${username}`)) return;
  caseChecked.add(`${kind}:${username}`);
  const oldBase = `@rfg/${kind}/${username}`;
  const oldV2 = `@rfg/v2/${kind}/${username}/`;
  try {
    const all = await AsyncStorage.getAllKeys();
    const old = all.filter((k) => k === oldBase || k === `${oldBase}/timestamp` || k.startsWith(oldV2));
    if (!old.length) return;
    const rename = (k: string) =>
      k.startsWith(oldV2) ? `@rfg/v2/${kind}/${norm}/${k.slice(oldV2.length)}` : `@rfg/${kind}/${norm}${k.slice(oldBase.length)}`;
    const hasNew = all.some((k) => k === `@rfg/v2/${kind}/${norm}/meta` || k === `@rfg/${kind}/${norm}`);
    if (!hasNew) {
      const values = await AsyncStorage.multiGet(old);
      const pairs = values.filter((kv): kv is [string, string] => kv[1] != null).map(([k, v]) => [rename(k), v] as [string, string]);
      if (pairs.length) await AsyncStorage.multiSet(pairs);
    }
    await AsyncStorage.multiRemove(old);
  } catch (err) {
    caseChecked.delete(`${kind}:${username}`);
    console.warn(`[storage] Moving ${username}'s saved games failed:`, err instanceof Error ? err.message : err);
  }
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
  await inOrder(KEYS.collectionV2(username), async () => {
    await moveCaseKeys('collection', username);
    await saveChunked(KEYS.collectionV2(username), KEYS.collection(username), games);
    if (markFresh) {
      await AsyncStorage.setItem(KEYS.collectionTimestamp(username), Date.now().toString());
    } else {
      await AsyncStorage.removeItem(KEYS.collectionTimestamp(username));
    }
  });
}

export async function loadCollection(username: string): Promise<GameEntry[] | null> {
  const games = await inOrder(KEYS.collectionV2(username), async () => {
    await moveCaseKeys('collection', username);
    return loadChunkedOrResync(KEYS.collectionV2(username), KEYS.collection(username), KEYS.collectionTimestamp(username));
  });
  return games ?? null;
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
  await moveCaseKeys('collection', username);
  const ts = await AsyncStorage.getItem(KEYS.collectionTimestamp(username));
  const saved = parseTimestamp(ts);
  if (saved === null) return true;
  return Date.now() - saved > STALE_MS;
}

export async function getCollectionAge(username: string): Promise<number | null> {
  await moveCaseKeys('collection', username);
  const ts = await AsyncStorage.getItem(KEYS.collectionTimestamp(username));
  const saved = parseTimestamp(ts);
  return saved === null ? null : Date.now() - saved;
}

/**
 * Characters all saved collections (yours and friends') may take together
 * before a friend's is no longer kept offline (review M3). Android caps an
 * app's AsyncStorage (plugins/withAndroidStorageLimit.js; 6 MB in older builds),
 * and an atomic save (M1) briefly needs room for
 * the old and the new copy, so this leaves space for that, for your own
 * collection (which is never capped) and for everything else the app saves.
 */
export const FRIEND_STORAGE_BUDGET = 2_500_000;
/** Rough size of a saved game, for collections saved before sizes were recorded. */
const BYTES_PER_GAME_ESTIMATE = 600;

/** A save refused because the phone's app storage is full or a friend is over the budget. */
export class StorageFullError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageFullError';
  }
}

/** True for the errors Android (SQLITE_FULL) and iOS report when storage is full. */
export function isStorageFullError(err: unknown): boolean {
  if (err instanceof StorageFullError) return true;
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /database or disk is full|disk is full|disk full|storage full|quota|no space|out of space|SQLITE_FULL|ENOSPC/i.test(text);
}

/** Characters the saved collections take, from their manifests, leaving out the one under `exceptPrefix`. */
async function savedCollectionBytes(exceptPrefix: string): Promise<number> {
  const metas = (await AsyncStorage.getAllKeys()).filter(
    (k) => k.startsWith('@rfg/v2/') && k.endsWith('/meta') && k !== metaKey(exceptPrefix)
  );
  let total = 0;
  for (const [, raw] of await AsyncStorage.multiGet(metas)) {
    const meta = parseMeta(raw);
    if (meta) total += meta.bytes ?? meta.count * BYTES_PER_GAME_ESTIMATE;
  }
  return total;
}

/**
 * Saves a friend's collection, unless all saved collections would then take
 * more than FRIEND_STORAGE_BUDGET: then it throws StorageFullError and the
 * saved copy is left as it was (the friend's games stay in memory for this run).
 * markFresh: true after a complete download, false after an incomplete one,
 * 'keep' for the user's own edits (the sync time is left alone).
 */
export async function saveFriendCollection(
  username: string,
  games: GameEntry[],
  markFresh: boolean | 'keep' = true
): Promise<void> {
  const prefix = KEYS.friendCollectionV2(username);
  await inOrder(prefix, async () => {
    await moveCaseKeys('friend', username);
    const encoded = encodeChunks(games);
    if ((await savedCollectionBytes(prefix)) + encoded.bytes > FRIEND_STORAGE_BUDGET) {
      throw new StorageFullError(`${username}'s ${games.length} games are too many to keep on this phone with your other collections.`);
    }
    await saveChunked(prefix, KEYS.friendCollection(username), games, encoded);
    // 'keep': an edit (toggle, remove, restore), not a download, so the sync
    // time stays as it was; a half-downloaded collection stays stale (M5).
    if (markFresh === 'keep') return;
    if (markFresh) {
      await AsyncStorage.setItem(KEYS.friendTimestamp(username), Date.now().toString());
    } else {
      await AsyncStorage.removeItem(KEYS.friendTimestamp(username));
    }
  });
}

export async function loadFriendCollection(username: string): Promise<GameEntry[] | null> {
  const games = await inOrder(KEYS.friendCollectionV2(username), async () => {
    await moveCaseKeys('friend', username);
    return loadChunkedOrResync(KEYS.friendCollectionV2(username), KEYS.friendCollection(username), KEYS.friendTimestamp(username));
  });
  return games ?? null;
}

export async function clearFriendCollection(username: string): Promise<void> {
  await inOrder(KEYS.friendCollectionV2(username), async () => {
    await moveCaseKeys('friend', username);
    await removeChunked(KEYS.friendCollectionV2(username), KEYS.friendCollection(username));
    await AsyncStorage.removeItem(KEYS.friendTimestamp(username));
  });
}

/** Ms since a friend's collection was last fully synced, or null if never. */
export async function getFriendCollectionAge(username: string): Promise<number | null> {
  await moveCaseKeys('friend', username);
  const ts = await AsyncStorage.getItem(KEYS.friendTimestamp(username));
  const saved = parseTimestamp(ts);
  return saved === null ? null : Date.now() - saved;
}

export async function isFriendCollectionStale(username: string): Promise<boolean> {
  await moveCaseKeys('friend', username);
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
  const saved = await readEnabledStates();
  if (!saved.complete) throw new Error('the saved on/off switches could not be read, so they were not written over');
  await AsyncStorage.setItem(KEYS.enabledStates, JSON.stringify({ ...saved.states, ...states }));
}

export async function loadEnabledStates(): Promise<Record<string, boolean>> {
  return (await readEnabledStates()).states;
}

/** Loads the on/off switches; `complete` is false when the read failed: don't write over them then. */
export async function readEnabledStates(): Promise<{ states: Record<string, boolean>; complete: boolean }> {
  const { value, ok } = await readChecked<Record<string, boolean>>(KEYS.enabledStates, isPlainObject);
  return { states: value ?? {}, complete: ok };
}

export async function saveGamePrefs(prefs: Record<string, GamePref>): Promise<void> {
  await AsyncStorage.setItem(KEYS.gamePrefs, JSON.stringify(prefs));
}

export async function loadGamePrefs(): Promise<Record<string, GamePref>> {
  return (await loadGameChoices()).gamePrefs;
}

export async function saveBlacklist(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.blacklist, JSON.stringify(ids));
}

export async function loadBlacklist(): Promise<string[]> {
  return (await loadGameChoices()).blacklistedIds;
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
  return (await loadGameChoices()).blacklistedGames;
}

/** What the user set for games, shared by all usernames. */
export type GameChoices = {
  gamePrefs: Record<string, GamePref>;
  blacklistedIds: string[];
  blacklistedGames: BlacklistInfo;
};

/** Loads preferences and exclusions; `complete` is false when a read failed: don't write over them then. */
export async function loadGameChoices(): Promise<GameChoices & { complete: boolean }> {
  const [prefs, ids, info] = await Promise.all([
    readChecked<GameChoices['gamePrefs']>(KEYS.gamePrefs, isPlainObject),
    readChecked<string[]>(KEYS.blacklist, isStringArray),
    readChecked<BlacklistInfo>(KEYS.blacklistInfo, isPlainObject),
  ]);
  return {
    gamePrefs: prefs.value ?? {},
    blacklistedIds: ids.value ?? [],
    blacklistedGames: info.value ?? {},
    complete: prefs.ok && ids.ok && info.ok,
  };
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
  const epoch = dataEpoch();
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
  // "Delete all my data" ran while reading: write nothing back; nothing is saved now.
  if (!isCurrentEpoch(epoch)) return { manualAdds: {}, removedIds: [], complete: false };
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

/**
 * Called when leaving a username BGG says doesn't exist (a typo, most likely):
 * its hand-added and removed games go back to "no username", so the next
 * username gets them; otherwise correcting a typo would leave them behind.
 * A username with a saved collection always keeps its own.
 */
export async function releaseOverlays(username: string): Promise<void> {
  const epoch = dataEpoch();
  try {
    const collection = await AsyncStorage.multiGet([metaKey(KEYS.collectionV2(username)), KEYS.collection(username)]);
    if (collection.some(([, saved]) => saved != null)) return;
    const { manualAdds, removedIds, complete } = await loadOverlays(username);
    if (!complete || !isCurrentEpoch(epoch)) return;
    if (!Object.keys(manualAdds).length && !removedIds.length) return;
    await Promise.all([saveManualAdds(manualAdds), saveRemovedIds(removedIds)]);
    await AsyncStorage.multiRemove([overlayKey('manualAdds', username), overlayKey('removedIds', username)]);
  } catch (err) {
    console.warn('[storage] Passing on hand-added games failed:', err instanceof Error ? err.message : err);
  }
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
  return (await readRemovedFriendGames()).removed;
}

/** As loadRemovedFriendGames; `complete` is false when the read failed: don't write over the list then. */
export async function readRemovedFriendGames(): Promise<{ removed: RemovedFriendGames; complete: boolean }> {
  const { value, ok } = await readChecked<RemovedFriendGames>(KEYS.removedFriendGames, isPlainObject);
  // Keep only per-friend lists, so one bad entry can't break Settings.
  const removed = Object.fromEntries(Object.entries(value ?? {}).filter(([, games]) => Array.isArray(games)));
  return { removed, complete: ok };
}

