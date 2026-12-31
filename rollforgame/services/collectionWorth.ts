/**
 * Collection worth: an estimate of what the games you own would cost today,
 * from BoardGamePrices.com (the same data as the game page's Deals), behind
 * the Settings toggle `showCollectionWorth` (off by default).
 *
 * For each owned game the price counted is the top deal's price: the same
 * bestDeals ranking, price mode (with or without shipping) and "only stores
 * in my country" rule the Deals section uses, for the same edition: a deluxe
 * copy isn't counted for the standard game. Nothing here re-ranks offers.
 * A price the user set (services/ownPrices.ts) counts instead of it.
 * A game that is out of stock (all offers sold out, or none listed) still
 * counts, at the most recent price known for it (`last`): the last one it
 * could be bought at, else what the sold-out listing says. A deluxe copy still
 * for sale doesn't replace that price. Only a game never
 * seen with a price is left out. The wishlist, which reads `p` alone, still
 * says "Sold out".
 *
 * Fetching is gentle: games with a fresh price (this cache, or the game
 * page's price cache) are not asked for again; the rest go out in batches of
 * BATCH_SIZE ids per request, one request at a time, with a pause between.
 * Any error stops the run quietly and the partial total stands.
 *
 * Why its own cache: the game page's cache (services/prices.ts) keeps ~60
 * games (300 when looked at within the hour), and a collection can have
 * hundreds, so pricing it through that cache would evict what the game page
 * relies on. Worth keeps one small blob of its own, `@rfg/collectionWorth`:
 * per game just the top price for each of the four setting combinations
 * (mode x home stores only), plus the last known one where there is none, so flipping a Deals setting needs no refetch.
 * Cached 24 h (a total doesn't need fresher prices; the game page's terms
 * minimum is one hour), games nobody sells for 3 h. The game page's cache is
 * only read, never written. "Delete all my data" removes the key (it has the
 * @rfg/ prefix) and resetCollectionWorthCache forgets the in-memory copy.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  bestDeals,
  dealPrice,
  isStandIn,
  ownItemsOnly,
  fetchPricesBatch,
  peekPrices,
  PRICES_TTL_MS,
  type Deal,
  type DealPriceMode,
  type PriceInfo,
  type Region,
} from '@/services/prices';
import type { GameEntry } from '@/types/bgg';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';
import { ownPriceIn, ownPriceOf, type OwnPrices } from '@/services/ownPrices';
import { isPlainObject, parseSaved } from '@/services/safeStorage';

export const WORTH_CACHE_KEY = '@rfg/collectionWorth';
/** Ids per request. */
export const BATCH_SIZE = 20;
/** Pause between requests, so a big collection doesn't hammer their server. */
export const BATCH_DELAY_MS = 500;
/** A game's price is reused this long. */
export const WORTH_TTL_MS = 24 * 60 * 60 * 1000;
/** A game with no offers is looked at again sooner, in case stores add it. */
export const WORTH_EMPTY_TTL_MS = PRICES_TTL_MS;
/** Games kept in the saved blob (the most recently priced). */
export const MAX_WORTH_GAMES = 2000;

export type WorthEntry = {
  /** When the price was looked up. */
  at: number;
  /** Currency of the prices (the response's own). */
  currency: string;
  /** Top deal price per `variantKey`; null when the game has no offer. */
  p: Record<string, WorthPrice>;
  /** The most recent price per `variantKey`, where `p` has none or only a stand-in's. */
  last?: Record<string, LastPrice>;
  /**
   * Variants whose `p` is for another edition or language, as nobody lists the
   * game itself (isStandIn). Missing on entries saved before this was kept.
   */
  standIn?: Record<string, true>;
};
export type LastPrice = {
  price: number;
  /** When that price was looked up. */
  at: number;
  /**
   * The game itself was not surely seen for sale at it: its own sold-out
   * listing's price, another edition's, or one an older version saved without
   * saying which. Gives way to a real one.
   */
  guess?: 'listing' | 'other' | 'unsure';
  /** It could be bought at it on the last look, though Deals puts something else first. */
  forSale?: true;
};
export type WorthPrice = number | 'sold_out' | null;
export type WorthEntries = Record<string, WorthEntry>;

export type Worth = {
  total: number;
  currency: string;
  pricedCount: number;
  ownedCount: number;
  /** How many of the counted prices are the user's own. */
  ownPricedCount: number;
  /** How many of the counted prices are the last known one, for a game with none right now. */
  outOfStockCount: number;
  /** Owned ids BoardGamePrices was asked about and no price is known for, in the order given (never-checked ids and games with the user's price are left out). */
  unpricedIds: string[];
};

/** The effective "home stores only" rule: where prices fall back to the US it can't apply (as in DealsSection). */
export const effectiveLocalOnly = (localOnly: boolean, region: Region) => localOnly && !region.fallback;

export function variantKey(mode: DealPriceMode, localOnly: boolean): string {
  return `${mode}|${localOnly ? 'local' : 'all'}`;
}

const MODES: DealPriceMode[] = ['withShipping', 'withoutShipping'];

// ---------------------------------------------------------------------------
// Pure logic
// ---------------------------------------------------------------------------

/**
 * BGG ids of the games the user owns: their own collection (base games and
 * expansions, enabled or not), not friends' games and not custom games (whose
 * ids are made up). Each id once.
 */
export function ownedBggIds(games: readonly GameEntry[]): string[] {
  const ids = new Set<string>();
  for (const g of games) {
    if (g.source !== 'own') continue;
    if (!/^\d{1,9}$/.test(g.bggId)) continue;
    ids.add(g.bggId);
  }
  return [...ids];
}

/** The game page's first deal in one mode / store filter. */
function topDeal(info: PriceInfo, region: Region, mode: DealPriceMode, localOnly: boolean, title?: string) {
  return bestDeals(info, region.languages, 1, region.destination, mode, effectiveLocalOnly(localOnly, region), region.country, title)[0];
}

/**
 * The top deal's price for a game in one mode / store filter; 'sold_out' when
 * even the top deal is (it ranks last), null with no offers.
 */
export function topDealPrice(info: PriceInfo, region: Region, mode: DealPriceMode, localOnly: boolean, title?: string): WorthPrice {
  return dealWorth(topDeal(info, region, mode, localOnly, title), mode);
}

function dealWorth(deal: Deal | undefined, mode: DealPriceMode): WorthPrice {
  if (!deal) return null;
  return deal.stock === 'out_of_stock' ? 'sold_out' : dealPrice(deal, mode);
}

/**
 * What to remember about a game: its top price under all four setting
 * combinations. `title` tells which edition the game is, as on its page.
 * `prev` is what was remembered before; `last` is worked out from it (see
 * lastPrice).
 */
export function entryFromInfo(info: PriceInfo, region: Region, now: number, title?: string, prev?: WorthEntry): WorthEntry {
  const before = prev && prev.currency === info.currency ? prev : undefined;
  const p: Record<string, WorthPrice> = {};
  const last: Record<string, LastPrice> = {};
  const standIn: Record<string, true> = {};
  const ownInfo = ownItemsOnly(info, region.languages, title);
  for (const mode of MODES) {
    for (const local of [true, false]) {
      const k = variantKey(mode, local);
      const top = topDeal(info, region, mode, local, title);
      const price = dealWorth(top, mode);
      p[k] = price === 'sold_out' || (price !== null && price > 0) ? price : null;
      const forSale = typeof p[k] === 'number';
      if (forSale && !isStandIn({ ...top, name: top.itemName }, region.languages, title)) continue;
      if (forSale) standIn[k] = true;
      // Deals' first offer isn't a copy of the game one can buy, but another listing may be.
      const own = topDeal(ownInfo, region, mode, local, title);
      const ownPrice = dealWorth(own, mode);
      if (typeof ownPrice === 'number' && ownPrice > 0) {
        last[k] = { price: ownPrice, at: now, forSale: true };
        continue;
      }
      const listing = own ?? (forSale ? undefined : top);
      const known =
        ownLastPrice(before, k, forSale) ??
        guessedPrice(before, k, listing && dealPrice(listing, mode), !own, now, forSale);
      if (known) last[k] = known;
    }
  }
  return {
    at: now,
    currency: info.currency,
    p,
    ...(Object.keys(last).length > 0 && { last }),
    standIn,
  };
}

/**
 * The last price the game itself was for sale at. An older version didn't save
 * whether a price was a stand-in's, so its prices are 'unsure': with only a
 * stand-in for sale (`standInForSale`) it likely was one, and today's price
 * counts instead.
 */
function ownLastPrice(before: WorthEntry | undefined, k: string, standInForSale: boolean): LastPrice | undefined {
  const price = before?.p[k];
  let seen: LastPrice | undefined;
  if (before && typeof price === 'number' && !before.standIn?.[k]) {
    seen = { price, at: before.at, ...(!before.standIn && { guess: 'unsure' as const }) };
  } else {
    const kept = before?.last?.[k];
    if (kept && (!kept.guess || kept.guess === 'unsure')) seen = { price: kept.price, at: kept.at, ...(kept.guess && { guess: kept.guess }) };
  }
  return seen?.guess && standInForSale ? undefined : seen;
}

/**
 * The next best thing when the game itself was never seen for sale: its
 * sold-out listing's price (now, or as last seen), else what another edition
 * last sold for, else whatever was guessed before, else another edition's
 * sold-out listing. With a stand-in for sale only the game's own listing will
 * do: today's stand-in price beats an old one.
 */
function guessedPrice(
  before: WorthEntry | undefined,
  k: string,
  listing: number | undefined,
  listingIsOther: boolean,
  now: number,
  standInForSale: boolean
): LastPrice | undefined {
  const listed: LastPrice | undefined = listing && listing > 0 ? { price: listing, at: now, guess: listingIsOther ? 'other' : 'listing' } : undefined;
  if (listed && !listingIsOther) return listed;
  const kept = before?.last?.[k];
  if (kept?.guess === 'listing') return kept;
  if (standInForSale) return undefined;
  const price = before?.p[k];
  if (before && typeof price === 'number') return { price, at: before.at, guess: 'other' };
  return kept ?? listed;
}

function isFresh(entry: WorthEntry, now: number): boolean {
  const age = now - entry.at;
  if (age < 0) return false; // the clock moved back
  const variants = Object.entries(entry.p);
  // Saved by an older version, which kept no price for a sold-out game: ask now.
  if (variants.some(([k, v]) => v === 'sold_out' && !entry.last?.[k])) return false;
  // Sold out is looked at again as soon as no offers: it may be restocked.
  const priced = variants.some(([, v]) => v !== null) && !variants.some(([, v]) => v === 'sold_out');
  return age < (priced ? WORTH_TTL_MS : WORTH_EMPTY_TTL_MS);
}

/**
 * The total of the owned games' top prices. A game with none right now (sold
 * out, or no offer) counts at its last known price; games with no entry or no
 * price ever known are unpriced. Only prices in the region's currency are added (a response in
 * another currency would be a different number altogether). Old entries are
 * used too: an estimate from yesterday beats none when offline.
 *
 * The user's price (in the region's currency, 0 included) replaces the store
 * one. `customIds` are custom games: they have no store price, so they count
 * (as owned and priced) only when the user gave them one.
 */
export function computeWorth(
  ownedIds: readonly string[],
  entries: WorthEntries,
  region: Region,
  mode: DealPriceMode,
  localOnly: boolean,
  ownPrices: OwnPrices = {},
  customIds: readonly string[] = []
): Worth {
  const key = variantKey(mode, effectiveLocalOnly(localOnly, region));
  let cents = 0;
  let pricedCount = 0;
  let ownPricedCount = 0;
  let outOfStockCount = 0;
  const addOwn = (id: string) => {
    const own = ownPriceIn(ownPriceOf(ownPrices, id), region.currency);
    if (own === null) return false;
    cents += Math.round(own * 100);
    pricedCount++;
    ownPricedCount++;
    return true;
  };
  const unpricedIds: string[] = [];
  for (const id of ownedIds) {
    if (addOwn(id)) continue;
    const entry = entries[id];
    const usable = entry && entry.currency === region.currency ? entry : undefined;
    const now = usable?.p[key];
    // `last` is there only when Deals' first offer isn't the game itself; it beats a deluxe copy's price.
    const price = usable?.last?.[key]?.price ?? now;
    if (typeof price !== 'number' || !(price > 0)) {
      // Only games it was asked about: one a failed run never reached isn't "no offer".
      if (entry) unpricedIds.push(id);
      continue;
    }
    if (usable?.last?.[key] && !usable.last[key].forSale) outOfStockCount++;
    cents += Math.round(price * 100);
    pricedCount++;
  }
  let ownedCount = ownedIds.length;
  for (const id of customIds) if (addOwn(id)) ownedCount++;
  return { total: cents / 100, currency: region.currency, pricedCount, ownedCount, ownPricedCount, outOfStockCount, unpricedIds };
}

// ---------------------------------------------------------------------------
// Saved cache
// ---------------------------------------------------------------------------

// Version 1 saved a sold-out offer's price like any other and can't be told
// apart, so it is dropped and those games are priced again.
const CACHE_VERSION = 2;

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Whatever was saved (any shape) as entries for `region`; junk and another region's prices are dropped. */
export function parseWorthEntries(saved: unknown, region: Region): WorthEntries {
  if (!isPlainObject(saved) || saved.v !== CACHE_VERSION || saved.region !== regionKey(region) || !isPlainObject(saved.entries)) return {};
  const out: WorthEntries = {};
  for (const [id, raw] of Object.entries(saved.entries)) {
    if (!/^\d{1,9}$/.test(id) || !isPlainObject(raw) || !isNum(raw.at) || typeof raw.currency !== 'string' || !isPlainObject(raw.p)) continue;
    const p: Record<string, WorthPrice> = {};
    const last: Record<string, LastPrice> = {};
    const standIn: Record<string, true> = {};
    for (const mode of MODES) {
      for (const local of [true, false]) {
        const k = variantKey(mode, local);
        const v = raw.p[k];
        p[k] = v === 'sold_out' || (isNum(v) && v > 0) ? v : null;
        if (typeof p[k] === 'number' && isPlainObject(raw.standIn) && raw.standIn[k] === true) standIn[k] = true;
        const l = isPlainObject(raw.last) ? raw.last[k] : undefined;
        if ((typeof p[k] !== 'number' || standIn[k]) && isPlainObject(l) && isNum(l.price) && l.price > 0 && isNum(l.at)) {
          last[k] = { price: l.price, at: l.at, ...((l.guess === 'listing' || l.guess === 'other' || l.guess === 'unsure') && { guess: l.guess }), ...(l.forSale === true && { forSale: true }) };
        }
      }
    }
    out[id] = {
      at: raw.at,
      currency: raw.currency,
      p,
      ...(Object.keys(last).length > 0 && { last }),
      ...(isPlainObject(raw.standIn) && { standIn }),
    };
  }
  return out;
}

const regionKey = (region: Region) => `${region.currency}|${region.destination}|${region.country ?? ''}`;

export function capWorthEntries(entries: WorthEntries, max = MAX_WORTH_GAMES): WorthEntries {
  const ids = Object.keys(entries);
  if (ids.length <= max) return entries;
  return Object.fromEntries(
    ids
      .sort((a, b) => entries[b].at - entries[a].at)
      .slice(0, max)
      .map((id) => [id, entries[id]])
  );
}

// One copy in memory for the app's run, like price memory; reset by a delete.
let memory: { region: string; entries: WorthEntries } | null = null;
let generation = 0;

async function loadEntries(region: Region): Promise<WorthEntries> {
  if (memory && memory.region === regionKey(region)) return memory.entries;
  const gen = generation;
  const epoch = dataEpoch();
  let entries: WorthEntries = {};
  try {
    const raw = await AsyncStorage.getItem(WORTH_CACHE_KEY);
    const saved = await parseSaved<unknown>(WORTH_CACHE_KEY, raw, isPlainObject, epoch);
    entries = parseWorthEntries(saved, region);
  } catch {
    entries = {};
  }
  if (gen === generation) memory = { region: regionKey(region), entries };
  return entries;
}

async function saveEntries(region: Region, entries: WorthEntries, gen: number, epoch: number): Promise<void> {
  // Deleted (or reset) while this ran: save nothing.
  if (gen !== generation || !isCurrentEpoch(epoch)) return;
  // Two runs can go at once (Collection worth and the wishlist): merge with
  // what the other saved, newest price per game, so neither drops the other's.
  const merged: WorthEntries = { ...entries };
  if (memory && memory.region === regionKey(region)) {
    for (const [id, e] of Object.entries(memory.entries)) {
      if (!merged[id] || merged[id].at < e.at) merged[id] = e;
    }
  }
  const capped = capWorthEntries(merged);
  memory = { region: regionKey(region), entries: capped };
  try {
    await AsyncStorage.setItem(WORTH_CACHE_KEY, JSON.stringify({ v: CACHE_VERSION, region: regionKey(region), entries: capped }));
  } catch {
    // Kept for this run only.
  }
}

/** Forgets the in-memory copy and stops a run already going from saving (tests, and "Delete all my data"). */
export function resetCollectionWorthCache() {
  generation++;
  memory = null;
}

// ---------------------------------------------------------------------------
// Pricing a collection
// ---------------------------------------------------------------------------

export type WorthDeps = {
  peek: (bggId: string, region: Region) => Promise<PriceInfo | null>;
  fetchBatch: (ids: string[], region: Region) => Promise<Map<string, PriceInfo>>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

const defaultDeps: WorthDeps = {
  peek: peekPrices,
  fetchBatch: fetchPricesBatch,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export type WorthProgress = { entries: WorthEntries; done: number; total: number };

/**
 * Gets a price for every id it can: from this cache, then the game page's
 * cache, then BoardGamePrices in batches. Calls `onProgress` as it goes and
 * returns the entries (old ones included). Never throws: the first failed
 * request ends the run with what there is. `isCancelled` is checked between
 * steps (the screen went away, or the ids changed). `titleOf` gives a game's
 * name when known, so that a game which is itself an edition ("...: Special
 * Edition") is priced as that edition, as on its page.
 */
export async function priceCollection(
  ids: readonly string[],
  region: Region,
  onProgress: (p: WorthProgress) => void,
  isCancelled: () => boolean = () => false,
  deps: Partial<WorthDeps> = {},
  titleOf: (id: string) => string | undefined = () => undefined
): Promise<WorthEntries> {
  const d = { ...defaultDeps, ...deps };
  const gen = generation;
  const epoch = dataEpoch();
  const total = ids.length;
  const entries: WorthEntries = { ...(await loadEntries(region)) };
  const stop = () => isCancelled() || !isCurrentEpoch(epoch);

  let pending: string[] = [];
  let done = 0;
  const startAt = d.now();
  for (const id of ids) {
    if (entries[id] && isFresh(entries[id], startAt)) done++;
    else pending.push(id);
  }
  if (stop()) return entries;
  onProgress({ entries: { ...entries }, done, total });

  // The game page's cache: free, and fresh for games looked at lately.
  let changed = false;
  const stillPending: string[] = [];
  for (const id of pending) {
    let info: PriceInfo | null = null;
    try {
      info = await d.peek(id, region);
    } catch {
      info = null;
    }
    if (stop()) return entries;
    if (info) {
      entries[id] = entryFromInfo(info, region, d.now(), titleOf(id), entries[id]);
      done++;
      changed = true;
    } else stillPending.push(id);
  }
  pending = stillPending;
  if (changed) {
    await saveEntries(region, entries, gen, epoch);
    onProgress({ entries: { ...entries }, done, total });
  }

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    if (stop()) return entries;
    const batch = pending.slice(i, i + BATCH_SIZE);
    let got: Map<string, PriceInfo>;
    try {
      got = await d.fetchBatch(batch, region);
    } catch {
      break; // quietly: the partial total stands
    }
    if (stop()) return entries;
    const at = d.now();
    for (const id of batch) {
      const info = got.get(id);
      // A game missing from the answer stays unpriced and is asked again next time.
      if (info) entries[id] = entryFromInfo(info, region, at, titleOf(id), entries[id]);
    }
    done += batch.length;
    await saveEntries(region, entries, gen, epoch);
    onProgress({ entries: { ...entries }, done: Math.min(done, total), total });
    if (i + BATCH_SIZE < pending.length) await d.sleep(BATCH_DELAY_MS);
  }
  return entries;
}
