import { XMLParser } from 'fast-xml-parser';
import { parseCollection, parsePlaysPage, parseThings, type PlaysPage, complexityLabel, parseRating, parseRatingCount, decodeHtml } from './xmlParser';
import type { GameEntry, BGGCollectionItem, BGGThingItem } from '@/types/bgg';
import { getBggToken } from './bggToken';

const BASE_URL = 'https://boardgamegeek.com/xmlapi2';
const BATCH_SIZE = 20;
const MAX_RETRIES = 7;
const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 30000;

/** Least time between the starts of two BGG requests (BGG asks clients to go easy). */
export const BGG_REQUEST_GAP_MS = 1000;

export type BGGResult = { status: number; body: string };

/**
 * A queue that runs tasks one at a time, in the order they were added, with
 * each start at least `gapMs` after the previous start. A failed task doesn't
 * stop the queue. The wait is capped at `gapMs`, so a clock change can't
 * stall it. `now` and `sleep` are for tests.
 */
export function createRequestQueue(
  gapMs: number,
  now: () => number = () => Date.now(),
  sleep: (ms: number) => Promise<void> = delay
) {
  let tail: Promise<unknown> = Promise.resolve();
  let lastStart: number | null = null;
  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = async () => {
      if (lastStart !== null) {
        const wait = Math.min(gapMs, lastStart + gapMs - now());
        if (wait > 0) await sleep(wait);
      }
      lastStart = now();
      return task();
    };
    const result = tail.then(run, run);
    tail = result.catch(() => undefined);
    return result;
  };
}

/**
 * The one BGG queue for the app: collection, expansion and /thing requests
 * (syncs, friends and game pages alike) go through it, about one a second.
 * Each attempt queues on its own, so a retry's backoff doesn't hold others up.
 * The online search is left out so typing doesn't wait behind a long sync.
 */
const bggQueue = createRequestQueue(BGG_REQUEST_GAP_MS);


/** Thrown for responses that must never be treated as data. */
/**
 * Replaces the BGG token in text that may be logged or shown (review M6). The
 * app never puts it in a message itself; this guards against one echoed back
 * in an error body or a platform network error.
 */
export function redactToken(text: string): string {
  const token = getBggToken();
  return token && token.length >= 4 ? text.split(token).join('[token]') : text;
}

export class BGGError extends Error {
  constructor(message: string, public readonly status?: number, public readonly retryable = false) {
    super(redactToken(message));
    this.name = 'BGGError';
  }
}

async function fetchBGG(url: string, timeoutMs = 30000): Promise<BGGResult> {
  const headers: Record<string, string> = {};
  // Only ever send the token to BGG itself.
  if (url.startsWith(`${BASE_URL}/`)) {
    headers['Authorization'] = `Bearer ${getBggToken()}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // The timer covers the body too, so a stalled response.text() cannot hang.
    const response = await fetch(url, { headers, signal: controller.signal });
    const body = await response.text();
    return { status: response.status, body };
  } catch (err) {
    // Network errors and timeouts are worth retrying.
    throw new BGGError(err instanceof Error ? err.message : 'Network error', undefined, true);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Turns a raw BGG response into XML, or throws. Exported for tests.
 * Returns null when BGG has queued the request (HTTP 202 or the
 * "accepted" message) and the caller should wait and retry.
 */
export function checkBGGResponse({ status, body }: BGGResult): string | null {
  const trimmed = body.trimStart();
  if (status === 202 || body.includes('Your request for this collection has been accepted')) {
    return null;
  }
  if (status === 401) {
    throw new BGGError('BGG authentication failed — check your BGG token', status);
  }
  if (status === 429) {
    throw new BGGError('BGG rate limit hit (429)', status, true);
  }
  if (status >= 500) {
    throw new BGGError(`BGG server error (${status})`, status, true);
  }
  if (trimmed.toLowerCase().startsWith('<!doctype') || trimmed.startsWith('<html')) {
    throw new BGGError(`BGG returned HTML (status ${status}) — possibly Cloudflare blocked`, status, true);
  }
  if (status < 200 || status >= 300) {
    throw new BGGError(`BGG request failed (${status})`, status);
  }
  // BGG reports bad usernames, bad ids etc. as 200 with an <errors> or <error> body.
  const errMatch = /<errors?\b[^>]*>[\s\S]*?<message>([\s\S]*?)<\/message>/i.exec(trimmed);
  if (errMatch || /^(<\?xml[^>]*>\s*)?<(errors?|div class="messagebox error")\b/i.test(trimmed)) {
    throw new BGGError(`BGG error: ${errMatch?.[1]?.trim() || 'unknown error'}`, status);
  }
  return body;
}

/** Exponential backoff with jitter: ~2s, 4s, 8s, 16s, capped at 30s. */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);
  return Math.round(base / 2 + random() * (base / 2));
}

type RetryOptions = {
  retries?: number;
  timeoutMs?: number;
  /** Called on each 202 answer. */
  onQueued?: () => void;
  /** Go through the shared BGG queue (default true). */
  queued?: boolean;
  /**
   * Stop retrying once requests have failed for this long in a row, for when
   * someone is watching. BGG saying "preparing" (202) or "slow down" (429)
   * isn't a failure here: those keep the full wait.
   */
  giveUpAfterMs?: number;
  /** Nobody wants the answer anymore: don't ask BGG again. */
  isCancelled?: () => boolean;
};

async function fetchWithRetry(
  url: string,
  { retries = MAX_RETRIES, timeoutMs, onQueued, queued = true, giveUpAfterMs = Infinity, isCancelled }: RetryOptions = {}
): Promise<string> {
  let lastError: unknown = null;
  let failingSince: number | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (isCancelled?.()) throw new BGGError('BGG request cancelled');
    const started = Date.now();
    try {
      const res = await (queued ? bggQueue(() => fetchBGG(url, timeoutMs)) : fetchBGG(url, timeoutMs));
      const xml = checkBGGResponse(res);
      if (xml !== null) return xml;
      // 202: BGG is building the collection; tell the caller once per wait.
      onQueued?.();
      lastError = new BGGError('BGG collection still queued after max retries', 202);
      failingSince = null;
    } catch (err) {
      if (!(err instanceof BGGError) || !err.retryable) throw err;
      lastError = err;
      failingSince = err.status === 429 ? null : failingSince ?? started;
    }
    const patience: number = failingSince === null ? Infinity : failingSince + giveUpAfterMs - Date.now();
    if (patience <= 0) break;
    if (attempt < retries) await delay(Math.min(backoffMs(attempt), patience));
  }
  throw lastError instanceof Error ? lastError : new BGGError('BGG fetch failed after max retries');
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** onQueued is called each time BGG answers 202 ("preparing your collection"); it is retried. */
export type CollectionFetchOptions = Pick<RetryOptions, 'onQueued' | 'giveUpAfterMs' | 'isCancelled'>;

/** BGG answered that there is no such username. */
export function isUnknownUserError(err: unknown): boolean {
  return err instanceof Error && /invalid username/i.test(err.message);
}

/** Why a collection couldn't be loaded, in words for the screen. */
export function collectionErrorText(err: unknown, username: string): string {
  if (isUnknownUserError(err)) return `BGG has no user called ${username}. Check the spelling.`;
  if (err instanceof BGGError) {
    if (err.status === undefined) return "Can't reach BoardGameGeek. Check your internet connection, or try again later.";
    if (err.status === 202) return 'BoardGameGeek is still preparing your collection. Try again in a minute.';
    if (err.retryable) return 'BoardGameGeek is having trouble right now. Try again in a few minutes.';
  }
  return err instanceof Error ? err.message : 'Unknown error';
}

export async function fetchCollection(username: string, options: CollectionFetchOptions = {}): Promise<BGGCollectionItem[]> {
  // own=1: only owned games (the app rolls from what's on the shelf); BGG
  // answers with less, and the own check below stays as a guard.
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&own=1&excludesubtype=boardgameexpansion&stats=1`;
  const xml = await fetchWithRetry(url, options);
  return parseCollection(xml).filter((item) => item.own);
}

export async function fetchExpansions(username: string, options: CollectionFetchOptions = {}): Promise<BGGCollectionItem[]> {
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&own=1&subtype=boardgameexpansion&stats=1`;
  const xml = await fetchWithRetry(url, options);
  return parseCollection(xml).filter((item) => item.own);
}

/**
 * The user's BGG wishlist: base games and expansions, any priority. Stats
 * bring players, play time, rating and rank for sorting and filtering (BGG
 * leaves complexity out: see wishlistWeights.ts). The wishlist check below is a guard, as own is above.
 */
export async function fetchWishlistItems(username: string, options: CollectionFetchOptions = {}): Promise<BGGCollectionItem[]> {
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&wishlist=1&stats=1`;
  const xml = await fetchWithRetry(url, { onQueued: options.onQueued });
  return parseCollection(xml).filter((item) => item.wishlist);
}

/**
 * One page (100) of the plays a user logged on BGG, newest first; with
 * `mindate` (YYYY-MM-DD) only those from that day on. Read only: the app
 * never sends plays to BGG.
 */
export async function fetchPlaysPage(
  username: string,
  page: number,
  { mindate, isCancelled }: { mindate?: string; isCancelled?: () => boolean } = {}
): Promise<PlaysPage> {
  const from = mindate ? `&mindate=${mindate}` : '';
  const xml = await fetchWithRetry(`${BASE_URL}/plays?username=${encodeURIComponent(username)}${from}&page=${page}`, { retries: 3, isCancelled });
  const plays = parsePlaysPage(xml);
  // An error page must never pass for "no plays".
  if (!plays) throw new BGGError("BGG's answer has no list of plays");
  return plays;
}

/** onProgress(done, total) runs after each batch of 20 ids, failed or not. */
export async function fetchThingDetails(
  ids: string[],
  onProgress?: (done: number, total: number) => void,
  { isCancelled }: { isCancelled?: () => boolean } = {}
): Promise<BGGThingItem[]> {
  const results: BGGThingItem[] = [];

  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    // The caller no longer wants the answer (a sync from before "Delete all
    // my data"): stop, so its batches don't hold up the shared BGG queue.
    if (isCancelled?.()) break;
    const batch = ids.slice(i, i + BATCH_SIZE);
    const url = `${BASE_URL}/thing?id=${batch.join(',')}&stats=1`;
    try {
      const xml = await fetchWithRetry(url);
      results.push(...parseThings(xml));
    } catch (err) {
      console.warn('[BGG] /thing fetch failed:', redactToken(err instanceof Error ? err.message : String(err)));
    }
    // Batches are spaced by the shared queue (about one request a second).
    onProgress?.(Math.min(i + BATCH_SIZE, ids.length), ids.length);
  }

  return results;
}

export type SearchOptions = { retries?: number; timeoutMs?: number };

/** Defaults are the usual patient retry loop; callers can ask to fail fast. */
export async function searchGames(
  query: string,
  options: SearchOptions = {}
): Promise<{ id: string; name: string; year: string }[]> {
  const url = `${BASE_URL}/search?query=${encodeURIComponent(query)}&type=boardgame,boardgameexpansion&exact=0`;
  const xml = await fetchWithRetry(url, { retries: options.retries, timeoutMs: options.timeoutMs, queued: false });

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '_',
    parseTagValue: false,
    isArray: (name) => name === 'item',
  });
  const parsed = parser.parse(xml);
  const items = parsed?.items?.item ?? [];

  return items.slice(0, 20).map((item: any) => ({
    id: String(item._id ?? ''),
    name: decodeHtml(String(item.name?._value ?? item.name ?? '')),
    year: String(item.yearpublished?._value ?? ''),
  }));
}

/** True when every id has fresh /thing details or an existing entry to fall back on. */
export function hasAllDetails(
  ids: string[],
  thingItems: BGGThingItem[],
  existingEntries?: Map<string, GameEntry>
): boolean {
  const got = new Set(thingItems.map((t) => t.id));
  return ids.every((id) => got.has(id) || existingEntries?.has(id));
}

/** The first value that is a count above 0. */
function firstCount(...values: (string | undefined)[]): number | undefined {
  return values.map((v) => parseInt(v ?? '', 10)).find((n) => n > 0);
}

export function mergeCollectionWithDetails(
  collectionItems: BGGCollectionItem[],
  thingItems: BGGThingItem[],
  source: GameEntry['source'],
  friendUsername?: string,
  existingEntries?: Map<string, GameEntry>
): GameEntry[] {
  const thingMap = new Map(thingItems.map((t) => [t.id, t]));
  const ownedIds = new Set(collectionItems.map((c) => c.objectid));

  return collectionItems.map((col): GameEntry => {
    const thing = thingMap.get(col.objectid);
    const existing = existingEntries?.get(col.objectid);
    const isExpansion = col.subtype === 'boardgameexpansion';

    // If the /thing batch for this game failed, keep the details we already
    // had instead of saving weight 0 and no poll data.
    if (!thing && existing) {
      return {
        ...existing,
        userRating: parseRating(col.rating),
        bggRating: parseRating(col.average) ?? existing.bggRating,
        bggRatingCount: parseRatingCount(col.usersrated) ?? existing.bggRatingCount,
        title: col.name || existing.title,
        thumbnail: col.thumbnail || existing.thumbnail,
        image: col.image || existing.image,
        isExpansion,
        source,
        friendUsername,
      };
    }

    // BGG leaves these out, or sends 0, when it doesn't know: then the other answer, else 1.
    const minPlayers = firstCount(col.minplayers, thing?.minplayers) ?? 1;
    const maxPlayers = Math.max(minPlayers, firstCount(col.maxplayers, thing?.maxplayers) ?? 1);
    const minPlaytime = parseInt(col.minplaytime || thing?.minplaytime || '0', 10);
    const maxPlaytime = parseInt(col.maxplaytime || thing?.maxplaytime || '0', 10);
    const avgWeight = parseFloat(
      thing?.averageweight || col.averageweight || '0'
    );

    // An expansion can fit several games: use one that is in this collection, else the first.
    const parentLinks = thing?.links.filter((l) => l.type === 'boardgameexpansion' && l.inbound) ?? [];
    const parentLink = parentLinks.find((l) => ownedIds.has(l.id)) ?? parentLinks[0];
    const expansionLinks = thing?.links
      .filter((l) => l.type === 'boardgameexpansion' && !l.inbound)
      .map((l) => l.id) ?? [];

    return {
      bggId: col.objectid,
      title: col.name || String(thing?.name ?? ''),
      thumbnail: col.thumbnail || thing?.thumbnail || '',
      image: col.image || thing?.image || '',
      minPlayers,
      maxPlayers,
      minPlaytime: isNaN(minPlaytime) ? 0 : minPlaytime,
      maxPlaytime: isNaN(maxPlaytime) ? 0 : maxPlaytime,
      averageWeight: isNaN(avgWeight) ? 0 : avgWeight,
      complexityLabel: complexityLabel(isNaN(avgWeight) ? 0 : avgWeight),
      playerPollData: thing?.playerPollData ?? [],
      yearPublished: parseInt(col.yearpublished || thing?.yearpublished || '0', 10),
      description: thing?.description ?? '',
      isExpansion,
      parentGameId: parentLink?.id,
      parentGameTitle: parentLink?.value,
      expansionIds: expansionLinks,
      mechanisms: thing?.links.filter((l) => l.type === 'boardgamemechanic').map((l) => l.value) ?? [],
      userRating: parseRating(col.rating),
      bggRating: parseRating(col.average),
      bggRatingCount: parseRatingCount(col.usersrated),
      enabled: existing?.enabled ?? true,
      source,
      friendUsername,
    };
  });
}
