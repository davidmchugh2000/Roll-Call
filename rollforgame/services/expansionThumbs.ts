/**
 * Pictures and popularity for the game page's Expansions list. Expansions in
 * a collection already carry a thumbnail; the rest, and every row's rating
 * count (how many people rated it on BGG, used to put popular ones first),
 * are looked up when the list is opened, a few rows at a time, and kept on
 * the device (an empty answer too, so a game with no picture is not asked
 * about again for a while).
 */
import { fetchThingDetails } from './bggApi';
import { createDeviceCache } from './deviceCache';
import { isCurrentEpoch, dataEpoch } from './dataEpoch';

export const THUMB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Retry a game BGG gave no picture for (or failed on) sooner than a month. */
export const NO_THUMB_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_CACHED = 1000;
/** Ids per /thing request (BGG's limit, as in bggApi). */
const THING_BATCH = 20;

export type ExpansionInfo = {
  /** '' when BGG has no picture. */
  thumbnail: string;
  /** People who rated it on BGG; 0 when none. */
  ratings: number;
  /** 0 when unknown. */
  year: number;
};

const isInfo = (v: unknown): v is ExpansionInfo =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as ExpansionInfo).thumbnail === 'string' &&
  typeof (v as ExpansionInfo).ratings === 'number' &&
  typeof (v as ExpansionInfo).year === 'number';

const infoCache = createDeviceCache<ExpansionInfo>('expInfo/v1', {
  ttlMs: THUMB_TTL_MS,
  maxEntries: MAX_CACHED,
  validate: isInfo,
});

/** BGG sometimes sends protocol-relative URLs ("//cf.geekdo-images.com/..."). */
export function thumbUri(url: string | undefined): string {
  if (!url) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

const isGameId = (id: string) => /^\d{1,9}$/.test(id);
const num = (s: unknown) => {
  const n = parseInt(String(s ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Picture, rating count and year for `ids`, by id: from the device cache when
 * fresh, else /thing requests for the rest (20 ids each). Never throws; a
 * failed lookup just leaves ids out. `isCancelled` (the list was closed)
 * stops it between batches, so it stops holding up the shared BGG queue.
 */
export async function getExpansionInfo(
  ids: string[],
  { isCancelled }: { isCancelled?: () => boolean } = {}
): Promise<Record<string, ExpansionInfo>> {
  const out: Record<string, ExpansionInfo> = {};
  const missing: string[] = [];
  for (const id of [...new Set(ids)].filter(isGameId)) {
    const hit = await infoCache.get(id).catch(() => null);
    if (hit?.fresh) out[id] = hit.value;
    else missing.push(id);
  }
  if (missing.length === 0) return out;

  const epoch = dataEpoch();
  // One request per BGG batch, so a batch that fails (fetchThingDetails logs
  // and skips it) is never mistaken for "these games have no picture".
  for (let i = 0; i < missing.length; i += THING_BATCH) {
    if (isCancelled?.()) break;
    const batch = missing.slice(i, i + THING_BATCH);
    let things: Awaited<ReturnType<typeof fetchThingDetails>> = [];
    try {
      things = await fetchThingDetails(batch, undefined, { isCancelled });
    } catch {
      continue;
    }
    // Nothing came back for this batch: failed or offline, so remember nothing.
    if (things.length === 0) continue;
    const got = new Map(
      things.map((t) => [
        String(t.id),
        { thumbnail: thumbUri(String(t.thumbnail ?? '')), ratings: num(t.usersrated), year: num(t.yearpublished) },
      ])
    );
    for (const id of batch) {
      const info = got.get(id) ?? { thumbnail: '', ratings: 0, year: 0 };
      out[id] = info;
      if (!isCurrentEpoch(epoch)) continue;
      await infoCache
        .set(id, info, info.thumbnail ? undefined : { ttlMs: NO_THUMB_TTL_MS })
        .catch(() => undefined);
    }
  }
  return out;
}
