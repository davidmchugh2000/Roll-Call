/**
 * The other editions of a game (deluxe, collector's, anniversary...) and their
 * prices, for the edition chips in Deals.
 *
 * Some editions share the game's BGG id and are already in its PriceInfo;
 * others have a BGG id of their own, or none. Those are found by name:
 *   GET https://boardgameprices.com/api/search
 *     ?sitename=<who is asking>&search=<text>&currency=...&destination=...
 * Seen live in Dec 2026: { items: [{ id, name, version, versions, bestprice?,
 * bestprice_ccy? }], count, pages, per_page: 20 }, with no BGG ids and no
 * offers, so the matches' offers come from one /api/info?id=1,2,3 request.
 * Searching "<name> edition" brings the editions onto the first page; the name
 * alone doesn't for a game with many add-ons. The results are noisy, so names
 * must match exactly (matchEdition).
 *
 * Everything here is extra: when it fails, the page has no extra chips and
 * the normal deals are untouched.
 */
import { dataEpoch, isCurrentEpoch } from './dataEpoch';
import { cachedFetch, createDeviceCache, type DeviceCache, type Fetched } from './deviceCache';
import {
  editionFromLabel,
  editionOf,
  matchEdition,
  normalizeTitle,
  splitEdition,
  STANDARD_EDITION,
  type Edition,
} from './editionNames';
import {
  BATCH_TIMEOUT_MS,
  bestDeals,
  dealPrice,
  defaultEditionKey,
  getJson,
  infoUrl,
  isInLanguage,
  isPriceInfo,
  isRecord,
  itemEdition,
  itemLanguages,
  itemsInLanguage,
  offerCount,
  parsePriceItems,
  PricesError,
  PRICES_EMPTY_TTL_MS,
  PRICES_TTL_MS,
  SITENAME,
  TIMEOUT_MS,
  type DealPriceMode,
  type PriceInfo,
  type PriceItem,
  type Region,
} from './prices';

export { splitEdition } from './editionNames';

const SEARCH_URL = 'https://boardgameprices.com/api/search';
/** Which items are editions of a game hardly changes; their prices do. */
export const EDITION_MATCH_TTL_MS = 24 * 60 * 60 * 1000;
/** Items asked about in one request. */
export const MAX_EDITION_ITEMS = 20;
const MAX_QUERY_CHARS = 100;
const MAX_CACHED_SEARCHES = 200;
const MAX_CACHED_PRICES = 60;
const MAX_CACHED_PRICES_HARD = 300;

/** A search result that is an edition of the game. */
export type EditionMatch = {
  id: number;
  languages: string[];
  /** Exactly the game's name, with no edition label (or only a printing's, like "2019"). */
  standard: boolean;
};

// ---------------------------------------------------------------------------
// Finding them
// ---------------------------------------------------------------------------

export function editionSearchUrl(core: string, region: Region): string {
  const params = [
    `sitename=${encodeURIComponent(SITENAME)}`,
    // By code point, so an emoji isn't cut in half (encodeURIComponent throws on that).
    // "War of the Ring: Second Edition" says it already.
    `search=${encodeURIComponent([...core].slice(0, MAX_QUERY_CHARS).join('') + (/\bedition$/i.test(core) ? '' : ' edition'))}`,
    `currency=${region.currency}`,
    `destination=${region.destination}`,
  ];
  return `${SEARCH_URL}?${params.join('&')}`;
}

/** The editions of `core` in a raw /api/search response. Throws a PricesError('format') for anything else. */
export function parseEditionSearch(raw: unknown, core: string): EditionMatch[] {
  if (!isRecord(raw) || !('items' in raw) || !(raw.items == null || Array.isArray(raw.items))) {
    throw new PricesError('Unexpected search response from BoardGamePrices', 'format');
  }
  const out: EditionMatch[] = [];
  for (const it of (raw.items as unknown[] | null) ?? []) {
    if (!isRecord(it) || typeof it.name !== 'string') continue;
    const id = Number(it.id);
    if (!Number.isInteger(id) || id <= 0 || out.some((m) => m.id === id)) continue;
    const edition = matchEdition({ name: it.name, edition: itemEdition(it.versions) }, core);
    if (edition) out.push({ id, languages: itemLanguages(it.versions), standard: edition.key === STANDARD_EDITION.key });
  }
  return out;
}

const isMatchList = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every(
    (m) =>
      isRecord(m) &&
      Number.isInteger(m.id) &&
      typeof m.standard === 'boolean' &&
      Array.isArray(m.languages) &&
      m.languages.every((l) => typeof l === 'string')
  );

const matchCache = createDeviceCache<EditionMatch[]>('editions/v1', {
  ttlMs: EDITION_MATCH_TTL_MS,
  maxEntries: MAX_CACHED_SEARCHES,
  validate: isMatchList,
});

const editionPriceCache = createDeviceCache<PriceInfo>('editionPrices/v1', {
  ttlMs: PRICES_TTL_MS,
  maxEntries: MAX_CACHED_PRICES,
  validate: isPriceInfo,
  // The hour their terms ask for, as for the game page's prices (review L10).
  keepYoungerThanMs: PRICES_EMPTY_TTL_MS,
  hardMaxEntries: MAX_CACHED_PRICES_HARD,
});

// Lookups on their way, so two for the same thing share one request.
const inFlight = new Map<string, Promise<Fetched<unknown>>>();

/** cachedFetch, joining a lookup of the same key that is already running (but not one from before a delete). */
function sharedFetch<T>(
  cache: DeviceCache<T>,
  name: string,
  key: string,
  fetcher: () => Promise<T>,
  opts?: Parameters<typeof cachedFetch<T>>[3]
): Promise<Fetched<T>> {
  const id = `${dataEpoch()}|${name}|${key}`;
  const running = inFlight.get(id) as Promise<Fetched<T>> | undefined;
  if (running) return running;
  const started = cachedFetch(cache, key, fetcher, opts).finally(() => inFlight.delete(id));
  inFlight.set(id, started);
  return started;
}

/**
 * What a title is looked up by: titles that differ only in case, punctuation
 * or a leading "The" need no second lookup.
 */
export function editionLookupKey(title: string): string {
  const { core, label } = splitEdition(title);
  return `${normalizeTitle(core)}|${label ? editionFromLabel(label).key : ''}`;
}

/** Editions of a game besides the items under its own BGG id. */
export type FoundEditions = {
  items: PriceItem[];
  currency: string;
  /** When the prices were looked up. */
  savedAt: number;
};

/**
 * Editions of the game called `title` that aren't among `ownItemIds` (the
 * items of its own PriceInfo), in the user's languages, with their offers; or
 * null when there are none or they can't be had just now. Never throws.
 *
 * An item with exactly the game's name, and at most a printing label, under
 * another BGG id may be an unrelated game of the same name. It is dropped,
 * except on the page of an edition, where it is the standard game; but only
 * when all such items are one BGG game, or there is no telling which is.
 *
 * `isCancelled` is checked between the two requests (the page was left).
 */
export async function findEditions(
  bggId: string,
  title: string,
  region: Region,
  ownItemIds: readonly number[] = [],
  isCancelled: () => boolean = () => false
): Promise<FoundEditions | null> {
  const epoch = dataEpoch();
  try {
    const { core, label } = splitEdition(title);
    const name = normalizeTitle(core);
    if (!name) return null;
    const isEdition = !!label && editionFromLabel(label).key !== STANDARD_EDITION.key;

    // "game:" keeps a game called "Index" off the cache's own index entry.
    const matches = await sharedFetch(matchCache, 'search', `game:${name}/${region.destination}`, async () =>
      parseEditionSearch(await getJson(editionSearchUrl(core, region), TIMEOUT_MS), core)
    );
    // Deleted while searching: the next step would start in the new epoch and save.
    if (!isCurrentEpoch(epoch) || isCancelled()) return null;
    const ids = matches.value
      .filter((m) => !ownItemIds.includes(m.id) && isInLanguage(m, region.languages) && (isEdition || !m.standard))
      .map((m) => m.id)
      .slice(0, MAX_EDITION_ITEMS)
      .sort((a, b) => a - b);
    if (ids.length === 0) return null;

    const wanted = new Set(ids);
    /** The edition a raw item is, or null when it isn't one we asked for. */
    const editionIn = (raw: unknown): Edition | null => {
      if (!isRecord(raw) || typeof raw.id !== 'number' || !wanted.has(raw.id) || typeof raw.name !== 'string') return null;
      if (!isInLanguage({ languages: itemLanguages(raw.versions) }, region.languages)) return null;
      return matchEdition({ name: raw.name, edition: itemEdition(raw.versions) }, core);
    };
    const parse = (raw: unknown): PriceInfo => {
      const rawItems = isRecord(raw) && Array.isArray(raw.items) ? raw.items : [];
      const standardIds = new Set(
        rawItems
          .filter((it) => editionIn(it)?.key === STANDARD_EDITION.key && String(it.external_id) !== bggId)
          .map((it) => (it.external_id == null ? null : String(it.external_id)))
      );
      const oneStandard = isEdition && standardIds.size === 1 && !standardIds.has(null);
      const accept = (it: Record<string, unknown>) => {
        const edition = editionIn(it);
        if (!edition) return false;
        return edition.key !== STANDARD_EDITION.key || (oneStandard && String(it.external_id) !== bggId);
      };
      return parsePriceItems(raw, bggId, accept, region.currency);
    };
    const prices = await sharedFetch(
      editionPriceCache,
      'prices',
      `${bggId}:${ids.join(',')}/${region.currency}/${region.destination}`,
      async () => parse(await getJson(infoUrl('id', ids.map(String), region), BATCH_TIMEOUT_MS)),
      { ttlFor: (info) => (offerCount(info) === 0 ? PRICES_EMPTY_TTL_MS : undefined) }
    );
    // Old prices are only shown with their age, which a chip has no room for.
    if (prices.stale || !isCurrentEpoch(epoch)) return null;
    return { items: prices.value.items, currency: prices.value.currency, savedAt: prices.savedAt };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Choosing one
// ---------------------------------------------------------------------------

export type EditionOption = Edition & {
  /** The one the page shows by itself. */
  isDefault: boolean;
  /** What the Deals list shows for it: bestDeals(info, ..., title) (no title for the others). */
  info: PriceInfo;
  /** Price of its top deal, or null when it has none here or it is sold out. */
  price: number | null;
  /** True when its top deal is out of stock (so all of them are). */
  soldOut: boolean;
  /** True when only stores abroad (which are being left out) have it. Only for the page's own. */
  abroadOnly: boolean;
  /** Then, the best price abroad; else null. */
  abroadPrice: number | null;
  /** True for the standard game on the page of an edition: another BGG game, not a copy of this one. */
  otherGame: boolean;
};

/** For a page whose own items are several editions, none of them the page's own. */
const ALL_EDITIONS: Edition = { key: '*', label: 'All' };

/**
 * Editions other than the page's own list only stores in the shopper's
 * country, whatever the setting (David, Dec 29). Where BoardGamePrices doesn't
 * cover that country, no store would be left, so they list all.
 */
export const editionsLocalOnly = (region: Region): boolean => !region.fallback;

/**
 * The editions to choose from: the page's own first, then the others in
 * `info`, then those only in `found`; each part by price, then sold out.
 * `found` loads later, so it only adds to the end: a chip
 * never moves from under a finger. Empty when there is nothing to choose.
 * `mode` is as for bestDeals, and so is `localOnly`, for the page's own. The
 * others never show stores abroad (editionsLocalOnly): one no store here has
 * is left out.
 */
export function editionOptions(
  info: PriceInfo,
  found: PriceItem[],
  title: string | undefined,
  region: Region,
  mode: DealPriceMode,
  localOnly: boolean
): EditionOption[] {
  const own = itemsInLanguage(info, region.languages);
  const titleLabel = title ? splitEdition(title).label : null;
  const titleEdition = titleLabel ? editionFromLabel(titleLabel) : STANDARD_EDITION;
  const defaultKey = own.length ? defaultEditionKey(own, title) : titleEdition.key;

  const option = (edition: Edition, from: PriceInfo, isDefault: boolean, otherGame = false): EditionOption => {
    const top = (local: boolean) =>
      bestDeals(from, region.languages, 1, region.destination, mode, local, region.country, isDefault ? title : undefined)[0];
    const deal = top(isDefault ? localOnly : editionsLocalOnly(region));
    // Sold out here (or not sold here), but a store abroad may have it.
    const anywhere = isDefault && localOnly && (!deal || deal.stock === 'out_of_stock') ? top(false) : undefined;
    const abroadOnly = !!anywhere && anywhere.stock !== 'out_of_stock';
    const soldOut = !abroadOnly && (deal ?? anywhere)?.stock === 'out_of_stock';
    return {
      ...edition,
      isDefault,
      otherGame,
      info: from,
      price: deal && deal.stock !== 'out_of_stock' ? dealPrice(deal, mode) : null,
      soldOut,
      abroadOnly,
      abroadPrice: anywhere && abroadOnly ? dealPrice(anywhere, mode) : null,
    };
  };

  // An item under an edition's own BGG id that names no edition (a translated
  // name, say) is that edition.
  let first: Edition = defaultKey === null ? ALL_EDITIONS : titleEdition;

  const groups = new Map<string, { edition: Edition; items: PriceItem[] }>();
  const ownIds = new Set(info.items.map((it) => it.id));
  const add = (it: PriceItem) => {
    const edition = editionOf(it);
    if (edition.key === first.key) return;
    const group = groups.get(edition.key);
    if (group) group.items.push(it);
    else groups.set(edition.key, { edition, items: [it] });
  };
  own.filter((it) => editionOf(it).key !== defaultKey).forEach(add);

  // All its items are one edition, though the title doesn't say so.
  if (defaultKey === null && groups.size === 1) {
    first = [...groups.values()][0].edition;
    groups.clear();
  }
  const rank = (o: EditionOption) => (o.price !== null ? 0 : 1);
  const toOptions = () =>
    [...groups.values()]
      .map(({ edition, items }) =>
        option(edition, { ...info, items }, false, edition.key === STANDARD_EDITION.key && items.some((it) => !ownIds.has(it.id)))
      )
      .filter((o) => o.price !== null || o.soldOut)
      .sort((a, b) => rank(a) - rank(b) || (a.price ?? 0) - (b.price ?? 0));
  const before = toOptions().map((o) => o.key);
  found.filter((it) => it.offers.length > 0 && !ownIds.has(it.id) && isInLanguage(it, region.languages)).forEach(add);

  const place = (o: EditionOption) => (before.includes(o.key) ? before.indexOf(o.key) : before.length);
  // Array.sort is stable: those only in `found` keep their order by price.
  const others = toOptions().sort((a, b) => place(a) - place(b));
  return others.length ? [option(first, info, true), ...others] : [];
}

/**
 * The edition the page's prices are for when it isn't the one its title
 * says ("Brass: Birmingham" while only the deluxe edition is sold), or null.
 */
export function unexpectedEdition(info: PriceInfo, title: string | undefined, region: Region): Edition | null {
  if (!title) return null;
  const own = itemsInLanguage(info, region.languages);
  if (own.length === 0 || defaultEditionKey(own, title) !== null) return null;
  const first = editionOf(own[0]);
  return own.every((it) => editionOf(it).key === first.key) ? first : null;
}
