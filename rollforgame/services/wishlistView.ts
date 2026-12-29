/**
 * Searching, sorting and filtering the wishlist screen (app/wishlist.tsx).
 * Pure functions: the players, complexity and play time filters are the Roll
 * screen's own (gameMatchesFilters), so both screens agree on what fits.
 */
import { ALL_COMPLEXITY, MAX_TIME_ANY, gameMatchesFilters, playerCountMeansAtLeast } from '@/services/rollFilter';
import { complexityLabel, formatRating } from '@/services/xmlParser';
import type { WishlistItem } from '@/services/wishlist';
import type { ComplexityLabel, GameEntry } from '@/types/bgg';

export type WishlistSort = 'priority' | 'name' | 'price' | 'rating' | 'complexity' | 'rank';
export const DEFAULT_WISHLIST_SORT: WishlistSort = 'priority';

/** Sort chips, in order. `heading` titles the list, which has no priority groups when sorted another way. */
export const WISHLIST_SORTS: { key: WishlistSort; label: string; heading: string }[] = [
  { key: 'priority', label: 'Priority', heading: '' },
  { key: 'name', label: 'A–Z', heading: 'A–Z' },
  { key: 'price', label: 'Price', heading: 'Cheapest first' },
  { key: 'rating', label: 'Rating', heading: 'Highest rated first' },
  { key: 'complexity', label: 'Complexity', heading: 'Lightest first' },
  { key: 'rank', label: 'BGG rank', heading: 'Best ranked first' },
];

/** A saved sort, or the default for anything else. */
export function toWishlistSort(v: unknown): WishlistSort {
  return WISHLIST_SORTS.find((s) => s.key === v)?.key ?? DEFAULT_WISHLIST_SORT;
}

/** Price ranges by index into priceSteps (0 is under the first step), or no price at all. */
export type PriceBand = 0 | 1 | 2 | 3 | 'none';
export const PRICE_BANDS: PriceBand[] = [0, 1, 2, 3, 'none'];

/** Where the price ranges split. Kroner are worth about a tenth of the others. */
export function priceSteps(currency: string): [number, number, number] {
  return currency === 'DKK' || currency === 'SEK' ? [250, 500, 1000] : [25, 50, 100];
}

/**
 * The range a price is in, going by the amount the row shows: store prices
 * from 10 up show in whole units (shortPrice), so $99.99 reads $100 and is
 * in "$100+". The user's own price shows, and counts, as typed.
 */
export function priceBand(price: number, currency: string, isOwn = false): PriceBand {
  const amount = isOwn || price < 10 ? price : Math.round(price);
  const i = priceSteps(currency).findIndex((step) => amount < step);
  return (i < 0 ? 3 : i) as PriceBand;
}

/** "Under $25", "$25–$50", "$100+" or "No price"; `format` writes an amount. */
export function priceBandLabel(band: PriceBand, currency: string, format: (amount: number) => string): string {
  if (band === 'none') return 'No price';
  const steps = priceSteps(currency).map(format);
  if (band === 0) return `Under ${steps[0]}`;
  if (band === 3) return `${steps[2]}+`;
  return `${steps[band - 1]}–${steps[band]}`;
}

export type WishlistFilters = {
  /** null is any; 8 means 8 or more, as on Roll. */
  playerCount: number | null;
  complexityLabels: ComplexityLabel[];
  minTime: number;
  maxTime: number;
  /** Games in any of these; empty means any price. */
  priceBands: PriceBand[];
  /** Only games the user set their own price for. */
  ownPriceOnly: boolean;
};

export const NO_FILTERS: WishlistFilters = {
  playerCount: null,
  complexityLabels: ALL_COMPLEXITY,
  minTime: 0,
  maxTime: MAX_TIME_ANY,
  priceBands: [],
  ownPriceOnly: false,
};

export const filtersByComplexity = (f: Pick<WishlistFilters, 'complexityLabels'>) => f.complexityLabels.length < ALL_COMPLEXITY.length;

/** How many filters are on, for the number on the button. */
export function activeFilterCount(f: WishlistFilters): number {
  return [
    f.playerCount !== null,
    filtersByComplexity(f),
    f.minTime > 0 || f.maxTime < MAX_TIME_ANY,
    f.priceBands.length > 0,
    f.ownPriceOnly,
  ].filter(Boolean).length;
}

/** What the screen knows about the games beyond the wishlist itself. */
export type WishlistFacts = {
  prices: ReadonlyMap<string, number>;
  own: ReadonlySet<string>;
  /** Ids a price was looked up for; the others are not "No price", just not known. */
  checked: ReadonlySet<string>;
  currency: string;
  /** BGG weight by id; 0 when BGG has none, missing when not loaded. */
  weights: ReadonlyMap<string, number>;
};

/** A wishlist item in the shape the Roll filters read. */
function asGame(item: WishlistItem, weight: number): GameEntry {
  return {
    bggId: item.bggId,
    title: item.title,
    thumbnail: item.thumbnail,
    image: '',
    minPlayers: item.minPlayers ?? 0,
    maxPlayers: item.maxPlayers ?? 0,
    minPlaytime: item.minPlaytime ?? 0,
    maxPlaytime: item.maxPlaytime ?? 0,
    averageWeight: weight,
    complexityLabel: complexityLabel(weight),
    playerPollData: [],
    yearPublished: item.year,
    description: '',
    isExpansion: false,
    expansionIds: [],
    enabled: true,
    source: 'own',
  };
}

export function filterWishlist(items: readonly WishlistItem[], f: WishlistFilters, facts: WishlistFacts): WishlistItem[] {
  const opts = {
    playerCount: f.playerCount,
    playerCountAtLeast: playerCountMeansAtLeast(f.playerCount, true),
    complexityLabels: f.complexityLabels,
    minTime: f.minTime,
    maxTime: f.maxTime,
    notRecommendedThreshold: null,
  };
  return items.filter((item) => {
    if (f.ownPriceOnly && !facts.own.has(item.bggId)) return false;
    if (f.priceBands.length > 0) {
      const price = facts.prices.get(item.bggId);
      if (price === undefined && !facts.checked.has(item.bggId)) return false;
      if (!f.priceBands.includes(price === undefined ? 'none' : priceBand(price, facts.currency, facts.own.has(item.bggId)))) return false;
    }
    return gameMatchesFilters(asGame(item, facts.weights.get(item.bggId) ?? 0), undefined, opts);
  });
}

/** Sorted by `sort`, with games it knows nothing about last, and A–Z among equals. */
export function sortWishlist(items: readonly WishlistItem[], sort: WishlistSort, facts: WishlistFacts): WishlistItem[] {
  // Lower comes first.
  const value = (it: WishlistItem): number => {
    switch (sort) {
      case 'priority':
        return it.priority;
      case 'name':
        return 0;
      case 'price':
        return facts.prices.get(it.bggId) ?? Infinity;
      case 'rating':
        return it.rating === undefined ? Infinity : -it.rating;
      case 'complexity':
        return facts.weights.get(it.bggId) || Infinity;
      case 'rank':
        return it.rank ?? Infinity;
    }
  };
  return [...items].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    return (x === y ? 0 : x - y) || a.title.localeCompare(b.title);
  });
}

/** What a row adds while sorted by something it doesn't show already. */
export function sortNote(item: WishlistItem, sort: WishlistSort, weights: ReadonlyMap<string, number>): string | null {
  // From a list saved before it held ratings and ranks: not known, rather than none.
  if (item.minPlayers === undefined && sort !== 'complexity') return null;
  if (sort === 'rating') {
    const rating = formatRating(item.rating);
    return rating ? `rated ${rating}` : 'not rated';
  }
  if (sort === 'rank') return item.rank ? `rank ${item.rank}` : 'not ranked';
  if (sort === 'complexity') {
    const weight = weights.get(item.bggId);
    if (weight === undefined) return null;
    return weight > 0 ? `${complexityLabel(weight)} · ${weight.toFixed(1)}` : 'complexity unknown';
  }
  return null;
}
