/**
 * BGG details for any game (not just ones in a collection), for the catalog
 * game page. Fetched with the existing /thing client and kept on the device
 * for a week, so repeat visits cost BGG nothing and work offline.
 */
import { fetchThingDetails } from './bggApi';
import { complexityLabel } from './xmlParser';
import { cachedFetch, createDeviceCache, type Fetched } from './deviceCache';
import type { BGGThingItem, ComplexityLabel, PlayerPollEntry } from '@/types/bgg';

export const DETAILS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHED = 100;
const MAX_DESCRIPTION = 4000;
const MAX_NAMES = 6;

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
  description: string;
  /** Player counts most voters call "Best", e.g. ["3", "4"]. */
  bestWith: string[];
  /** Player counts more voters recommend than not. */
  recommendedWith: string[];
  designers: string[];
  categories: string[];
  mechanics: string[];
  isExpansion: boolean;
  baseGame: { id: string; name: string } | null;
};

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  bull: '•',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  eacute: 'é',
  egrave: 'è',
  aacute: 'á',
  ouml: 'ö',
  uuml: 'ü',
  auml: 'ä',
  times: '×',
};

/** Decodes the HTML entities BGG leaves in descriptions (&#10; for newlines etc.). */
export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => safeFromCodePoint(parseInt(hex, 16), m))
    .replace(/&#(\d+);/g, (m, dec) => safeFromCodePoint(parseInt(dec, 10), m))
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED[name.toLowerCase()] ?? m)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function safeFromCodePoint(code: number, fallback: string): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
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
  for (const p of poll) {
    const total = p.best + p.recommended + p.notRecommended;
    if (total < minVotes) continue;
    if (p.best >= p.recommended && p.best >= p.notRecommended) bestWith.push(p.numPlayers);
    if (p.best + p.recommended > p.notRecommended) recommendedWith.push(p.numPlayers);
  }
  return { bestWith, recommendedWith };
}

const int = (s: string, fallback = 0) => {
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : fallback;
};

export function toCatalogDetails(thing: BGGThingItem): CatalogDetails {
  const weight = parseFloat(thing.averageweight) || 0;
  const linkNames = (type: string) =>
    thing.links.filter((l) => l.type === type && !l.inbound).slice(0, MAX_NAMES).map((l) => l.value);
  const base = thing.links.find((l) => l.type === 'boardgameexpansion' && l.inbound);
  return {
    id: thing.id,
    name: Array.isArray(thing.name) ? thing.name[0] ?? '' : thing.name,
    year: int(thing.yearpublished),
    image: thing.image,
    thumbnail: thing.thumbnail,
    minPlayers: int(thing.minplayers),
    maxPlayers: int(thing.maxplayers),
    minPlaytime: int(thing.minplaytime),
    maxPlaytime: int(thing.maxplaytime),
    weight,
    complexity: weight > 0 ? complexityLabel(weight) : null,
    description: trimText(decodeEntities(thing.description), MAX_DESCRIPTION),
    ...playerCountSummary(thing.playerPollData),
    designers: linkNames('boardgamedesigner'),
    categories: linkNames('boardgamecategory'),
    mechanics: linkNames('boardgamemechanic'),
    isExpansion: thing.type === 'boardgameexpansion',
    baseGame: base ? { id: base.id, name: base.value } : null,
  };
}

export function formatPlayers(min: number, max: number): string {
  if (!min && !max) return 'Unknown';
  if (min === max || !max) return `${min} ${min === 1 ? 'player' : 'players'}`;
  return `${min}–${max} players`;
}

export function formatPlaytime(min: number, max: number): string {
  if (!min && !max) return 'Unknown';
  if (min === max || !max) return `${min} min`;
  if (!min) return `${max} min`;
  return `${min}–${max} min`;
}

async function fetchCatalogDetails(id: string): Promise<CatalogDetails> {
  // fetchThingDetails logs and swallows errors, returning nothing.
  const [thing] = await fetchThingDetails([id]);
  if (!thing) throw new Error('Could not load this game from BGG');
  return toCatalogDetails(thing);
}

const detailsCache = createDeviceCache<CatalogDetails>('bggThing/v1', {
  ttlMs: DETAILS_TTL_MS,
  maxEntries: MAX_CACHED,
});

/** Whatever is cached for a game, fresh or not, without touching the network. */
export async function getCachedCatalogDetails(id: string): Promise<CatalogDetails | null> {
  return (await detailsCache.get(id))?.value ?? null;
}

/**
 * Details for a game, from the device cache when under a week old. Offline,
 * BGG requests retry for a while before giving up, so screens should show
 * getCachedCatalogDetails() first and call this in the background.
 */
export function getCatalogDetails(id: string, opts: { force?: boolean } = {}): Promise<Fetched<CatalogDetails>> {
  return cachedFetch(detailsCache, id, () => fetchCatalogDetails(id), opts);
}
