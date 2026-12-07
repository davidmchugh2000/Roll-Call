import { parseCollection, parseThings, complexityLabel, parseRating } from './xmlParser';
import type { GameEntry, BGGCollectionItem, BGGThingItem } from '@/types/bgg';
import { getBggToken } from './bggToken';

const BASE_URL = 'https://boardgamegeek.com/xmlapi2';
const BATCH_SIZE = 20;
const MAX_RETRIES = 7;
const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 30000;

export type BGGResult = { status: number; body: string };

/** Thrown for responses that must never be treated as data. */
export class BGGError extends Error {
  constructor(message: string, public readonly status?: number, public readonly retryable = false) {
    super(message);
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

async function fetchWithRetry(
  url: string,
  retries = MAX_RETRIES,
  timeoutMs?: number,
  onQueued?: () => void
): Promise<string> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const xml = checkBGGResponse(await fetchBGG(url, timeoutMs));
      if (xml !== null) return xml;
      // 202: BGG is building the collection; tell the caller once per wait.
      onQueued?.();
      lastError = new BGGError('BGG collection still queued after max retries', 202);
    } catch (err) {
      if (!(err instanceof BGGError) || !err.retryable) throw err;
      lastError = err;
    }
    if (attempt < retries) await delay(backoffMs(attempt));
  }
  throw lastError instanceof Error ? lastError : new BGGError('BGG fetch failed after max retries');
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type CollectionFetchOptions = {
  /** Called each time BGG answers 202 ("preparing your collection"); it is retried. */
  onQueued?: () => void;
};

export async function fetchCollection(username: string, options: CollectionFetchOptions = {}): Promise<BGGCollectionItem[]> {
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&excludesubtype=boardgameexpansion&stats=1`;
  const xml = await fetchWithRetry(url, MAX_RETRIES, undefined, options.onQueued);
  return parseCollection(xml).filter((item) => item.own);
}

export async function fetchExpansions(username: string, options: CollectionFetchOptions = {}): Promise<BGGCollectionItem[]> {
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&subtype=boardgameexpansion&stats=1`;
  const xml = await fetchWithRetry(url, MAX_RETRIES, undefined, options.onQueued);
  return parseCollection(xml).filter((item) => item.own);
}

/** onProgress(done, total) runs after each batch of 20 ids, failed or not. */
export async function fetchThingDetails(
  ids: string[],
  onProgress?: (done: number, total: number) => void
): Promise<BGGThingItem[]> {
  const results: BGGThingItem[] = [];

  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE);
    const url = `${BASE_URL}/thing?id=${batch.join(',')}&stats=1`;
    try {
      const xml = await fetchWithRetry(url);
      results.push(...parseThings(xml));
    } catch (err) {
      console.warn('[BGG] /thing fetch failed:', err instanceof Error ? err.message : err);
    }
    onProgress?.(Math.min(i + BATCH_SIZE, ids.length), ids.length);

    if (i + BATCH_SIZE < ids.length) {
      await delay(500);
    }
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
  const xml = await fetchWithRetry(url, options.retries ?? MAX_RETRIES, options.timeoutMs);

  const { XMLParser } = await import('fast-xml-parser');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '_',
    isArray: (name) => name === 'item',
  });
  const parsed = parser.parse(xml);
  const items = parsed?.items?.item ?? [];

  return items.slice(0, 20).map((item: any) => ({
    id: String(item._id ?? ''),
    name: String(item.name?._value ?? item.name ?? ''),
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

export function mergeCollectionWithDetails(
  collectionItems: BGGCollectionItem[],
  thingItems: BGGThingItem[],
  source: GameEntry['source'],
  friendUsername?: string,
  existingEntries?: Map<string, GameEntry>
): GameEntry[] {
  const thingMap = new Map(thingItems.map((t) => [t.id, t]));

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
        title: col.name || existing.title,
        thumbnail: col.thumbnail || existing.thumbnail,
        image: col.image || existing.image,
        isExpansion,
        source,
        friendUsername,
      };
    }

    const minPlayers = parseInt(col.minplayers || thing?.minplayers || '1', 10);
    const maxPlayers = parseInt(col.maxplayers || thing?.maxplayers || '1', 10);
    const minPlaytime = parseInt(col.minplaytime || thing?.minplaytime || '0', 10);
    const maxPlaytime = parseInt(col.maxplaytime || thing?.maxplaytime || '0', 10);
    const avgWeight = parseFloat(
      thing?.averageweight || col.averageweight || '0'
    );

    const parentLink = thing?.links.find(
      (l) => l.type === 'boardgameexpansion' && l.inbound
    );
    const expansionLinks = thing?.links
      .filter((l) => l.type === 'boardgameexpansion' && !l.inbound)
      .map((l) => l.id) ?? [];

    return {
      bggId: col.objectid,
      title: col.name || String(thing?.name ?? ''),
      thumbnail: col.thumbnail || thing?.thumbnail || '',
      image: col.image || thing?.image || '',
      minPlayers: isNaN(minPlayers) ? 1 : minPlayers,
      maxPlayers: isNaN(maxPlayers) ? 1 : maxPlayers,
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
      enabled: existing?.enabled ?? true,
      source,
      friendUsername,
    };
  });
}
