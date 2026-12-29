/**
 * As-you-type game search over the bundled BGG index (data/search-index.json).
 *
 * Pure TypeScript, no network. Names and queries are normalized the same way
 * (case, diacritics, punctuation, "&" -> "and", a leading "the" is optional),
 * then a game matches when every query word is a prefix of one of its words,
 * or, failing that, within a small number of typos (restricted
 * Damerau-Levenshtein, so a swapped pair of letters counts as one typo).
 *
 * Results are ordered by match quality, then BGG rank:
 *   exact name, or a name whose base (before a colon) is the whole query
 *   ("twilight imperium" -> "Twilight Imperium: Fourth Edition"; these rank
 *   together, so the better BGG rank leads) > whole name within a typo or two of the query ("catann" ->
 *   "Catan") > name starts with the query > words in order > words in any
 *   order (or the query without spaces, e.g. "trex" for "T-Rex") > typos.
 *
 * The index (normalized names, a sorted word list and word -> games postings)
 * is built once, lazily, on the first search.
 */

export type CatalogGame = { id: string; name: string; year: number; rank: number };
/** One row of data/search-index.json: [bggId, name, year (0 = unknown), rank]. */
export type IndexRow = [number, string, number, number];

export type MatchKind = 'exact' | 'prefix' | 'words' | 'fuzzy';
export type SearchResult = CatalogGame & { match: MatchKind; edits: number };

type Entry = {
  game: CatalogGame;
  /** Normalized name. */
  full: string;
  /** Normalized name without a leading "the". */
  alt: string;
  /** full and alt without spaces. */
  compact: string;
  compactAlt: string;
  /** Normalized name before its first colon, without a leading "the"; "" when there is no colon. */
  base: string;
  /** First letter of each word of full and alt: "lotrdfme" for The Lord of the Rings: Duel for Middle-earth. */
  initials: string;
  initialsAlt: string;
  tokens: string[];
};

export type SearchIndex = {
  entries: Entry[];
  /** Every distinct word, sorted, for prefix lookups by binary search. */
  words: string[];
  /** Word -> indexes into entries. */
  postings: Map<string, number[]>;
};

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

// Letters NFKD does not split into base letter + accent.
const FOLD: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};
const FOLD_RE = /[ßæœøłđðþı]/g;
// Combining accents left over after NFKD.
const MARKS_RE = /[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;
// Apostrophes join words ("Rubik's" -> "rubiks").
const APOSTROPHES_RE = /['‘’ʼ`´]/g;
// ASCII punctuation, Latin-1 symbols, general punctuation (dashes, quotes,
// ellipsis), arrows/math/dingbats (e.g. the heart in "Bullet♥︎"), CJK
// punctuation, variation selectors, fullwidth punctuation and emoji
// (surrogates). Letters of any script are kept.
const SEPARATORS_RE =
  /[\u0000-/:-@[-`{-¿×÷ -⁯℀-⯿　-〿︀-️！-／：-＠\ud800-\udfff]+/g;

const hasNormalize = typeof ''.normalize === 'function';

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function normalize(text: string): string {
  let s = text.toLowerCase();
  if (hasNormalize) s = s.normalize('NFKD');
  return s
    .replace(MARKS_RE, '')
    .replace(FOLD_RE, (c) => FOLD[c])
    .replace(/&/g, ' and ')
    .replace(APOSTROPHES_RE, '')
    .replace(SEPARATORS_RE, ' ')
    .trim();
}

/** Drops a leading "the " (but leaves "the" alone). Input must be normalized. */
export function stripLeadingThe(normalized: string): string {
  return normalized.startsWith('the ') ? normalized.slice(4) : normalized;
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(' ') : [];
}

// ---------------------------------------------------------------------------
// Edit distance
// ---------------------------------------------------------------------------

let rowA = new Int32Array(64);
let rowB = new Int32Array(64);
let rowC = new Int32Array(64);

/**
 * Restricted Damerau-Levenshtein distance (insert, delete, substitute, swap
 * two adjacent letters) between `query` and `target`, giving up early once it
 * exceeds `max`. With `prefix`, compares `query` with the closest prefix of
 * `target`, so "glomh" is 1 edit from "gloomhaven". Returns max + 1 when the
 * distance is over `max`.
 */
export function editDistance(query: string, target: string, max: number, prefix = false): number {
  const m = query.length;
  const n = prefix ? Math.min(target.length, m + max) : target.length;
  if (prefix ? n < m - max : Math.abs(m - n) > max) return max + 1;
  if (n + 1 > rowA.length) {
    rowA = new Int32Array(n + 1);
    rowB = new Int32Array(n + 1);
    rowC = new Int32Array(n + 1);
  }
  let prev2 = rowA; // row i - 2
  let prev = rowB; // row i - 1
  let cur = rowC;
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    const qc = query.charCodeAt(i - 1);
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const tc = target.charCodeAt(j - 1);
      let v = prev[j - 1] + (qc === tc ? 0 : 1);
      const del = prev[j] + 1;
      if (del < v) v = del;
      const ins = cur[j - 1] + 1;
      if (ins < v) v = ins;
      if (
        i > 1 &&
        j > 1 &&
        qc === target.charCodeAt(j - 2) &&
        query.charCodeAt(i - 2) === tc &&
        prev2[j - 2] + 1 < v
      ) {
        v = prev2[j - 2] + 1;
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prev2;
    prev2 = prev;
    prev = cur;
    cur = t;
  }

  let d = prev[n];
  if (prefix) for (let j = Math.max(0, m - max); j < n; j++) if (prev[j] < d) d = prev[j];
  return d > max ? max + 1 : d;
}

/** How many typos a query word of this length may have. */
export function maxEditsFor(length: number): number {
  if (length < 4) return 0;
  if (length < 7) return 1;
  return 2;
}

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

export function buildSearchIndex(rows: ReadonlyArray<IndexRow | CatalogGame>): SearchIndex {
  const entries: Entry[] = [];
  const postings = new Map<string, number[]>();
  for (const row of rows) {
    const game: CatalogGame = Array.isArray(row)
      ? { id: String(row[0]), name: row[1], year: row[2], rank: row[3] }
      : row;
    const full = normalize(game.name);
    if (!full) continue;
    const alt = stripLeadingThe(full);
    const tokens = tokenize(full);
    const colon = game.name.indexOf(':');
    const base = colon > 0 ? stripLeadingThe(normalize(game.name.slice(0, colon))) : '';
    const initials = tokens.map((t) => t[0]).join('');
    const index = entries.length;
    entries.push({
      game,
      full,
      alt,
      compact: full.replace(/ /g, ''),
      compactAlt: alt.replace(/ /g, ''),
      base,
      initials,
      initialsAlt: alt === full ? initials : initials.slice(1),
      tokens,
    });
    for (const t of new Set(tokens)) {
      const list = postings.get(t);
      if (list) list.push(index);
      else postings.set(t, [index]);
    }
  }
  const words = Array.from(postings.keys()).sort();
  return { entries, words, postings };
}

function lowerBound(sorted: string[], key: string): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Cheap filter before the edit distance: the first letters must line up. */
function couldBeTypo(q: string, w: string): boolean {
  return q[0] === w[0] || q[1] === w[1] || (q[0] === w[1] && q[1] === w[0]);
}

/** Games with a word matching query word `q`: entry index -> typos used. */
function wordMatches(index: SearchIndex, q: string, fuzzy: boolean): Map<number, number> {
  const out = new Map<number, number>();
  const { words, postings } = index;
  for (let i = lowerBound(words, q); i < words.length && words[i].startsWith(q); i++) {
    for (const e of postings.get(words[i])!) out.set(e, 0);
  }
  const max = fuzzy ? maxEditsFor(q.length) : 0;
  if (max === 0) return out;
  for (const w of words) {
    if (w.length < q.length - max || !couldBeTypo(q, w)) continue;
    const d = editDistance(q, w, max, true);
    if (d === 0 || d > max) continue;
    for (const e of postings.get(w)!) {
      const had = out.get(e);
      if (had === undefined || d < had) out.set(e, d);
    }
  }
  return out;
}

/** True when the query words prefix-match the name's words in order. */
function wordsInOrder(tokens: string[], query: string[]): boolean {
  let pos = 0;
  for (const q of query) {
    while (pos < tokens.length && !tokens[pos].startsWith(q)) pos++;
    if (pos === tokens.length) return false;
    pos++;
  }
  return true;
}

const TIER_EXACT = 0;
const TIER_NEAR = 1;
const TIER_PREFIX = 2;
const TIER_IN_ORDER = 3;
const TIER_ANY_ORDER = 4;
const TIER_FUZZY = 5;

/**
 * Typos allowed when the whole query is compared with the whole title (the
 * TIER_NEAR pass). Stricter than maxEditsFor: this tier outranks real prefix
 * matches, so a short query being typed ("carca") must not jump to "Carta".
 */
export function maxWholeTitleEdits(length: number): number {
  if (length < 6) return 0;
  if (length < 9) return 1;
  return 2;
}

// `whole` is 0 when the query covers the whole name (same number of words),
// used to order typo matches: "tikcet to ride" -> Ticket to Ride first.
type Candidate = { entry: Entry; tier: number; edits: number; whole: number; lead?: boolean };

function collect(
  index: SearchIndex,
  q: string,
  qAlt: string,
  qTokens: string[],
  fuzzy: boolean
): Map<number, Candidate> {
  const found = new Map<number, Candidate>();
  const maps = qTokens.map((t) => wordMatches(index, t, fuzzy)).sort((a, b) => a.size - b.size);

  if (maps.length) {
    for (const [e, firstEdits] of maps[0]) {
      let edits = firstEdits;
      let ok = true;
      for (let k = 1; k < maps.length; k++) {
        const d = maps[k].get(e);
        if (d === undefined) {
          ok = false;
          break;
        }
        edits += d;
      }
      if (!ok) continue;
      const entry = index.entries[e];
      let tier: number;
      if (edits > 0) tier = TIER_FUZZY;
      else if (entry.full === q || entry.alt === qAlt || entry.full === qAlt) tier = TIER_EXACT;
      else if (entry.full.startsWith(q) || entry.alt.startsWith(qAlt) || entry.full.startsWith(qAlt))
        tier = TIER_PREFIX;
      else if (wordsInOrder(entry.tokens, qTokens)) tier = TIER_IN_ORDER;
      else tier = TIER_ANY_ORDER;
      const words = entry.tokens.length - (entry.alt === entry.full ? 0 : 1);
      const whole = words === qTokens.length ? 0 : 1;
      // "twilight imperium" is the base of "Twilight Imperium: Fourth Edition":
      // as good a match as the plain "Twilight Imperium", so BGG rank decides.
      const lead = tier === TIER_PREFIX && entry.base !== '' && entry.base === qAlt;
      found.set(e, { entry, tier, edits, whole, lead });
    }
  }

  // The query typed without its spaces, or a name's words typed together:
  // "trex" for "T-Rex", "brassbir" for "Brass: Birmingham". A short one-word
  // query can also be initials: "lotr", "ttr".
  const qCompact = qAlt.replace(/ /g, '');
  if (qCompact.length >= 3) {
    const initials = qTokens.length === 1 && qCompact.length <= 6;
    const { entries } = index;
    for (let e = 0; e < entries.length; e++) {
      const entry = entries[e];
      if (
        entry.compactAlt.startsWith(qCompact) ||
        entry.compact.startsWith(qCompact) ||
        (initials && (entry.initialsAlt.startsWith(qCompact) || entry.initials.startsWith(qCompact)))
      ) {
        // "7wonders" is the whole name of "7 Wonders", not of "7 Wonders Duel".
        const same = entry.compactAlt === qCompact || entry.compact === qCompact;
        const tier = same ? TIER_EXACT : TIER_ANY_ORDER;
        const had = found.get(e);
        if (!had || had.tier > tier) found.set(e, { entry, tier, edits: 0, whole: same ? 0 : 1 });
      }
    }
  }

  // A title that is the whole query give or take a typo: "catann" is "Catan",
  // not "Catan: New Energies" (which only matches because "catann" is also
  // "catan" + "n" of "new" with the spaces removed). Beats prefix matches of
  // longer titles; exact matches keep their own, better tier.
  const nearMax = maxWholeTitleEdits(q.length);
  if (nearMax > 0) {
    const { entries } = index;
    for (let e = 0; e < entries.length; e++) {
      const entry = entries[e];
      const had = found.get(e);
      if (had && had.tier <= TIER_NEAR) continue;
      let d = nearMax + 1;
      if (couldBeTypo(q, entry.full)) d = editDistance(q, entry.full, nearMax);
      if (entry.alt !== entry.full && d > 0 && couldBeTypo(qAlt, entry.alt)) {
        d = Math.min(d, editDistance(qAlt, entry.alt, nearMax));
      }
      if (d >= 1 && d <= nearMax) found.set(e, { entry, tier: TIER_NEAR, edits: d, whole: 0 });
    }
  }
  return found;
}

const MATCH_KIND: MatchKind[] = ['exact', 'fuzzy', 'prefix', 'words', 'words', 'fuzzy'];

/** Longest query searched, in characters. The rest is ignored (a pasted paragraph would take seconds). */
export const MAX_QUERY_CHARS = 100;
/** Most query words searched. */
export const MAX_QUERY_WORDS = 8;

/** Whole result counts only: NaN, negatives and fractions fall back to sane values. */
function sanitizeLimit(limit: number, fallback: number): number {
  if (typeof limit !== 'number' || Number.isNaN(limit)) return fallback;
  return Math.max(0, Math.floor(limit));
}

/** Numeric ids compare as numbers, so ties never depend on the order games were indexed. */
function byId(a: string, b: string): number {
  return Number(a) - Number(b) || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * A base-of-the-title match joins the exact matches only when its BGG rank,
 * times this, still beats the best exact match: an expansion or edition has
 * to be well ahead of the plain title to lead ("Twilight Imperium: Fourth Edition", 7, over "Twilight
 * Imperium", 6171), not a little ahead ("Ticket to Ride: Europe", 150, under
 * "Ticket to Ride", 200).
 */
export const BASE_MATCH_RANK_PENALTY = 4;

/**
 * Exact matches and base-of-the-title matches sort together. A whole-title
 * typo match ("gloom" for "gloomh") drops below the titles that start with
 * what was typed, when there are any: the user is most likely still typing
 * "Gloomhaven" (review M11). With no such title it keeps its place ("catann"
 * -> Catan).
 */
const rankTier = (c: Candidate, typedPrefix: boolean) =>
  c.lead ? TIER_EXACT : typedPrefix && c.tier === TIER_NEAR ? TIER_PREFIX + 0.5 : c.tier;

/**
 * Searches the index. Best matches first, then by BGG rank, shortest name and
 * id, so the order never depends on the input order. A non-string, empty or
 * punctuation-only query finds nothing.
 */
export function searchIndex(index: SearchIndex, query: string, rawLimit = 30): SearchResult[] {
  if (typeof query !== 'string') return [];
  const limit = sanitizeLimit(rawLimit, 30);
  if (limit === 0) return [];
  const q = normalize(query.trim().slice(0, MAX_QUERY_CHARS));
  if (!q) return [];
  const qAlt = stripLeadingThe(q);
  const qTokens = tokenize(qAlt).slice(0, MAX_QUERY_WORDS);

  let found = collect(index, q, qAlt, qTokens, false);
  // Typos only when the exact matches don't fill the list: fuzzy results
  // always rank below them anyway.
  if (found.size < limit) found = collect(index, q, qAlt, qTokens, true);

  // Base-of-the-title matches (lead) that are far better ranked than the best
  // exact match sort with the exact ones; the rest stay prefix matches.
  let bestExact = Infinity;
  for (const c of found.values()) if (c.tier === TIER_EXACT && c.edits === 0) bestExact = Math.min(bestExact, c.entry.game.rank);
  for (const c of found.values()) c.lead = !!c.lead && c.entry.game.rank * BASE_MATCH_RANK_PENALTY < bestExact;
  let typedPrefix = false;
  for (const c of found.values()) if (c.tier === TIER_PREFIX) typedPrefix = true;

  return Array.from(found.values())
    .sort(
      (a, b) =>
        rankTier(a, typedPrefix) - rankTier(b, typedPrefix) ||
        a.edits - b.edits ||
        (a.tier === TIER_FUZZY ? a.whole - b.whole : 0) ||
        a.entry.game.rank - b.entry.game.rank ||
        a.entry.full.length - b.entry.full.length ||
        byId(a.entry.game.id, b.entry.game.id)
    )
    .slice(0, limit)
    .map(({ entry, tier, edits }) => ({ ...entry.game, match: MATCH_KIND[tier], edits }));
}

// ---------------------------------------------------------------------------
// The bundled catalog
// ---------------------------------------------------------------------------

type IndexFile = { v: number; sample?: boolean; generatedAt: string; count: number; games: IndexRow[] };

let catalog: SearchIndex | null = null;
let catalogById: Map<string, CatalogGame> | null = null;

function loadFile(): IndexFile {
  // Required lazily so the ~0.8 MB of JSON is only parsed when search is used.
  return require('@/data/search-index.json') as IndexFile;
}

/** The bundled index, built on first use (~20k games). */
export function getCatalogIndex(): SearchIndex {
  if (!catalog) catalog = buildSearchIndex(loadFile().games);
  return catalog;
}

/** Searches the bundled index. */
export function searchCatalog(query: string, limit?: number): SearchResult[] {
  return searchIndex(getCatalogIndex(), query, limit);
}

/** A game from the bundled index, if it is there (ranked games only). */
export function getCatalogGame(id: string): CatalogGame | undefined {
  if (!catalogById) {
    catalogById = new Map(getCatalogIndex().entries.map((e) => [e.game.id, e.game]));
  }
  return catalogById.get(id);
}

// ---------------------------------------------------------------------------
// Searching your own lists (Collection, Friends)
// ---------------------------------------------------------------------------

/** A title to sort by: "The Crew" goes under C, "A Feast for Odin" under F. */
export function sortTitle(title: string): string {
  return title.replace(/^\s*(?:the|an|a)\s+(?=\S)/i, '');
}

type Titled = { bggId: string; title: string };

/** An index over a list of games, to reuse across keystrokes. */
export function buildGameIndex(items: ReadonlyArray<Titled>): SearchIndex {
  return buildSearchIndex(items.map((g) => ({ id: g.bggId, name: g.title, year: 0, rank: 0 })));
}

/**
 * The games a search shows, in their original order: titles that contain the
 * query (as before) or match it word by word; when there are none, typo
 * matches, so "wingspn" finds "Wingspan". A blank query shows everything. Pass an index from buildGameIndex to reuse it.
 */
export function searchGames<T extends Titled>(
  items: ReadonlyArray<T>,
  query: string,
  index: SearchIndex = buildGameIndex(items)
): T[] {
  if (typeof query !== 'string' || !query.trim()) return [...items];
  const lower = query.toLowerCase();
  const found = searchIndex(index, query, Math.max(items.length, 1));
  const plain = new Set(found.filter((r) => r.edits === 0).map((r) => r.id));
  const exact = items.filter((g) => g.title.toLowerCase().includes(lower) || plain.has(g.bggId));
  // Typo matches only when nothing matches as typed, so "king" doesn't also
  // show (and "Enable N shown" switch) Wingspan (review M10).
  if (exact.length > 0) return exact;
  const typos = new Set(found.map((r) => r.id));
  return items.filter((g) => typos.has(g.bggId));
}
