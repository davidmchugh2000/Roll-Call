/**
 * Editions by name: which part of a game's title names an edition ("Everdell:
 * Collector's Edition"), and what to call an edition on a chip ("Collector's").
 *
 * Pure and offline. services/prices.ts uses it to keep editions apart in
 * Deals and Collection worth; services/editions.ts to find the other editions
 * of a game.
 *
 * The vocabulary is a guess from names seen on BoardGamePrices in Dec 2026.
 * Too short a list only means a missing chip; too long a one could take an
 * unrelated game for an edition, so words are left out when in doubt.
 */
import { normalize, stripLeadingThe } from '@/services/search';

/** One edition of a game. `key` groups the ways of writing it ("Essential", "Essentials"); '' is the standard edition. */
export type Edition = { key: string; label: string };

export const STANDARD_EDITION: Edition = { key: '', label: 'Standard' };

/** Longest label on a chip, for labels that come from the API. */
const MAX_LABEL_CHARS = 28;

/** Words that name an edition by themselves after a ":" or in parentheses ("Foo: Deluxe"), with how a chip shows them. */
const NAMING_WORDS: Record<string, string> = {
  deluxe: 'Deluxe',
  collector: "Collector's",
  collectors: "Collector's",
  special: 'Special',
  limited: 'Limited',
  anniversary: 'Anniversary',
  essential: 'Essential',
  essentials: 'Essential',
  ultimate: 'Ultimate',
  definitive: 'Definitive',
  premium: 'Premium',
  jumbo: 'Jumbo',
  kickstarter: 'Kickstarter',
  retail: 'Retail',
  revised: 'Revised',
};

/** Words that only name an edition next to the word "edition": alone they are too often part of a game's name. */
const EDITION_WORDS: Record<string, string> = {
  royal: 'Royal',
  standard: 'Standard',
  first: '1st',
  second: '2nd',
  third: '3rd',
  fourth: '4th',
  fifth: '5th',
  sixth: '6th',
  seventh: '7th',
  eighth: '8th',
  ninth: '9th',
  tenth: '10th',
};

/** Two words that name an edition together, wherever they stand at the end of a title. */
const NAMING_PAIRS = new Set(['big box', 'complete collection', 'master set']);

const isEditionWord = (w: string) => w === 'edition' || w === 'ed';
const ORDINAL_RE = /^\d{1,3}(st|nd|rd|th)$/;
const isYearWord = (w: string) => w === 'year' || w === 'years';

const has = (map: Record<string, string>, w: string) => Object.prototype.hasOwnProperty.call(map, w);

/** A title for comparing: no case, accents, apostrophes or punctuation, and no leading "The". */
export function normalizeTitle(title: string): string {
  return stripLeadingThe(normalize(title));
}

type Token = { word: string; start: number; end: number; /** After a ":", a dash or an opening bracket. */ separated: boolean };

function tokenize(title: string): Token[] {
  const tokens: Token[] = [];
  const re = /[^\s:()[\].,!\-–—]+/g;
  let end = 0;
  for (let m = re.exec(title); m; m = re.exec(title)) {
    tokens.push({
      word: normalize(m[0]),
      start: m.index,
      end: m.index + m[0].length,
      separated: /[:([\-–—]/.test(title.slice(end, m.index)),
    });
    end = m.index + m[0].length;
  }
  return tokens;
}

/** Where the run of edition words at the end of the title begins (tokens.length when there is none). */
function runStart(tokens: Token[]): number {
  let i = tokens.length;
  while (i > 0) {
    const w = tokens[i - 1].word;
    const before = i > 1 ? tokens[i - 2].word : '';
    if (NAMING_PAIRS.has(`${before} ${w}`)) i -= 2;
    // "10 Year", "10 Years"
    else if (isYearWord(w) && /^\d{1,3}(st|nd|rd|th)?$/.test(before)) i -= 2;
    else if (isEditionWord(w) || has(NAMING_WORDS, w) || has(EDITION_WORDS, w) || ORDINAL_RE.test(w)) i -= 1;
    // "…: The Complete Collection", but not the "the" of a name
    else if (w === 'the' && i < tokens.length && tokens[i - 1].separated) i -= 1;
    else break;
  }
  return i;
}

/** Whether these words, at the end of a title, surely name an edition. */
function namesEdition(run: Token[]): boolean {
  const words = run.map((t) => t.word);
  const names = words.filter((w) => !isEditionWord(w) && w !== 'the');
  if (names.length === 0) return false;
  if (words.some(isEditionWord)) return true;
  if (words.some((w, i) => i > 0 && NAMING_PAIRS.has(`${words[i - 1]} ${w}`))) return true;
  // "Tsuro Deluxe", "Small World 10th Anniversary"
  if (words.includes('deluxe') || (words.includes('anniversary') && names.length > 1)) return true;
  // "20th Century Limited" is a name, "Foo: Limited" an edition.
  return run[0].separated && words.some((w) => has(NAMING_WORDS, w));
}

/**
 * Splits a title into the game's own name and the edition named at its end:
 * "Everdell: Collector's Edition" -> { core: "Everdell", label: "Collector's" }.
 * `label` is null when no edition is named; `core` is never empty (a game
 * called "Deluxe" is just that).
 */
export function splitEdition(title: string): { core: string; label: string | null } {
  const whole = title.trim();
  const tokens = tokenize(whole);
  // The longest run first; a shorter one when that would leave no name.
  for (let i = runStart(tokens); i < tokens.length; i++) {
    const run = tokens.slice(i);
    if (!namesEdition(run)) continue;
    const core = whole.slice(0, tokens[i].start).replace(/[\s:([,\-–—]+$/, '');
    if (!['', 'the', 'a', 'an'].includes(normalize(core))) return { core, label: editionFromLabel(whole.slice(tokens[i].start)).label };
  }
  return { core: whole, label: null };
}

/**
 * An edition from its label, as the API sends it ("Deluxe", "Collector's
 * Edition", "2019") or as a title spells it ("The Complete Collection").
 */
export function editionFromLabel(label: string): Edition {
  const parts = tokenize(label)
    .map((t) => ({ word: t.word, text: label.slice(t.start, t.end) }))
    .filter(({ word }) => word && word !== 'the' && word !== 'version' && !isEditionWord(word));
  if (parts.every(({ word }) => word === 'standard' || word === 'regular')) return STANDARD_EDITION;

  const shown = parts.map(({ word, text }) =>
    has(NAMING_WORDS, word)
      ? NAMING_WORDS[word]
      : has(EDITION_WORDS, word)
      ? EDITION_WORDS[word]
      : ORDINAL_RE.test(word)
      ? word
      : text.charAt(0).toUpperCase() + text.slice(1)
  );
  let text = shown.join(' ');
  if (text.length > MAX_LABEL_CHARS) text = `${text.slice(0, MAX_LABEL_CHARS - 1).trim()}…`;
  // "2019" or "2nd" alone says little.
  if (shown.every((s) => /^\d+(st|nd|rd|th)?$/.test(s))) text = `${text} edition`;

  const anniversary = parts.some((p) => p.word === 'anniversary');
  const key = shown
    .map((s) => normalize(s).replace(/^(\d+)(st|nd|rd|th)$/, '$1'))
    // "10 Year Anniversary" is the "10th Anniversary"
    .filter((w) => !(anniversary && isYearWord(w)))
    .sort()
    .join(' ');
  return { key, label: text };
}

/** The edition an item is: what the API says, else what its name ends with, else the standard one. */
export function editionOf(item: { name?: string; edition?: string }): Edition {
  const label = item.edition || splitEdition(item.name ?? '').label;
  return label ? editionFromLabel(label) : STANDARD_EDITION;
}

/** The edition for a sentence: "Deluxe edition", "2019 edition", "Complete Collection". */
export function editionPhrase(label: string): string {
  return /(edition|collection|box|set)$/i.test(label) ? label : `${label} edition`;
}

/**
 * The edition `item` is of the game called `core`, or null when it is
 * something else: an add-on, another game in the series, an insert. After the
 * game's name only an edition phrase, or the item's own API label, may follow.
 */
export function matchEdition(item: { name: string; edition?: string }, core: string): Edition | null {
  const wanted = normalizeTitle(core);
  const full = normalizeTitle(item.name);
  if (!wanted) return null;
  if (full === wanted) return editionOf({ edition: item.edition });
  const split = splitEdition(item.name);
  if (split.label !== null && normalizeTitle(split.core) === wanted) return editionOf(item);
  // An edition in words this file doesn't know, but which the API gives as the label.
  if (item.edition && full.startsWith(`${wanted} `)) {
    const rest = editionFromLabel(full.slice(wanted.length + 1));
    const own = editionFromLabel(item.edition);
    if (own.key && rest.key === own.key) return own;
  }
  return null;
}
