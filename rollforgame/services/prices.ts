/**
 * Board game deals from BoardGamePrices.com, called straight from the device.
 *
 * API (open, no key): https://boardgameprices.com/api/plugin
 *   GET https://boardgameprices.com/api/info
 *     ?sitename=<who is asking>&eid=<BGG ids, comma separated>
 *     &currency=USD|GBP|EUR|DKK|SEK&destination=US|GB|DE|DK|SE
 *     [&sort=SMART|CHEAP1|CHEAP2|STOCK][&preferred_language=GB|DE|DK|SE...]
 *
 * One BGG id can return several items (editions and languages), each with
 * its own list of offers. Offers don't name the store: their docs say "Store
 * names are not included", users must follow the offer `link`, which goes
 * through BoardGamePrices.com. Checked Dec 2026: /api/info offers only have
 * link, price, product, shipping, discount, fee, stock, shipping_known and
 * country (extra params change nothing), /api/search has no offers, and there
 * is no stores endpoint. Their website shows store names; the API does not.
 * So deal rows say "Store in <country>" (storeLabel). If they ever add a name
 * field, parseOffer picks it up (see STORE_NAME_KEYS).
 *
 * Their terms: cache responses for at least an hour, link back wherever the
 * data is shown, and present it with the returned `logo` and `sitename`.
 */
import { cachedFetch, createDeviceCache, type Fetched } from './deviceCache';
import { editionFromLabel, editionOf, isSpecialEdition, splitEdition, STANDARD_EDITION } from './editionNames';

const API_URL = 'https://boardgameprices.com/api/info';
/** Identifies the app to BoardGamePrices.com (they ask for "a URL to your site"). */
export const SITENAME = 'Roll For Game';
/** Their terms require at least one hour. */
export const PRICES_TTL_MS = 3 * 60 * 60 * 1000;
const MAX_CACHED_GAMES = 60;
/** Games looked at within the hour stay cached beyond MAX_CACHED_GAMES, up to this many. */
const MAX_CACHED_GAMES_HARD = 300;
const MAX_OFFERS_PER_ITEM = 15;
/** Covers the whole request including reading the body. */
export const TIMEOUT_MS = 10000;
/**
 * A response with no offers at all is cached too (so a game nobody sells
 * does not hit their API on every visit), but for less time in case stores
 * add it. One hour is also the minimum their terms allow. A guess.
 */
export const PRICES_EMPTY_TTL_MS = 60 * 60 * 1000;

export type PricesErrorKind = 'network' | 'timeout' | 'http' | 'format' | 'invalid';

/** Why prices could not be loaded; the message is for logs, screens use `kind`. */
export class PricesError extends Error {
  constructor(message: string, public readonly kind: PricesErrorKind, public readonly status?: number) {
    super(message);
    this.name = 'PricesError';
  }
}

export const SUPPORTED_DESTINATIONS = ['US', 'GB', 'DE', 'DK', 'SE'] as const;
export type Destination = (typeof SUPPORTED_DESTINATIONS)[number];
export type Currency = 'USD' | 'GBP' | 'EUR' | 'DKK' | 'SEK';

export type Region = {
  currency: Currency;
  destination: Destination;
  /** BoardGamePrices language codes worth showing (they use country codes: English is "GB"). */
  languages: string[];
  /** The shopper's own country, when known (stores there are always local). */
  country?: string;
  /**
   * True when BoardGamePrices doesn't cover the shopper's country and these
   * are US prices instead: "Only stores in my country" then can't apply (M13).
   */
  fallback?: true;
};

// ---------------------------------------------------------------------------
// Raw API shapes (as seen in live responses, Dec 2026)
// ---------------------------------------------------------------------------

export type RawOffer = {
  link: string;
  /** Total: product + shipping + fee. */
  price: number | string;
  product: number | string;
  /** A string like "5.00" when there is a charge, the number 0 when free. */
  shipping: number | string | null;
  discount?: unknown;
  fee?: number | string | null;
  /** Y in stock, N out of stock, P pre-order, ? or blank unknown. */
  stock: string | null;
  /** When false, `shipping` is 0 but means "unknown". */
  shipping_known: boolean;
  /** Country of the store. */
  country: string | null;
  /** Not sent today (Dec 2026); read in case they add one. See STORE_NAME_KEYS. */
  store?: unknown;
};

export type RawItem = {
  id: number;
  name: string;
  url: string;
  image?: string | null;
  thumbnail?: string | null;
  /**
   * e.g. { lang: ["GB"] }, { version: ["2019"], lang: ["GB"] }, or a plain
   * list of edition labels, ["Deluxe"]; PHP sends [] when empty.
   */
  versions?: { lang?: string[]; version?: string[] } | unknown[] | null;
  external_id: string | null;
  prices: RawOffer[] | null;
};

export type RawPriceResponse = {
  currency: string;
  sitename: string;
  url: string;
  logo: string;
  items: RawItem[] | null;
};

// ---------------------------------------------------------------------------
// App shapes
// ---------------------------------------------------------------------------

export type StockStatus = 'in_stock' | 'preorder' | 'unknown' | 'out_of_stock';

export type PriceOffer = {
  /** Total including shipping and fees (when shipping is known). */
  total: number;
  product: number;
  /** null when the store's shipping cost is unknown. */
  shipping: number | null;
  stock: StockStatus;
  /** Store country, e.g. "US". */
  country: string;
  /** Store name, when BoardGamePrices sends one (they don't today; see storeLabel). */
  store?: string;
  /** Go through this link: it is BoardGamePrices.com's redirect to the store. */
  link: string;
};

export type PriceItem = {
  id: number;
  name: string;
  url: string;
  thumbnail: string;
  languages: string[];
  /** The API's label for a special edition ("Deluxe"). Missing in entries cached before it was read. */
  edition?: string;
  offers: PriceOffer[];
};

export type PriceInfo = {
  bggId: string;
  currency: string;
  sitename: string;
  siteUrl: string;
  logo: string;
  items: PriceItem[];
};

export type Deal = PriceOffer & { itemId: number; itemName: string; itemUrl: string; languages: string[]; edition?: string };

// ---------------------------------------------------------------------------
// Region
// ---------------------------------------------------------------------------

const EURO_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
]);

/** Country code from a BCP 47 locale ("en-GB", "en_GB", "zh-Hans-CN"), if any. */
export function countryFromLocale(locale: string | undefined | null): string | null {
  if (!locale) return null;
  const parts = locale.split(/[-_]/);
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    if (p.length === 1) break; // extensions (-u-..., -x-...) follow
    if (/^[A-Za-z]{2}$/.test(p)) return p.toUpperCase();
  }
  return null;
}

/**
 * Other EU/EEA countries and Switzerland, without the euro and without a
 * BoardGamePrices region of their own. They shop in the European (DE / EUR)
 * region, which ships across Europe, rather than the US (review M13).
 */
const OTHER_EUROPEAN_COUNTRIES = new Set(['PL', 'CZ', 'HU', 'RO', 'NO', 'IS', 'LI', 'CH']);

/**
 * The BoardGamePrices region for a country. Other European countries shop in
 * the European region; anything else unsupported gets US prices, marked
 * `fallback`.
 */
export function regionForCountry(country: string | null): Region {
  switch (country) {
    case 'US':
      return { currency: 'USD', destination: 'US', languages: ['GB'], country };
    case 'GB':
      return { currency: 'GBP', destination: 'GB', languages: ['GB'], country };
    case 'DK':
      return { currency: 'DKK', destination: 'DK', languages: ['DK', 'GB'], country };
    case 'SE':
      return { currency: 'SEK', destination: 'SE', languages: ['SE', 'GB'], country };
    default:
      if (country && (EURO_COUNTRIES.has(country) || OTHER_EUROPEAN_COUNTRIES.has(country))) {
        const languages = country === 'DE' || country === 'AT' || country === 'CH' || country === 'LI' ? ['DE', 'GB'] : ['GB'];
        return { currency: 'EUR', destination: 'DE', languages, country };
      }
      return { currency: 'USD', destination: 'US', languages: ['GB'], ...(country ? { country } : {}), fallback: true };
  }
}

export function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  } catch {
    return 'en-US';
  }
}

export function deviceRegion(locale: string = deviceLocale()): Region {
  return regionForCountry(countryFromLocale(locale));
}

const REGION_LABEL: Record<Destination, string> = {
  US: 'the US',
  GB: 'the UK',
  DE: 'Europe',
  DK: 'Denmark',
  SE: 'Sweden',
};

/** For messages: "No deals found in <label>". Euro countries other than Germany share the "Europe" (DE) region. */
export function regionLabel(region: Region): string {
  return REGION_LABEL[region.destination] ?? region.destination;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * A price from a number or a string: "5.00", "12,50" (decimal comma),
 * "1,234.50", "$9.99". NaN for anything else (null, "n/a", Infinity).
 */
function num(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v !== 'string') return NaN;
  let t = v.replace(/[^\d.,-]/g, '');
  if (!t) return NaN;
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (comma >= 0) t = t.replace(',', '.');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
}

/** true/false from the ways a boolean might arrive; undefined when absent or unreadable. */
function flag(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'y') return true;
  if (s === 'false' || s === '0' || s === 'n') return false;
  return undefined;
}

export function stockStatus(code: unknown): StockStatus {
  switch (String(code ?? '').trim().toUpperCase()) {
    case 'Y':
      return 'in_stock';
    case 'N':
      return 'out_of_stock';
    case 'P':
      return 'preorder';
    default:
      return 'unknown';
  }
}

const isHttpUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\/\S+$/i.test(v);
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Field names a store name might arrive under if BoardGamePrices adds one.
 * None of them is sent today (Dec 2026).
 */
const STORE_NAME_KEYS = ['store', 'storename', 'store_name', 'shop', 'shopname', 'shop_name', 'seller'];

function storeName(raw: Record<string, unknown>): string | undefined {
  for (const key of STORE_NAME_KEYS) {
    const v = raw[key];
    const name = typeof v === 'string' ? v : isRecord(v) && typeof v.name === 'string' ? v.name : '';
    const t = name.replace(/\s+/g, ' ').trim();
    if (t) return t.slice(0, 60);
  }
  return undefined;
}

/** One offer, or null when it can't be shown honestly (no price, no safe link). */
function parseOffer(raw: unknown): PriceOffer | null {
  if (!isRecord(raw)) return null;
  const total = num(raw.price);
  // A free or negative price is a data error, not a deal.
  if (!(total > 0) || !isHttpUrl(raw.link)) return null;
  const product = num(raw.product);
  const ship = num(raw.shipping);
  const known = flag(raw.shipping_known);
  // Their API sends 0 with shipping_known false for "unknown"; if the flag is
  // missing, a 0 can't be told apart from free, so it counts as unknown.
  const shippingKnown = known === true || (known === undefined && ship > 0);
  const store = storeName(raw);
  return {
    total,
    product: product > 0 ? product : total,
    shipping: shippingKnown && Number.isFinite(ship) && ship >= 0 ? ship : null,
    stock: stockStatus(raw.stock),
    country: typeof raw.country === 'string' ? raw.country.trim().toUpperCase() : '',
    ...(store ? { store } : null),
    link: raw.link,
  };
}

export function itemLanguages(versions: unknown): string[] {
  if (!isRecord(versions) || !Array.isArray(versions.lang)) return [];
  return versions.lang.filter((l) => typeof l === 'string').map((l: string) => l.toUpperCase());
}

/**
 * The edition label in an item's `versions`: ["Deluxe"] or { version:
 * ["Collector's Edition"] }. Undefined for an ordinary item; two capital
 * letters are a language code, not an edition (but for KS, Kickstarter, and CE, Collector's).
 */
export function itemEdition(versions: unknown): string | undefined {
  const list = Array.isArray(versions) ? versions : isRecord(versions) ? versions.version : undefined;
  const labels = (Array.isArray(list) ? list : [list])
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.replace(/\s+/g, ' ').trim())
    .filter((v) => v && (/^(KS|CE)$/.test(v) || !/^[A-Z]{2}$/.test(v)));
  return labels.length ? labels.join(' ').slice(0, 60) : undefined;
}

/**
 * Turns a raw /api/info response into the app's shape (only items for bggId).
 * Throws a PricesError('format') unless it looks like a price response; an
 * empty or null `items` is valid (no one lists the game). Individual bad
 * items and offers are dropped rather than failing the lot.
 */
export function parsePriceResponse(raw: unknown, bggId: string, fallbackCurrency = 'USD'): PriceInfo {
  return parsePriceItems(raw, bggId, (it) => it.external_id == null || String(it.external_id) === bggId, fallbackCurrency);
}

/** parsePriceResponse, keeping the raw items `accept` takes instead of those of one BGG id. */
export function parsePriceItems(
  raw: unknown,
  bggId: string,
  accept: (item: Record<string, unknown>) => boolean,
  fallbackCurrency = 'USD'
): PriceInfo {
  if (!isRecord(raw) || !('items' in raw) || !(raw.items == null || Array.isArray(raw.items))) {
    throw new PricesError('Unexpected response from BoardGamePrices', 'format');
  }
  const siteUrl = isHttpUrl(raw.url) ? raw.url : 'https://boardgameprices.com';
  const seenLinks = new Set<string>();
  const items: PriceItem[] = [];
  ((raw.items as unknown[] | null) ?? []).forEach((it, i) => {
    if (!isRecord(it) || !accept(it)) return;
    const offers = (Array.isArray(it.prices) ? it.prices : [])
      .map(parseOffer)
      .filter((o): o is PriceOffer => o !== null)
      // The same link twice would be two rows with one React key.
      .filter((o) => !seenLinks.has(o.link) && !!seenLinks.add(o.link))
      .slice(0, MAX_OFFERS_PER_ITEM);
    const id = typeof it.id === 'number' && Number.isFinite(it.id) ? it.id : -(i + 1);
    const edition = itemEdition(it.versions);
    items.push({
      id,
      name: typeof it.name === 'string' ? it.name : '',
      url: isHttpUrl(it.url) ? it.url : siteUrl,
      thumbnail: typeof it.thumbnail === 'string' ? it.thumbnail : '',
      languages: itemLanguages(it.versions),
      ...(edition ? { edition } : null),
      offers,
    });
  });
  const currency = typeof raw.currency === 'string' && /^[A-Za-z]{3}$/.test(raw.currency) ? raw.currency.toUpperCase() : fallbackCurrency;
  return {
    bggId,
    currency,
    sitename: typeof raw.sitename === 'string' && raw.sitename.trim() ? raw.sitename.trim() : 'BoardGamePrices',
    siteUrl,
    logo: isHttpUrl(raw.logo) ? raw.logo : '',
    items,
  };
}

/** True when a value read back from the device cache has the shape the UI relies on. */
export function isPriceInfo(v: unknown): v is PriceInfo {
  if (!isRecord(v) || typeof v.currency !== 'string' || typeof v.sitename !== 'string' || typeof v.siteUrl !== 'string') {
    return false;
  }
  return (
    Array.isArray(v.items) &&
    v.items.every(
      (it) =>
        isRecord(it) &&
        typeof it.url === 'string' &&
        Array.isArray(it.languages) &&
        (it.edition === undefined || typeof it.edition === 'string') &&
        Array.isArray(it.offers) &&
        it.offers.every(
          (o) =>
            isRecord(o) &&
            typeof o.total === 'number' &&
            typeof o.link === 'string' &&
            typeof o.stock === 'string' &&
            (o.store === undefined || typeof o.store === 'string')
        )
    )
  );
}

export function offerCount(info: PriceInfo): number {
  return info.items.reduce((n, it) => n + it.offers.length, 0);
}

// ---------------------------------------------------------------------------
// Picking deals
// ---------------------------------------------------------------------------

const STOCK_ORDER: Record<StockStatus, number> = { in_stock: 0, preorder: 1, unknown: 2, out_of_stock: 3 };

/** Which price is the big number on a deal, and what "cheapest" means. */
export type DealPriceMode = 'withShipping' | 'withoutShipping';
export const DEFAULT_DEAL_PRICE_MODE: DealPriceMode = 'withShipping';

/** `v` when it is a known mode, else the default (for settings saved by older versions). */
export function toDealPriceMode(v: unknown): DealPriceMode {
  return v === 'withShipping' || v === 'withoutShipping' ? v : DEFAULT_DEAL_PRICE_MODE;
}

/**
 * The number an offer is ranked and headlined by: the total (product +
 * shipping + fees) or the product price alone. When the store's shipping is
 * unknown the total is just the product (plus fees), so both modes agree.
 */
export function dealPrice(offer: Pick<PriceOffer, 'total' | 'product'>, mode: DealPriceMode): number {
  return mode === 'withShipping' ? offer.total : offer.product;
}

/**
 * The two lines of price text for a deal row. `main` is the big number in the
 * chosen mode; `detail` always says what the other mode would show:
 *   withShipping:    "$38.42"  /  "$13.83 + $24.59 shipping"
 *   withoutShipping: "$13.83"  /  "$38.42 incl. shipping"
 * Free shipping reads "Free shipping"; unknown shipping reads "+ shipping"
 * under a total (it is not in the number) and "shipping unknown" under a
 * product price.
 */
export function dealPriceText(
  offer: Pick<PriceOffer, 'total' | 'product' | 'shipping'>,
  mode: DealPriceMode,
  currency: string,
  locale?: string
): { main: string; detail: string } {
  const fmt = (n: number) => formatPrice(n, currency, locale);
  const main = fmt(dealPrice(offer, mode));
  if (offer.shipping === null) return { main, detail: mode === 'withShipping' ? '+ shipping' : 'shipping unknown' };
  if (offer.shipping === 0) return { main, detail: 'Free shipping' };
  return {
    main,
    detail: mode === 'withShipping' ? `${fmt(offer.product)} + ${fmt(offer.shipping)} shipping` : `${fmt(offer.total)} incl. shipping`,
  };
}

/**
 * True when a store in `storeCountry` counts as local for a shopper whose
 * prices are for `destination` (a Region.destination). Euro-region users all
 * have destination DE (see regionForCountry), so there any euro-area store
 * counts as local: a guess, since we do not know which euro country the user
 * lives in. Elsewhere the store must be in the destination country itself.
 * A store in `homeCountry` (the shopper's own) is local too. A store with
 * no country is never local.
 */
export function isLocalStore(storeCountry: string, destination: string, homeCountry?: string): boolean {
  const store = storeCountry.trim().toUpperCase();
  const dest = destination.trim().toUpperCase();
  if (!store || !dest) return false;
  // A store in the shopper's own country is always local (a Polish store for a
  // shopper in Poland, who gets European prices; M13).
  if (homeCountry && store === homeCountry.trim().toUpperCase()) return true;
  return dest === 'DE' ? EURO_COUNTRIES.has(store) : store === dest;
}

/** The items with offers in the user's languages (or with none listed) when there are any, else every item with offers. */
export function itemsInLanguage(info: PriceInfo, languages: string[]): PriceItem[] {
  const offered = info.items.filter((it) => it.offers.length > 0);
  const inLanguage = offered.filter((it) => isInLanguage(it, languages));
  return inLanguage.length ? inLanguage : offered;
}

export function isInLanguage(item: Pick<PriceItem, 'languages'>, languages: string[]): boolean {
  const wanted = new Set(languages.map((l) => l.toUpperCase()));
  return item.languages.length === 0 || item.languages.some((l) => wanted.has(l));
}

/**
 * The key of the edition a game's price means, among `items`: the edition its
 * own title names ("...: Special Edition" has its own BGG id), else the
 * standard one (items with no edition label), else null: no telling, all of
 * them.
 */
export function defaultEditionKey(items: PriceItem[], title?: string): string | null {
  const keys = new Set(items.map((it) => editionOf(it).key));
  const label = title ? splitEdition(title).label : null;
  const own = label ? editionFromLabel(label).key : STANDARD_EDITION.key;
  if (keys.has(own)) return own;
  return keys.has(STANDARD_EDITION.key) ? STANDARD_EDITION.key : null;
}

/**
 * True when an item only stands in for the game: a special edition that the
 * game's own title doesn't name, or a copy not in the user's languages. Deals
 * falls back to these when nobody lists the game itself. A label we can't read
 * is often just a printing's name, so it counts as the game.
 */
export function isStandIn(item: Pick<PriceItem, 'name' | 'edition' | 'languages'>, languages: string[], title?: string): boolean {
  if (!isInLanguage(item, languages)) return true;
  if (!isSpecialEdition(item)) return false;
  const label = title ? splitEdition(title).label : null;
  if (!label) return true;
  // "Anniversary" is the "10th Anniversary" its title names.
  const own = editionFromLabel(label).key.split(' ');
  return !editionOf(item).key.split(' ').some((w) => own.includes(w));
}

/**
 * Only the items that are the game itself (see isStandIn), with their edition
 * names taken off so bestDeals ranks them all together.
 */
export function ownItemsOnly(info: PriceInfo, languages: string[], title?: string): PriceInfo {
  return {
    ...info,
    items: info.items.filter((it) => !isStandIn(it, languages, title)).map((it) => ({ ...it, name: '', edition: undefined })),
  };
}

/**
 * Offers for the game's own edition (see defaultEditionKey), in the user's
 * languages when there are any. A deluxe copy is another product at another
 * price, so it never stands in for the standard one while that is sold.
 */
function dealPool(info: PriceInfo, languages: string[], title?: string): Deal[] {
  const items = itemsInLanguage(info, languages);
  const key = defaultEditionKey(items, title);
  return items
    .filter((it) => key === null || editionOf(it).key === key)
    .flatMap((it) =>
      it.offers.map((o) => ({
        ...o,
        itemId: it.id,
        itemName: it.name,
        itemUrl: it.url,
        languages: it.languages,
        ...(it.edition ? { edition: it.edition } : null),
      }))
    );
}

/**
 * The best few offers for the game's own edition (dealPool; `title` is the
 * game's name, which may itself name an edition): items in the user's languages
 * (or with no language listed) when there are any, then in-stock first, then
 * (when `destination` is given) stores in that country before foreign ones,
 * then offers with known shipping before those with unknown shipping, then
 * cheapest price in `mode` (the total by default, or the product price
 * alone). Out-of-stock offers only fill up the list when nothing
 * else is left.
 *
 * Unknown shipping goes last in its group in both modes: its "total" is only
 * the product price, so it is not known to be cheaper than a real total, and
 * without shipping the final cost is still unknown.
 *
 * With `localOnly` (and a destination) stores abroad are left out entirely
 * (see isLocalStore); `abroadCount` says how many that hides.
 *
 * Product guess: a cheaper foreign store can have worse real-world terms
 * (customs, returns, slower shipping), so a home store wins even when it
 * costs more. See docs/untested-on-phone.md.
 */
export function bestDeals(
  info: PriceInfo,
  languages: string[],
  limit = 5,
  destination?: string,
  mode: DealPriceMode = DEFAULT_DEAL_PRICE_MODE,
  localOnly = false,
  homeCountry?: string,
  title?: string
): Deal[] {
  const home = destination?.trim().toUpperCase() ?? '';
  const pool = dealPool(info, languages, title).filter((d) => !(localOnly && home) || isLocalStore(d.country, home, homeCountry));
  // "Foreign" means what isLocalStore says, so in the euro region a cheaper
  // French store isn't ranked below a dearer German one (review L9).
  const foreign = (d: Deal) => (home && !isLocalStore(d.country, home, homeCountry) ? 1 : 0);
  const unknownShipping = (d: Deal) => (d.shipping === null ? 1 : 0);
  return pool
    .slice()
    .sort(
      (a, b) =>
        STOCK_ORDER[a.stock] - STOCK_ORDER[b.stock] ||
        foreign(a) - foreign(b) ||
        unknownShipping(a) - unknownShipping(b) ||
        dealPrice(a, mode) - dealPrice(b, mode)
    )
    .slice(0, limit);
}

/** How many of the offers bestDeals would consider are from stores abroad (what `localOnly` hides). */
export function abroadCount(
  info: PriceInfo,
  languages: string[],
  destination: string,
  homeCountry?: string,
  title?: string
): number {
  return dealPool(info, languages, title).filter((d) => !isLocalStore(d.country, destination, homeCountry)).length;
}

/**
 * True when a logo URL is an SVG (path ends in .svg, query string and fragment
 * ignored). React Native's Image cannot draw SVG and does not call onError for
 * it, so the Deals header shows the site name as text instead.
 */
export function isSvgUrl(url: string): boolean {
  const path = url.split(/[?#]/, 1)[0];
  return /\.svg$/i.test(path);
}

/** The item page to send people to for "see all prices". */
export function mainItemUrl(info: PriceInfo, deals: Deal[]): string {
  return deals[0]?.itemUrl ?? info.items.find((i) => i.offers.length)?.url ?? info.items[0]?.url ?? info.siteUrl;
}

// Names for the store countries BoardGamePrices lists (and a few neighbours).
// A plain map: Intl.DisplayNames is not reliably there in Hermes.
const COUNTRY_NAMES: Record<string, string> = {
  US: 'the US', CA: 'Canada', GB: 'the UK', IE: 'Ireland', DE: 'Germany', AT: 'Austria', CH: 'Switzerland',
  FR: 'France', BE: 'Belgium', NL: 'the Netherlands', LU: 'Luxembourg', ES: 'Spain', PT: 'Portugal', IT: 'Italy',
  DK: 'Denmark', SE: 'Sweden', NO: 'Norway', FI: 'Finland', PL: 'Poland', CZ: 'Czechia', SK: 'Slovakia',
  SI: 'Slovenia', HR: 'Croatia', HU: 'Hungary', GR: 'Greece', EE: 'Estonia', LV: 'Latvia', LT: 'Lithuania',
  BG: 'Bulgaria', RO: 'Romania', MT: 'Malta', CY: 'Cyprus', AU: 'Australia', NZ: 'New Zealand', JP: 'Japan',
};

/** "US" -> "the US", "DE" -> "Germany"; the code itself when unknown. */
export function countryName(code: string): string {
  const up = code.trim().toUpperCase();
  return COUNTRY_NAMES[up] ?? up;
}

/**
 * What a deal row calls the store: its name when BoardGamePrices sends one,
 * else "Store in <country>" (their API has no store names, Dec 2026), else
 * just "Store".
 */
export function storeLabel(offer: Pick<PriceOffer, 'country' | 'store'>): string {
  if (offer.store) return offer.store;
  return offer.country ? `Store in ${countryName(offer.country)}` : 'Store';
}

/** "US" -> the US flag emoji; '' for anything that is not a 2-letter code. */
export function countryFlag(country: string): string {
  if (!/^[A-Za-z]{2}$/.test(country)) return '';
  const base = 0x1f1e6 - 65;
  const up = country.toUpperCase();
  return String.fromCodePoint(base + up.charCodeAt(0), base + up.charCodeAt(1));
}

export function formatPrice(amount: number, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

export function priceUrl(bggIds: string[], region: Region): string {
  return infoUrl('eid', bggIds, region);
}

/** /api/info for BGG ids (`eid`) or for BoardGamePrices' own item ids (`id`). */
export function infoUrl(by: 'eid' | 'id', ids: string[], region: Region): string {
  const params = [
    `sitename=${encodeURIComponent(SITENAME)}`,
    `${by}=${ids.map(encodeURIComponent).join(',')}`,
    `currency=${region.currency}`,
    `destination=${region.destination}`,
    `sort=STOCK`,
    `preferred_language=${region.languages[0]}`,
  ];
  return `${API_URL}?${params.join('&')}`;
}

/** GET and parse JSON with a hard deadline that also covers reading the body. */
export async function getJson(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new PricesError('BoardGamePrices timed out', 'timeout'));
    }, timeoutMs);
  });
  const request = (async () => {
    let res: Response;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    } catch (err) {
      if (err instanceof PricesError) throw err;
      throw new PricesError(err instanceof Error ? err.message : 'Network error', controller.signal.aborted ? 'timeout' : 'network');
    }
    if (!res.ok) throw new PricesError(`BoardGamePrices request failed (${res.status})`, 'http', res.status);
    try {
      return (await res.json()) as unknown;
    } catch {
      // An HTML error page or captive portal in place of JSON.
      throw new PricesError('BoardGamePrices did not return JSON', controller.signal.aborted ? 'timeout' : 'format');
    }
  })();
  // If the deadline wins, the request's later failure (from the abort) is expected.
  request.catch(() => undefined);
  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPrices(bggId: string, region: Region, timeoutMs = TIMEOUT_MS): Promise<PriceInfo> {
  const raw = await getJson(priceUrl([bggId], region), timeoutMs);
  return parsePriceResponse(raw, bggId, region.currency);
}

const priceCache = createDeviceCache<PriceInfo>('prices/v1', {
  ttlMs: PRICES_TTL_MS,
  maxEntries: MAX_CACHED_GAMES,
  validate: isPriceInfo,
  // Their terms ask for an hour of caching: a game looked at within the hour
  // is never evicted to make room (review L10), up to a hard cap.
  keepYoungerThanMs: PRICES_EMPTY_TTL_MS,
  hardMaxEntries: MAX_CACHED_GAMES_HARD,
});

/**
 * Prices for one game, from the device cache when under PRICES_TTL_MS old.
 * There is deliberately no "force refresh": their terms ask for an hour of
 * caching. A failed or malformed response is never cached; it falls back to
 * older cached prices (stale: true), or throws a PricesError when there are
 * none. A response with no offers is cached for a shorter time.
 */
export async function getPrices(bggId: string, region: Region = deviceRegion()): Promise<Fetched<PriceInfo>> {
  // BGG ids are plain integers; anything else could be a mangled deep link.
  if (!/^\d{1,9}$/.test(bggId)) throw new PricesError(`Not a BGG game id: ${bggId}`, 'invalid');
  const key = `${bggId}/${region.currency}/${region.destination}`;
  return cachedFetch(priceCache, key, () => fetchPrices(bggId, region), {
    ttlFor: (info) => (offerCount(info) === 0 ? PRICES_EMPTY_TTL_MS : undefined),
  });
}

// ---------------------------------------------------------------------------
// Several games at once (collection worth)
// ---------------------------------------------------------------------------

/**
 * Fresh prices for one game from the device cache, or null (never fetches,
 * never writes). Collection worth reads the game page's cache with this, so a
 * game looked at in the last hours isn't asked for again.
 */
export async function peekPrices(bggId: string, region: Region = deviceRegion()): Promise<PriceInfo | null> {
  if (!/^\d{1,9}$/.test(bggId)) return null;
  const hit = await priceCache.get(`${bggId}/${region.currency}/${region.destination}`);
  return hit?.fresh ? hit.value : null;
}

/** A few more seconds than one game: a 20-game answer is bigger. */
export const BATCH_TIMEOUT_MS = 15000;

/**
 * One request for several BGG ids (the API takes `eid=1,2,3`). Returns a
 * PriceInfo for every id asked about; an id with no items comes back with an
 * empty `items` (nobody sells it, or it isn't known to them).
 *
 * GUESS (the live multi-id call could not be reached when this was written;
 * the single-id response is documented in the fixture): a multi-id response
 * has the same shape, one list of `items`, each item saying which BGG id it
 * belongs to in `external_id` (the live ?eid=13,174430 fixture shows this).
 * Items with no `external_id` can't be attributed to a game, so with more than
 * one id they are ignored; if that leaves nothing out of a non-empty list the
 * shape isn't what we think, and a PricesError('format') is thrown rather than
 * recording "nobody sells these" for every game.
 *
 * Nothing is written to the game page's cache.
 */
export async function fetchPricesBatch(
  bggIds: string[],
  region: Region,
  timeoutMs = BATCH_TIMEOUT_MS
): Promise<Map<string, PriceInfo>> {
  const ids = [...new Set(bggIds)];
  for (const id of ids) if (!/^\d{1,9}$/.test(id)) throw new PricesError(`Not a BGG game id: ${id}`, 'invalid');
  const out = new Map<string, PriceInfo>();
  if (ids.length === 0) return out;
  const raw = await getJson(priceUrl(ids, region), timeoutMs);
  if (!isRecord(raw) || !('items' in raw) || !(raw.items == null || Array.isArray(raw.items))) {
    throw new PricesError('Unexpected response from BoardGamePrices', 'format');
  }
  let rawItems = (raw.items as unknown[] | null) ?? [];
  if (ids.length > 1) {
    const attributed = rawItems.filter((it) => isRecord(it) && it.external_id != null);
    if (rawItems.length > 0 && attributed.length === 0) {
      throw new PricesError('Multi-id response has no external_id on its items', 'format');
    }
    rawItems = attributed;
  }
  for (const id of ids) out.set(id, parsePriceResponse({ ...raw, items: rawItems }, id, region.currency));
  return out;
}
