import AsyncStorage from '@react-native-async-storage/async-storage';
import { dataEpoch } from './dataEpoch';
import { shortPrice } from './priceMemory';
import { formatPrice } from './prices';
import { isPlainObject, parseSaved } from './safeStorage';

/**
 * The user's own prices: "what I paid", or a price for a game BoardGamePrices
 * has none for. One per game (a BGG id, or a custom game's id), kept on the
 * phone only. It counts instead of the store price in collection worth, the
 * "without a price" lists and the wishlist, but only in the currency it was
 * typed in: nothing is converted.
 */

export const OWN_PRICES_KEY = '@rfg/ownPrices';
/** The most a price can be. */
export const MAX_OWN_PRICE = 1_000_000;

export type OwnPrice = {
  /** In whole units of `currency`, to the cent. 0 is a price too (a gift). */
  amount: number;
  currency: string;
  /** When it was set (ms). */
  at: number;
};
export type OwnPrices = Record<string, OwnPrice>;

/** The saved shape: versioned so a later change can migrate it. */
type SavedOwnPrices = { v: 1; games: OwnPrices };

const toCents = (n: number) => Math.round(n * 100) / 100;

/** A BGG or custom game id that is safe as an object key. */
export function isPriceId(id: string): boolean {
  return /^[\w-]{1,64}$/.test(id) && !(id in Object.prototype) && id !== 'prototype';
}

/** `value` as a price, or null when it isn't a usable one. */
export function cleanOwnPrice(value: unknown): OwnPrice | null {
  if (!isPlainObject(value)) return null;
  const { amount, currency, at } = value;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > MAX_OWN_PRICE) return null;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  return { amount: toCents(amount), currency, at: typeof at === 'number' && Number.isFinite(at) ? at : 0 };
}

/** The saved price of `id`, if any. */
export function ownPriceOf(prices: OwnPrices, id: string): OwnPrice | undefined {
  return Object.prototype.hasOwnProperty.call(prices, id) ? prices[id] : undefined;
}

/** The amount, when the price was typed in `currency`; else null. */
export function ownPriceIn(entry: OwnPrice | null | undefined, currency: string): number | null {
  return entry && entry.currency === currency ? entry.amount : null;
}

const GROUPED = { ',': /^[1-9]\d{0,2}(,\d{3})+$/, '.': /^[1-9]\d{0,2}(\.\d{3})+$/ } as const;

/** Arabic and Persian digits and marks as the ones the parser reads. */
const westernDigits = (text: string) =>
  text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',');

/**
 * What was typed as an amount, or null when it isn't one. Takes either decimal
 * mark ("45.50", "45,50"), thousands marks ("1,234.50", "1.234,50", "1 234")
 * and a currency sign. A lone mark followed by exactly three digits is
 * thousands: "1,200" is 1200.
 */
export function parsePriceInput(text: string): number | null {
  const sign = '(?:[$€£]|USD|GBP|EUR|DKK|SEK|kr\\.?)';
  let s = westernDigits(text).trim().replace(new RegExp(`^${sign}\\s*|\\s*${sign}$`, 'i'), '');
  // Spaces and apostrophes only between groups of three.
  if (/[\s'’]/.test(s)) {
    if (!/^\d{1,3}([\s'’]\d{3})+([.,]\d{1,2})?$/.test(s)) return null;
    s = s.replace(/[\s'’]/g, '');
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let whole = s;
  let decimals = '';
  if (lastDot >= 0 && lastComma >= 0) {
    // Both marks: the last one is the decimal mark, the other groups thousands.
    const at = Math.max(lastDot, lastComma);
    const group = lastDot > lastComma ? ',' : '.';
    whole = s.slice(0, at);
    decimals = s.slice(at + 1);
    if (!GROUPED[group].test(whole) || !/^\d+$/.test(decimals)) return null;
    whole = whole.split(group).join('');
  } else if (lastDot >= 0 || lastComma >= 0) {
    const mark = lastDot >= 0 ? '.' : ',';
    if (GROUPED[mark].test(s)) {
      whole = s.split(mark).join('');
    } else {
      const parts = s.split(mark);
      if (parts.length !== 2 || parts[1].length > 2) return null;
      [whole, decimals] = parts;
    }
  }
  const n = toCents(Number(`${whole || '0'}.${decimals || '0'}`));
  return Number.isFinite(n) && n <= MAX_OWN_PRICE ? n : null;
}

/** An amount for the input field, with the locale's decimal mark; parsePriceInput reads it back. */
export function priceInputText(amount: number, locale?: string): string {
  const text = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  try {
    return new Intl.NumberFormat(locale).format(1.5).includes(',') ? text.replace('.', ',') : text;
  } catch {
    return text;
  }
}

/** A user's price as shown: "$45", or "$45.50" when there are cents. */
export function ownPriceText(amount: number, currency: string, locale?: string): string {
  return Number.isInteger(amount) ? shortPrice(amount, currency, locale) : formatPrice(amount, currency, locale);
}

/** Saved `games` as prices; bad entries are dropped. */
export function parseOwnPrices(games: unknown): OwnPrices {
  const out: OwnPrices = {};
  if (!isPlainObject(games)) return out;
  for (const [id, raw] of Object.entries(games)) {
    const price = isPriceId(id) ? cleanOwnPrice(raw) : null;
    if (price) out[id] = price;
  }
  return out;
}

/**
 * Reads the saved prices. Throws when storage itself can't be read, so the
 * store never writes over prices it hasn't seen.
 */
export async function readOwnPrices(): Promise<OwnPrices> {
  const epoch = dataEpoch();
  const raw = await AsyncStorage.getItem(OWN_PRICES_KEY);
  // Unreadable text is kept in @rfg/ownPrices.corrupt before it can be written over.
  const saved = await parseSaved<SavedOwnPrices>(
    OWN_PRICES_KEY,
    raw,
    (v) => isPlainObject(v) && isPlainObject(v.games),
    epoch
  );
  return saved ? parseOwnPrices(saved.games) : {};
}

export async function saveOwnPrices(prices: OwnPrices): Promise<void> {
  const saved: SavedOwnPrices = { v: 1, games: prices };
  try {
    await AsyncStorage.setItem(OWN_PRICES_KEY, JSON.stringify(saved));
  } catch (err) {
    // Kept in memory for this run; the next edit tries again.
    console.warn('[ownPrices] could not save your prices:', err);
  }
}
