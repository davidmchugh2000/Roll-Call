/**
 * BGG details for any game (not just ones in a collection), for the catalog
 * game page. Fetched with the existing /thing client and kept on the device
 * for a week, so repeat visits cost BGG nothing and work offline.
 */
import { fetchThingDetails } from './bggApi';
import { complexityLabel, parseRating, parseRatingCount } from './xmlParser';
import { decodeEntityRefs } from './htmlEntities';
import { cachedFetch, createDeviceCache, type Fetched } from './deviceCache';
import type { BGGThingItem, ComplexityLabel, PlayerPollEntry } from '@/types/bgg';

export const DETAILS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHED = 100;
/**
 * BGG's description is kept whole (review L11: it was cut at 4,000 chars,
 * an edit of BGG's text). This only guards the device cache against junk;
 * real descriptions are far shorter.
 */
const MAX_DESCRIPTION = 30000;
const MAX_NAMES = 6;
/** Guards the device cache; no game lists anywhere near this many mechanics. */
const MAX_MECHANICS = 50;
/** Guards the device cache; the busiest base games have a couple of hundred expansions. */
const MAX_EXPANSIONS = 400;
/** BGG's poll stops a little past the box's max; this only guards against junk. */
const MAX_POLL_ENTRIES = 40;
/**
 * How long to wait for BGG in total. fetchThingDetails retries for minutes
 * when offline; screens should hear about a failure well before that. A guess.
 */
export const FETCH_TIMEOUT_MS = 12000;

export type CatalogDetailsErrorKind = 'invalid' | 'timeout' | 'failed';

export class CatalogDetailsError extends Error {
  constructor(message: string, public readonly kind: CatalogDetailsErrorKind) {
    super(message);
    this.name = 'CatalogDetailsError';
  }
}

export type CatalogDetails = {
  id: string;
  name: string;
  year: number;
  image: string;
  thumbnail: string;
  minPlayers: number;
  maxPlayers: number;
  minPlaytime: number;
  maxPlaytime: number;
  weight: number;
  complexity: ComplexityLabel | null;
  /** BGG average rating, 1 to 10. Optional: missing when BGG has none, and in details cached before it was kept. */
  rating?: number;
  /** How many people rated it on BGG; missing in details cached before it was kept. */
  ratingCount?: number;
  description: string;
  /** Player counts most voters call "Best", e.g. ["3", "4"]. */
  bestWith: string[];
  /** Player counts more voters recommend than not. */
  recommendedWith: string[];
  /**
   * The raw "suggested number of players" votes, for the player count bars.
   * Optional: details cached before it was kept don't have it, and the card
   * falls back to bestWith / recommendedWith.
   */
  playerPollData?: PlayerPollEntry[];
  designers: string[];
  categories: string[];
  mechanics: string[];
  /**
   * Every mechanic, for comparing games (`mechanics` is the short list the
   * page shows). Optional: details cached before it was kept don't have it.
   */
  allMechanics?: string[];
  isExpansion: boolean;
  baseGame: { id: string; name: string } | null;
  /**
   * The game's expansions from BGG's links (id and name). Optional: details
   * cached before it was kept don't have it, and the page falls back to the
   * collections.
   */
  expansions?: { id: string; name: string }[];
};

/**
 * Decodes the HTML entities BGG leaves in descriptions (&#10; for newlines
 * etc.). Named entities are looked up case-sensitively in the full HTML 4
 * table, so &Eacute;tienne stays "Étienne" and &ntilde;, &euro; and the like
 * are decoded (review M14); BGG's text must be shown as written. An unknown
 * name is left as it is.
 */
export function decodeEntities(text: string): string {
  return decodeEntityRefs(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function trimText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max * 0.8 ? space : max).trimEnd()}…`;
}

/**
 * Summarizes the "suggested number of players" poll. Counts with few votes
 * are ignored so one or two voters don't decide it.
 */
export function playerCountSummary(
  poll: PlayerPollEntry[],
  minVotes = 5
): { bestWith: string[]; recommendedWith: string[] } {
  const bestWith: string[] = [];
  const recommendedWith: string[] = [];
  for (const p of poll ?? []) {
    if (!p) continue;
    const total = p.best + p.recommended + p.notRecommended;
    if (total < minVotes) continue;
    if (p.best >= p.recommended && p.best >= p.notRecommended) bestWith.push(p.numPlayers);
    if (p.best + p.recommended > p.notRecommended) recommendedWith.push(p.numPlayers);
  }
  return { bestWith, recommendedWith };
}

/** Poll entries worth keeping: a player count and three vote counts that are numbers. */
export function cleanPlayerPoll(poll: unknown): PlayerPollEntry[] {
  if (!Array.isArray(poll)) return [];
  const votes = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null);
  const out: PlayerPollEntry[] = [];
  for (const p of poll.slice(0, MAX_POLL_ENTRIES)) {
    if (!p || typeof p !== 'object') continue;
    const e = p as Record<string, unknown>;
    const numPlayers = String(e.numPlayers ?? '').trim();
    const best = votes(e.best);
    const recommended = votes(e.recommended);
    const notRecommended = votes(e.notRecommended);
    if (!numPlayers || best === null || recommended === null || notRecommended === null) continue;
    out.push({ numPlayers, best, recommended, notRecommended });
  }
  return out;
}

const int = (s: unknown, fallback = 0) => {
  const n = parseInt(String(s ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
};

/** A count or minutes: never negative. */
const count = (s: unknown) => Math.max(0, int(s));

/** Ranges sometimes arrive backwards (min above max). */
function ordered(a: number, b: number): [number, number] {
  return b > 0 && a > b ? [b, a] : [a, b];
}

export function toCatalogDetails(thing: BGGThingItem): CatalogDetails {
  const weight = Math.max(0, parseFloat(thing.averageweight) || 0);
  const links = Array.isArray(thing.links) ? thing.links.filter(Boolean) : [];
  const linkNames = (type: string, max = MAX_NAMES) =>
    links.filter((l) => l.type === type && !l.inbound).slice(0, max).map((l) => String(l.value ?? ''));
  const base = links.find((l) => l.type === 'boardgameexpansion' && l.inbound);
  const [minPlayers, maxPlayers] = ordered(count(thing.minplayers), count(thing.maxplayers));
  const [minPlaytime, maxPlaytime] = ordered(count(thing.minplaytime), count(thing.maxplaytime));
  const name = Array.isArray(thing.name) ? thing.name[0] : thing.name;
  const poll = cleanPlayerPoll(thing.playerPollData);
  const isExpansionThing = thing.type === 'boardgameexpansion';
  return {
    id: String(thing.id),
    name: typeof name === 'string' ? name : '',
    year: int(thing.yearpublished),
    image: typeof thing.image === 'string' ? thing.image : '',
    thumbnail: typeof thing.thumbnail === 'string' ? thing.thumbnail : '',
    minPlayers,
    maxPlayers,
    minPlaytime,
    maxPlaytime,
    weight,
    complexity: weight > 0 ? complexityLabel(weight) : null,
    rating: parseRating(thing.average),
    ratingCount: parseRatingCount(thing.usersrated),
    description: trimText(decodeEntities(typeof thing.description === 'string' ? thing.description : ''), MAX_DESCRIPTION),
    ...playerCountSummary(poll),
    playerPollData: poll,
    designers: linkNames('boardgamedesigner'),
    categories: linkNames('boardgamecategory'),
    mechanics: linkNames('boardgamemechanic'),
    allMechanics: linkNames('boardgamemechanic', MAX_MECHANICS),
    isExpansion: isExpansionThing,
    expansions: isExpansionThing
      ? []
      : links
          .filter((l) => l.type === 'boardgameexpansion' && !l.inbound && l.id != null && String(l.value ?? '').trim())
          .slice(0, MAX_EXPANSIONS)
          .map((l) => ({ id: String(l.id), name: String(l.value) })),
    baseGame: base ? { id: String(base.id), name: String(base.value ?? '') } : null,
  };
}

/** True when a value read back from the device cache has the shape the page relies on. */
export function isCatalogDetails(v: unknown): v is CatalogDetails {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.id === 'string' &&
    typeof d.name === 'string' &&
    typeof d.description === 'string' &&
    typeof d.image === 'string' &&
    ['year', 'minPlayers', 'maxPlayers', 'minPlaytime', 'maxPlaytime', 'weight'].every((k) => typeof d[k] === 'number') &&
    ['bestWith', 'recommendedWith', 'designers', 'categories', 'mechanics'].every((k) => Array.isArray(d[k])) &&
    typeof d.isExpansion === 'boolean' &&
    (d.allMechanics === undefined || Array.isArray(d.allMechanics)) &&
    (d.playerPollData === undefined || Array.isArray(d.playerPollData)) &&
    (d.expansions === undefined ||
      (Array.isArray(d.expansions) &&
        d.expansions.every((e) => !!e && typeof e.id === 'string' && typeof e.name === 'string')))
  );
}

/**
 * The fullest mechanic list known for a game, from its details or the
 * collection entry: older cached details only have the first few.
 */
export function fullMechanics(details: CatalogDetails | null | undefined, local: string[] = []): string[] {
  const known = details?.allMechanics ?? details?.mechanics ?? [];
  return local.length > known.length ? local : known;
}

export function formatPlayers(min: number, max: number): string {
  if (!min && !max) return 'Unknown';
  if (min === max || !max) return `${min} ${min === 1 ? 'player' : 'players'}`;
  return `${min}–${max} players`;
}

/**
 * Poll player counts as a short list, runs joined: ["1","2","3","5"] ->
 * "1–3, 5". Counts that aren't plain numbers (BGG's "8+") are kept as-is at
 * the end; duplicates are dropped.
 */
export function formatCountList(counts: string[]): string {
  const nums = [...new Set(counts.map((c) => String(c).trim()).filter((c) => /^\d+$/.test(c)).map(Number))].sort((a, b) => a - b);
  const others = [...new Set(counts.map((c) => String(c).trim()).filter((c) => c && !/^\d+$/.test(c)))];
  const parts: string[] = [];
  for (let i = 0; i < nums.length; ) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    parts.push(j > i ? `${nums[i]}–${nums[j]}` : String(nums[i]));
    i = j + 1;
  }
  return [...parts, ...others].join(', ');
}

export function formatPlaytime(min: number, max: number): string {
  if (!min && !max) return 'Unknown';
  if (min === max || !max) return `${min} min`;
  if (!min) return `${max} min`;
  return `${min}–${max} min`;
}

const isGameId = (id: string) => /^\d{1,9}$/.test(id);

async function fetchCatalogDetails(id: string, timeoutMs: number): Promise<CatalogDetails> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CatalogDetailsError('BGG took too long to answer', 'timeout')), timeoutMs);
  });
  // fetchThingDetails logs and swallows errors, returning nothing, and it can
  // keep retrying after the deadline passes (its result is then ignored).
  const request = (async () => fetchThingDetails([id]))();
  request.catch(() => undefined);
  try {
    const things = await Promise.race([request, deadline]);
    const thing = Array.isArray(things) ? things.find((t) => t && String(t.id) === id) : undefined;
    if (!thing) throw new CatalogDetailsError("Couldn't load this game from BGG", 'failed');
    const details = toCatalogDetails(thing);
    // A game with no name is a broken response, not something to keep for a week.
    if (!details.name.trim()) throw new CatalogDetailsError('BGG sent a game without a name', 'failed');
    return details;
  } catch (err) {
    if (err instanceof CatalogDetailsError) throw err;
    throw new CatalogDetailsError(err instanceof Error ? err.message : "Couldn't load this game from BGG", 'failed');
  } finally {
    clearTimeout(timer);
  }
}

const detailsCache = createDeviceCache<CatalogDetails>('bggThing/v1', {
  ttlMs: DETAILS_TTL_MS,
  maxEntries: MAX_CACHED,
  validate: isCatalogDetails,
});

/** Whatever is cached for a game, fresh or not, without touching the network. */
export async function getCachedCatalogDetails(id: string): Promise<CatalogDetails | null> {
  if (!isGameId(id)) return null;
  return (await detailsCache.get(id))?.value ?? null;
}

/**
 * Details for a game, from the device cache when under a week old. Gives up
 * after FETCH_TIMEOUT_MS; a failed or malformed answer is never cached, and
 * older cached details come back marked stale instead. Offline, BGG requests
 * retry for a while in the background, so screens should show
 * getCachedCatalogDetails() first and call this alongside.
 */
export async function getCatalogDetails(
  id: string,
  opts: { force?: boolean; timeoutMs?: number } = {}
): Promise<Fetched<CatalogDetails>> {
  // BGG ids are plain integers; anything else is a mangled deep link and
  // would otherwise be pasted into the request URL.
  if (!isGameId(id)) throw new CatalogDetailsError(`Not a BGG game id: ${id}`, 'invalid');
  // Details saved before the app read expansions have none listed; a base
  // game's are fetched again rather than showing no expansions for a week.
  // The same for a mechanic list that was cut off.
  const hit = opts.force ? null : await detailsCache.get(id).catch(() => null);
  const noExpansions = !!hit && !hit.value.isExpansion && hit.value.expansions === undefined;
  const cutMechanics = !!hit && hit.value.allMechanics === undefined && hit.value.mechanics.length >= MAX_NAMES;
  return cachedFetch(detailsCache, id, () => fetchCatalogDetails(id, opts.timeoutMs ?? FETCH_TIMEOUT_MS), {
    force: opts.force || noExpansions || cutMechanics,
  });
}
