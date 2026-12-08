/**
 * Tiny pictures for the game page's Expansions list. Expansions in a
 * collection already carry a thumbnail; the ones known only from BGG's links
 * are looked up when the list is opened, only for the rows on screen, and
 * kept on the device (an empty answer too, so a game with no picture is not
 * asked about again for a while).
 */
import { fetchThingDetails } from './bggApi';
import { createDeviceCache } from './deviceCache';
import { isCurrentEpoch, dataEpoch } from './dataEpoch';

export const THUMB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Retry a game BGG gave no picture for (or failed on) sooner than a month. */
export const NO_THUMB_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_CACHED = 1000;

const thumbCache = createDeviceCache<string>('expThumb/v1', {
  ttlMs: THUMB_TTL_MS,
  maxEntries: MAX_CACHED,
  validate: (v) => typeof v === 'string',
});

/** BGG sometimes sends protocol-relative URLs ("//cf.geekdo-images.com/..."). */
export function thumbUri(url: string | undefined): string {
  if (!url) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

const isGameId = (id: string) => /^\d{1,9}$/.test(id);

/**
 * Thumbnails for `ids`, by id: from the device cache when fresh, else one
 * /thing request for the rest (BGG answers 20 ids per batch). Ids with no
 * picture map to ''. Never throws; a failed lookup just leaves ids out.
 */
export async function getExpansionThumbs(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const id of [...new Set(ids)].filter(isGameId)) {
    const hit = await thumbCache.get(id).catch(() => null);
    if (hit?.fresh) out[id] = hit.value;
    else missing.push(id);
  }
  if (missing.length === 0) return out;

  const epoch = dataEpoch();
  let things: Awaited<ReturnType<typeof fetchThingDetails>> = [];
  try {
    things = await fetchThingDetails(missing);
  } catch {
    return out;
  }
  const got = new Map(things.map((t) => [String(t.id), thumbUri(String(t.thumbnail ?? ''))]));
  // Nothing came back at all: likely offline, so don't remember "no picture".
  const answered = got.size > 0;
  for (const id of missing) {
    const uri = got.get(id);
    if (uri !== undefined) out[id] = uri;
    if (!answered || !isCurrentEpoch(epoch)) continue;
    await thumbCache
      .set(id, uri ?? '', uri ? undefined : { ttlMs: NO_THUMB_TTL_MS })
      .catch(() => undefined);
  }
  return out;
}
