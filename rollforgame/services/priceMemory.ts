import AsyncStorage from '@react-native-async-storage/async-storage';
import { dealPrice, type DealPriceMode, type PriceOffer } from '@/services/prices';
import { isPlainObject, parseSaved } from './safeStorage';
import { dataEpoch } from '@/services/dataEpoch';

/**
 * Price memory (I12): the lowest top-deal price seen per game, kept on the
 * phone, so Deals can say "↓ $5 since Tue" or "Lowest we've seen". Prices are
 * only compared like with like: the same currency, destination, price mode
 * (with or without shipping), store filter (home stores only or all) and
 * edition (BoardGamePrices item).
 */

export const PRICE_MEMORY_KEY = '@rfg/priceMemory';
/** Games remembered; the least recently looked at drop first. */
export const MAX_PRICE_GAMES = 300;
/** Variants (mode x filter x region) kept per game. */
export const MAX_VARIANTS = 6;

export type PriceVariant = {
  currency: string;
  destination: string;
  mode: DealPriceMode;
  localOnly: boolean;
  /**
   * The BoardGamePrices item (edition) the top deal is for. A switch to
   * another edition is not a price drop, so each edition is remembered on
   * its own. Left out, the price is for any edition.
   */
  item?: string | number;
};

export type PriceRecord = {
  /** Lowest price seen, and when. */
  low: number;
  lowAt: number;
  /** Highest price seen, so "Lowest we've seen" only shows when it was ever higher. */
  high: number;
  /** The low before the latest meaningful drop, so the drop line stays put while the price does. */
  prevLow?: number;
  prevLowAt?: number;
  /** Last time this variant was looked at. */
  seen: number;
};

export type GamePrices = { used: number; variants: Record<string, PriceRecord> };
export type PriceMemory = Record<string, GamePrices>;

export type PriceMemoryLine = { kind: 'drop'; amount: number; since: number } | { kind: 'lowest' };

export function variantKey(v: PriceVariant): string {
  const key = `${v.currency.toUpperCase()}|${v.destination.toUpperCase()}|${v.mode}|${v.localOnly ? 'local' : 'all'}`;
  return v.item === undefined || v.item === '' ? key : `${key}|${v.item}`;
}

/** A change worth a line: at least 1 (in the currency) and at least 3%. */
export function meaningfulDrop(from: number, to: number): boolean {
  const d = from - to;
  return d >= 1 - 1e-9 && from > 0 && d / from >= 0.03 - 1e-9;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The price of the top deal to remember, or null when it can't be compared
 * like with like: out of stock, or (with shipping) a store whose shipping is
 * unknown, whose "total" is only the product price and would read as a drop
 * against real totals (M21). Without shipping, the product price is the same
 * kind of number either way.
 */
export function memoryPrice(
  offer: Pick<PriceOffer, 'total' | 'product' | 'shipping' | 'stock'>,
  mode: DealPriceMode
): number | null {
  if (offer.stock === 'out_of_stock') return null;
  if (mode === 'withShipping' && offer.shipping === null) return null;
  return dealPrice(offer, mode);
}

/**
 * Records `price` (the top deal, seen at `at`) and says what to show under it:
 * - a meaningful drop below the lowest seen before: "↓ $5 since Tue" (and the
 *   same line on later looks while the price stays at that new low);
 * - at the lowest seen, when a meaningfully higher price was seen too:
 *   "Lowest we've seen";
 * - otherwise nothing.
 */
export function observePrice(
  memory: PriceMemory,
  gameId: string,
  variant: PriceVariant,
  price: number,
  at: number,
  now: number = at
): { memory: PriceMemory; line: PriceMemoryLine | null } {
  if (!Number.isFinite(price) || price <= 0) return { memory, line: null };
  price = round2(price);
  const key = variantKey(variant);
  const game = memory[gameId];
  const prev = game?.variants[key];
  let rec: PriceRecord;
  let line: PriceMemoryLine | null = null;

  if (!prev) {
    rec = { low: price, lowAt: at, high: price, seen: now };
  } else if (price < prev.low) {
    rec = { ...prev, low: price, lowAt: at, seen: now };
    if (meaningfulDrop(prev.low, price)) {
      rec.prevLow = prev.low;
      rec.prevLowAt = prev.lowAt;
    }
  } else {
    rec = { ...prev, high: Math.max(prev.high, price), seen: now };
  }

  if (prev && price <= rec.low) {
    if (rec.prevLow !== undefined && rec.prevLowAt !== undefined && meaningfulDrop(rec.prevLow, price)) {
      line = { kind: 'drop', amount: round2(rec.prevLow - price), since: rec.prevLowAt };
    } else if (meaningfulDrop(rec.high, price)) {
      line = { kind: 'lowest' };
    }
  }

  const variants = capVariants({ ...(game?.variants ?? {}), [key]: rec });
  return { memory: capGames({ ...memory, [gameId]: { used: now, variants } }), line };
}

function capVariants(variants: Record<string, PriceRecord>): Record<string, PriceRecord> {
  const keys = Object.keys(variants);
  if (keys.length <= MAX_VARIANTS) return variants;
  return Object.fromEntries(
    keys
      .sort((a, b) => variants[b].seen - variants[a].seen)
      .slice(0, MAX_VARIANTS)
      .map((k) => [k, variants[k]])
  );
}

/** Keeps the MAX_PRICE_GAMES games looked at most recently. */
export function capGames(memory: PriceMemory, max = MAX_PRICE_GAMES): PriceMemory {
  const ids = Object.keys(memory);
  if (ids.length <= max) return memory;
  return Object.fromEntries(
    ids
      .sort((a, b) => memory[b].used - memory[a].used)
      .slice(0, max)
      .map((id) => [id, memory[id]])
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "today", "Tue" (within the last week), "Nov 3", or "Nov 2025" (about a year or more back). */
export function sinceLabel(then: number, now: number): string {
  const a = new Date(then);
  const b = new Date(now);
  const days = Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000
  );
  if (days <= 0) return 'today';
  if (days < 7) return DAYS[a.getDay()];
  if (days < 300) return `${MONTHS[a.getMonth()]} ${a.getDate()}`;
  return `${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
}

/** The amount shortPrice shows: whole units from 10 up, else to the cent. */
export function shortAmount(amount: number): number {
  return amount >= 10 || Math.abs(amount - Math.round(amount)) < 0.005 ? Math.round(amount) : round2(amount);
}

/** A price as short as it can be: "$5", "$12", "$1.50". */
export function shortPrice(amount: number, currency: string, locale?: string): string {
  const n = shortAmount(amount);
  const whole = Number.isInteger(n);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(n);
  } catch {
    return `${whole ? n : n.toFixed(2)} ${currency}`;
  }
}

/** The grey line's text: "↓ $5 since Tue", "↓ $5 today" or "Lowest we've seen". */
export function priceMemoryText(line: PriceMemoryLine, currency: string, now: number, locale?: string): string {
  if (line.kind === 'lowest') return "Lowest we've seen";
  const since = sinceLabel(line.since, now);
  return `↓ ${shortPrice(line.amount, currency, locale)} ${since === 'today' ? 'today' : `since ${since}`}`;
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function cleanRecord(raw: unknown): PriceRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isNum(r.low) || r.low <= 0 || !isNum(r.lowAt)) return null;
  const rec: PriceRecord = {
    low: r.low,
    lowAt: r.lowAt,
    high: isNum(r.high) ? Math.max(r.high, r.low) : r.low,
    seen: isNum(r.seen) ? r.seen : r.lowAt,
  };
  if (isNum(r.prevLow) && isNum(r.prevLowAt)) {
    rec.prevLow = r.prevLow;
    rec.prevLowAt = r.prevLowAt;
  }
  return rec;
}

/** Whatever was saved (any shape) as a price memory; junk is dropped. */
export function parsePriceMemory(raw: string | null): PriceMemory {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  const games = parsed && typeof parsed === 'object' ? (parsed as { games?: unknown }).games : null;
  if (!games || typeof games !== 'object' || Array.isArray(games)) return {};
  const out: PriceMemory = {};
  for (const [id, g] of Object.entries(games as Record<string, unknown>)) {
    if (!g || typeof g !== 'object') continue;
    const variants: Record<string, PriceRecord> = {};
    for (const [k, v] of Object.entries(((g as { variants?: unknown }).variants ?? {}) as Record<string, unknown>)) {
      const rec = cleanRecord(v);
      if (rec) variants[k] = rec;
    }
    if (!Object.keys(variants).length) continue;
    const used = (g as { used?: unknown }).used;
    out[id] = { used: isNum(used) ? used : 0, variants: capVariants(variants) };
  }
  return capGames(out);
}

// One copy in memory for the app's run; read once, written after each change.
let cache: PriceMemory | null = null;
let loading: Promise<PriceMemory> | null = null;
// Bumped by resetPriceMemoryCache (and so by a "Delete all my data"): work
// started before it must not bring the deleted memory back.
let generation = 0;

async function loadMemory(): Promise<PriceMemory> {
  if (cache) return cache;
  const gen = generation;
  // The .corrupt copy of a damaged value is not written after a delete that ran during the read.
  const epoch = dataEpoch();
  loading ??= AsyncStorage.getItem(PRICE_MEMORY_KEY)
    .then(async (raw) => ((await parseSaved(PRICE_MEMORY_KEY, raw, isPlainObject, epoch)) ? parsePriceMemory(raw) : {}))
    .catch(() => ({}));
  const loaded = await loading;
  if (gen === generation) cache = loaded;
  return loaded;
}

/** Records the top deal for a game and returns the line to show under it (if any). */
export async function rememberPrice(
  gameId: string,
  variant: PriceVariant,
  price: number,
  at: number,
  now: number = Date.now()
): Promise<PriceMemoryLine | null> {
  const gen = generation;
  const memory = await loadMemory();
  const res = observePrice(memory, gameId, variant, price, at, now);
  // Reset (Delete all my data) while this was loading: save nothing.
  if (gen !== generation) return res.line;
  cache = res.memory;
  if (res.memory !== memory) {
    try {
      await AsyncStorage.setItem(PRICE_MEMORY_KEY, JSON.stringify({ v: 1, games: res.memory }));
    } catch {
      // Remembered for this run only.
    }
  }
  return res.line;
}

/**
 * Forgets the in-memory copy, and stops any rememberPrice already running from
 * saving (tests, and for a "Delete all my data": call it before removing
 * PRICE_MEMORY_KEY).
 */
export function resetPriceMemoryCache() {
  generation++;
  cache = null;
  loading = null;
}
