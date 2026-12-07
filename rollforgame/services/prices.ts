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
 * its own list of offers. Offers don't name the store: users must follow the
 * offer `link`, which goes through BoardGamePrices.com.
 *
 * Their terms: cache responses for at least an hour, link back wherever the
 * data is shown, and present it with the returned `logo` and `sitename`.
 */
import { cachedFetch, createDeviceCache, type Fetched } from './deviceCache';

const API_URL = 'https://boardgameprices.com/api/info';
/** Identifies the app to BoardGamePrices.com (they ask for "a URL to your site"). */
export const SITENAME = 'Roll For Game';
/** Their terms require at least one hour. */
export const PRICES_TTL_MS = 3 * 60 * 60 * 1000;
const MAX_CACHED_GAMES = 60;
const MAX_OFFERS_PER_ITEM = 15;
const TIMEOUT_MS = 15000;

export const SUPPORTED_DESTINATIONS = ['US', 'GB', 'DE', 'DK', 'SE'] as const;
export type Destination = (typeof SUPPORTED_DESTINATIONS)[number];
export type Currency = 'USD' | 'GBP' | 'EUR' | 'DKK' | 'SEK';

export type Region = {
  currency: Currency;
  destination: Destination;
  /** BoardGamePrices language codes worth showing (they use country codes: English is "GB"). */
  languages: string[];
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
};

export type RawItem = {
  id: number;
  name: string;
  url: string;
  image?: string | null;
  thumbnail?: string | null;
  /** e.g. { lang: ["GB"] }; PHP sends [] when empty. */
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
  /** Go through this link: it is BoardGamePrices.com's redirect to the store. */
  link: string;
};

export type PriceItem = {
  id: number;
  name: string;
  url: string;
  thumbnail: string;
  languages: string[];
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

export type Deal = PriceOffer & { itemId: number; itemName: string; itemUrl: string; languages: string[] };

// ---------------------------------------------------------------------------
// Region
// ---------------------------------------------------------------------------

const EURO_COUNTRIES = new Set([
  'AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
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

/** The BoardGamePrices region for a country. Anything unsupported shops as US. */
export function regionForCountry(country: string | null): Region {
  switch (country) {
    case 'GB':
      return { currency: 'GBP', destination: 'GB', languages: ['GB'] };
    case 'DK':
      return { currency: 'DKK', destination: 'DK', languages: ['DK', 'GB'] };
    case 'SE':
      return { currency: 'SEK', destination: 'SE', languages: ['SE', 'GB'] };
    default:
      if (country && EURO_COUNTRIES.has(country)) {
        return { currency: 'EUR', destination: 'DE', languages: country === 'DE' || country === 'AT' ? ['DE', 'GB'] : ['GB'] };
      }
      return { currency: 'USD', destination: 'US', languages: ['GB'] };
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

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : NaN;
}

export function stockStatus(code: string | null | undefined): StockStatus {
  switch ((code ?? '').trim().toUpperCase()) {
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

function parseOffer(raw: RawOffer): PriceOffer | null {
  const total = num(raw.price);
  const product = num(raw.product);
  if (!Number.isFinite(total) || !raw.link) return null;
  const shipping = raw.shipping_known === false ? null : num(raw.shipping);
  return {
    total,
    product: Number.isFinite(product) ? product : total,
    shipping: shipping === null || Number.isNaN(shipping) ? null : shipping,
    stock: stockStatus(raw.stock),
    country: (raw.country ?? '').toUpperCase(),
    link: raw.link,
  };
}

function itemLanguages(versions: RawItem['versions']): string[] {
  if (!versions || Array.isArray(versions)) return [];
  return Array.isArray(versions.lang) ? versions.lang.map((l) => String(l).toUpperCase()) : [];
}

/** Turns a raw /api/info response into the app's shape (only items for bggId). */
export function parsePriceResponse(raw: RawPriceResponse, bggId: string): PriceInfo {
  if (!raw || typeof raw !== 'object' || !('items' in raw)) {
    throw new Error('Unexpected response from BoardGamePrices');
  }
  const items: PriceItem[] = (raw.items ?? [])
    .filter((it) => it && (it.external_id == null || String(it.external_id) === bggId))
    .map((it) => ({
      id: it.id,
      name: it.name ?? '',
      url: it.url ?? raw.url,
      thumbnail: it.thumbnail ?? '',
      languages: itemLanguages(it.versions),
      offers: (it.prices ?? [])
        .map(parseOffer)
        .filter((o): o is PriceOffer => o !== null)
        .slice(0, MAX_OFFERS_PER_ITEM),
    }));
  return {
    bggId,
    currency: raw.currency,
    sitename: raw.sitename || 'BoardGamePrices',
    siteUrl: raw.url || 'https://boardgameprices.com',
    logo: raw.logo ?? '',
    items,
  };
}

// ---------------------------------------------------------------------------
// Picking deals
// ---------------------------------------------------------------------------

const STOCK_ORDER: Record<StockStatus, number> = { in_stock: 0, preorder: 1, unknown: 2, out_of_stock: 3 };

/**
 * The best few offers across all editions: editions in the user's languages
 * (or with no language listed) when there are any, in-stock first, then
 * cheapest total. Out-of-stock offers only fill up the list when nothing
 * else is left.
 */
export function bestDeals(info: PriceInfo, languages: string[], limit = 5): Deal[] {
  const all: Deal[] = info.items.flatMap((item) =>
    item.offers.map((o) => ({ ...o, itemId: item.id, itemName: item.name, itemUrl: item.url, languages: item.languages }))
  );
  const wanted = new Set(languages.map((l) => l.toUpperCase()));
  const inLanguage = all.filter((d) => d.languages.length === 0 || d.languages.some((l) => wanted.has(l)));
  const pool = inLanguage.length ? inLanguage : all;
  return pool
    .slice()
    .sort((a, b) => STOCK_ORDER[a.stock] - STOCK_ORDER[b.stock] || a.total - b.total)
    .slice(0, limit);
}

/** The item page to send people to for "see all prices". */
export function mainItemUrl(info: PriceInfo, deals: Deal[]): string {
  return deals[0]?.itemUrl ?? info.items.find((i) => i.offers.length)?.url ?? info.items[0]?.url ?? info.siteUrl;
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
  const params = [
    `sitename=${encodeURIComponent(SITENAME)}`,
    `eid=${bggIds.map(encodeURIComponent).join(',')}`,
    `currency=${region.currency}`,
    `destination=${region.destination}`,
    `sort=STOCK`,
    `preferred_language=${region.languages[0]}`,
  ];
  return `${API_URL}?${params.join('&')}`;
}

export async function fetchPrices(bggId: string, region: Region): Promise<PriceInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(priceUrl([bggId], region), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`BoardGamePrices request failed (${res.status})`);
    const raw = (await res.json()) as RawPriceResponse;
    return parsePriceResponse(raw, bggId);
  } finally {
    clearTimeout(timer);
  }
}

const priceCache = createDeviceCache<PriceInfo>('prices/v1', {
  ttlMs: PRICES_TTL_MS,
  maxEntries: MAX_CACHED_GAMES,
});

/**
 * Prices for one game, from the device cache when under PRICES_TTL_MS old.
 * There is deliberately no "force refresh": their terms ask for an hour of
 * caching. A failed fetch falls back to older cached prices (stale: true).
 */
export function getPrices(bggId: string, region: Region = deviceRegion()): Promise<Fetched<PriceInfo>> {
  const key = `${bggId}/${region.currency}/${region.destination}`;
  return cachedFetch(priceCache, key, () => fetchPrices(bggId, region));
}
