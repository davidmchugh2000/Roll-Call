/**
 * The user's BGG wishlist, shown on its own screen (app/wishlist.tsx), opened
 * from a gift button on the Collection tab while the Settings toggle
 * `showWishlist` is on (off by default, to keep the tab quiet). The toggle also
 * tags those games in Search (hooks/useWishlistIds.ts).
 *
 * Read only: the wishlist is kept on BGG, and this shows it. One BGG request
 * (/collection?wishlist=1) per user, cached on the device for 12 h in the
 * device cache (@rfg/cache/wishlist/...), so "Delete all my data" clears it.
 * Pull to refresh fetches again. Offline, the last copy shows, marked stale.
 *
 * Prices, when shown, are the same top-deal prices as Collection worth
 * (services/collectionWorth.ts), from its cache: one price per game per Deals
 * setting, fetched gently in batches.
 */
import { fetchWishlistItems } from '@/services/bggApi';
import { parseRating } from '@/services/xmlParser';
import { cachedFetch, createDeviceCache, type Fetched } from '@/services/deviceCache';
import { normalizeUsername } from '@/services/cache';
import type { BGGCollectionItem } from '@/types/bgg';

export type WishlistPriority = 1 | 2 | 3 | 4 | 5;

export type WishlistItem = {
  bggId: string;
  title: string;
  year: number;
  thumbnail: string;
  priority: WishlistPriority;
  /**
   * For sorting and filtering; 0 when BGG doesn't say. All four are missing
   * on lists saved before the wishlist could be sorted (see lacksStats).
   */
  minPlayers?: number;
  maxPlayers?: number;
  minPlaytime?: number;
  maxPlaytime?: number;
  /** BGG's average rating, 1 to 10; missing when it has none. */
  rating?: number;
  /** BGG's overall rank; missing when unranked (expansions always are). */
  rank?: number;
};

/** BGG's own names for the five wishlist priorities. */
export const PRIORITY_LABELS: Record<WishlistPriority, string> = {
  1: 'Must have',
  2: 'Love to have',
  3: 'Like to have',
  4: 'Thinking about it',
  5: "Don't buy this",
};

export const WISHLIST_TTL_MS = 12 * 60 * 60 * 1000;

const isBggId = (id: unknown): id is string => typeof id === 'string' && /^\d{1,9}$/.test(id);

/** A priority BGG might send as anything: 1-5, else 3 (BGG's default, "Like to have"). */
export function toPriority(v: unknown): WishlistPriority {
  const n = typeof v === 'number' ? v : Number.parseInt(String(v ?? ''), 10);
  return n >= 1 && n <= 5 && Number.isInteger(n) ? (n as WishlistPriority) : 3;
}

/** A count or minutes from BGG; 0 when missing. */
const count = (v: string) => Math.max(0, Number.parseInt(v, 10) || 0);

/** BGG collection rows to wishlist items: real ids only, each game once (its first row). */
export function toWishlistItems(rows: readonly BGGCollectionItem[]): WishlistItem[] {
  const seen = new Set<string>();
  const out: WishlistItem[] = [];
  for (const r of rows) {
    if (!isBggId(r.objectid) || seen.has(r.objectid)) continue;
    seen.add(r.objectid);
    const year = Number.parseInt(r.yearpublished, 10);
    out.push({
      bggId: r.objectid,
      title: r.name || `Game ${r.objectid}`,
      year: Number.isFinite(year) ? year : 0,
      thumbnail: r.thumbnail || '',
      priority: toPriority(r.wishlistpriority),
      minPlayers: count(r.minplayers),
      maxPlayers: count(r.maxplayers) || count(r.minplayers),
      minPlaytime: count(r.minplaytime),
      maxPlaytime: count(r.maxplaytime) || count(r.minplaytime),
      rating: parseRating(r.average),
      rank: r.rank,
    });
  }
  return out;
}

export type WishlistSection = { priority: WishlistPriority; title: string; items: WishlistItem[] };

/** Items grouped by priority (Must have first), A-Z within each; empty groups left out. */
export function groupByPriority(items: readonly WishlistItem[]): WishlistSection[] {
  const groups = new Map<WishlistPriority, WishlistItem[]>();
  for (const it of items) {
    const g = groups.get(it.priority) ?? [];
    g.push(it);
    groups.set(it.priority, g);
  }
  return ([1, 2, 3, 4, 5] as WishlistPriority[])
    .filter((p) => groups.has(p))
    .map((p) => ({
      priority: p,
      title: PRIORITY_LABELS[p],
      items: groups.get(p)!.sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

/** Saved lists that aren't a list of well-formed items read as missing (fetched again). */
export function isWishlist(v: unknown): v is WishlistItem[] {
  return (
    Array.isArray(v) &&
    v.every(
      (it) =>
        it &&
        typeof it === 'object' &&
        isBggId((it as WishlistItem).bggId) &&
        typeof (it as WishlistItem).title === 'string' &&
        typeof (it as WishlistItem).thumbnail === 'string' &&
        typeof (it as WishlistItem).year === 'number' &&
        [1, 2, 3, 4, 5].includes((it as WishlistItem).priority)
    )
  );
}

const wishlistCache = createDeviceCache<WishlistItem[]>('wishlist', {
  ttlMs: WISHLIST_TTL_MS,
  maxEntries: 3,
  validate: isWishlist,
});

export type WishlistDeps = { fetchRows: (username: string) => Promise<BGGCollectionItem[]> };

/** A list saved before it held players, time, rating and rank; worth fetching again (useWishlist does). */
export const lacksStats = (items: readonly WishlistItem[]) => items.some((it) => it.minPlayers === undefined);

const cacheKey = (username: string) => encodeURIComponent(normalizeUsername(username));

/** The copy saved on this device, however old; null when there is none. Never asks BGG. */
export async function savedWishlist(username: string): Promise<WishlistItem[] | null> {
  return (await wishlistCache.get(cacheKey(username)))?.value ?? null;
}

/**
 * The wishlist for `username`: cached while fresh, else from BGG. `force`
 * (pull to refresh) always asks BGG; if BGG fails, the saved copy comes back
 * marked stale, and only with nothing saved does this throw.
 */
export function getWishlist(
  username: string,
  { force = false }: { force?: boolean } = {},
  deps: WishlistDeps = { fetchRows: fetchWishlistItems }
): Promise<Fetched<WishlistItem[]>> {
  return cachedFetch(wishlistCache, cacheKey(username), async () => toWishlistItems(await deps.fetchRows(username)), { force });
}
