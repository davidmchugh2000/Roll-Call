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
};

/** Shorthand in the API's labels. In a name they are left alone. */
const SHORT_LABELS: Record<string, string> = { ks: 'kickstarter', ce: 'collectors' };

/** Only names an edition next to the word "edition" ("Hive Royal" is a name). */
const EDITION_WORDS: Record<string, string> = { royal: 'Royal' };

/** Two words that name an edition together, wherever they stand at the end of a title. */
const NAMING_PAIRS = new Set(['big box', 'complete collection', 'master set']);

const ORDINAL_WORDS: Record<string, string> = {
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
  eleventh: '11th',
  twelfth: '12th',
};

/**
 * Words for a printing of the same product, not another product: a revision,
 * a language, a country. A shop's "2019", "2nd edition" or "English" copy is
 * simply the game, so these never make an edition of their own.
 */
const PRINTING_WORDS = new Set(
  (
    'standard regular basic normal retail revised new print printing reprint run release rules text language languages only and ' +
    'multilingual multilanguage multi lingual bilingual trilingual international import ' +
    'english german french spanish italian dutch polish portuguese danish swedish norwegian finnish icelandic czech slovak ' +
    'hungarian romanian bulgarian greek turkish russian ukrainian japanese chinese simplified traditional korean thai ' +
    'vietnamese hebrew arabic persian latvian lithuanian estonian slovenian croatian serbian catalan basque brazilian ' +
    'indonesian nordic scandinavian european american british canadian australian ' +
    'deutsch francais espanol italiano nederlands polski portugues dansk svenska norsk suomi cesky magyar ' +
    'usa uk eu eng ger deu fra fre esp spa ita ned nld pol por rus jpn chn kor ' +
    'america europe england britain germany france spain italy netherlands holland belgium austria switzerland poland portugal ' +
    'denmark sweden norway finland iceland czechia slovakia hungary romania bulgaria greece turkey russia ukraine canada ' +
    'australia brazil mexico japan china taiwan korea ' +
    'north south latin mexican swiss belgian reissue updated ' +
    'englisch deutsche deutscher ausgabe auflage anglais francaise engelsk tysk utgava udgave utgave ' +
    // Codes, as languages or countries
    'en gb us ca au de at ch fr be es mx it nl pl pt br da dk sv se no nb fi is cs cz sk hu ro bg el gr tr ru ua ja jp zh cn ' +
    'tw ko kr th vi he ar lv lt et ee sl si hr sr ie nz'
  ).split(' ')
);
/** Countries of two words, read as one. */
const PRINTING_PAIRS = new Set(['united states', 'united kingdom', 'great britain', 'new zealand', 'czech republic', 'south korea', 'hong kong']);

const isEditionWord = (w: string) => w === 'edition' || w === 'ed';
const ORDINAL_RE = /^\d{1,3}(st|nd|rd|th)$/;
const isYearWord = (w: string) => w === 'year' || w === 'years';

const has = (map: Record<string, string>, w: string) => Object.prototype.hasOwnProperty.call(map, w);
const isOrdinal = (w: string) => ORDINAL_RE.test(w) || has(ORDINAL_WORDS, w);
/** "20th", "tenth", "10": of an anniversary, else a printing. */
const isCount = (w: string) => isOrdinal(w) || /^\d{1,3}$/.test(w);

/** A title for comparing: no case, accents, apostrophes or punctuation, and no leading "The". */
export function normalizeTitle(title: string): string {
  return stripLeadingThe(normalize(title));
}

type Token = { word: string; text: string; start: number; end: number; /** After a ":", a dash or an opening bracket. */ separated: boolean };

function tokenize(title: string): Token[] {
  const tokens: Token[] = [];
  const re = /[^\s:()[\].,!/+\-–—]+/g;
  let end = 0;
  for (let m = re.exec(title); m; m = re.exec(title)) {
    tokens.push({
      word: normalize(m[0]),
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
      separated: /[:([\-–—]/.test(title.slice(end, m.index)),
    });
    end = m.index + m[0].length;
  }
  return tokens;
}

/** How many of the words ending before `end` name an edition as one unit ("20th anniversary", "big box", "deluxe"); 0 when none. */
function namingUnit(words: string[], end: number): number {
  const w = words[end - 1];
  const before = words[end - 2] ?? '';
  if (NAMING_PAIRS.has(`${before} ${w}`)) return 2;
  if (w === 'anniversary') {
    if (isYearWord(before) && isCount(words[end - 3] ?? '')) return 3;
    return isCount(before) ? 2 : 1;
  }
  // "10 Year Edition"
  if (isYearWord(w) && isCount(before)) return 2;
  return has(NAMING_WORDS, w) || has(EDITION_WORDS, w) ? 1 : 0;
}

/** Where the run of edition words at the end of the title begins (tokens.length when there is none). */
function runStart(tokens: Token[]): number {
  const words = tokens.map((t) => t.word);
  let i = tokens.length;
  while (i > 0) {
    const unit = namingUnit(words, i);
    if (unit > 0) i -= unit;
    // Not the "edition" of "Second Edition Deluxe"
    else if (isEditionWord(words[i - 1]) && namingUnit(words, i - 1) > 0) i -= 1;
    // "…: The Complete Collection", but not the "the" of a name
    else if (words[i - 1] === 'the' && i < tokens.length && tokens[i - 1].separated) i -= 1;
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

/** The tokens without a printing named after the edition: "Foo Deluxe Edition (2nd Edition)", "Foo: Deluxe Edition (English)". */
function withoutPrinting(tokens: Token[]): Token[] {
  let end = tokens.length;
  while (end > 0) {
    const { word, text, separated } = tokens[end - 1];
    const before = tokens[end - 2]?.word ?? '';
    // Two letters are a language only as a code in brackets, "(EN)".
    const isPrint = (w: string) => (w.length > 2 && PRINTING_WORDS.has(w)) || isOrdinal(w) || /^\d{4}$/.test(w);
    if (PRINTING_PAIRS.has(`${before} ${word}`) || ((isEditionWord(word) || word === 'version') && isPrint(before))) end -= 2;
    else if (isPrint(word) || (separated && /^[A-Z]{2}$/.test(text) && PRINTING_WORDS.has(word))) end -= 1;
    else break;
  }
  if (end === tokens.length || end === 0) return tokens;
  // Set off from the edition, or it is part of the name ("Monopoly Deluxe America").
  const setOff = tokens[end].separated || isEditionWord(tokens[end - 1].word) || tokens.slice(end).some((t) => isEditionWord(t.word));
  return setOff ? tokens.slice(0, end) : tokens;
}

/**
 * Splits a title into the game's own name and the edition named at its end:
 * "Everdell: Collector's Edition" -> { core: "Everdell", label: "Collector's" }.
 * `label` is null when no edition is named; `core` is never empty (a game
 * called "Deluxe" is just that). "Twilight Imperium: Fourth Edition" stays
 * whole: a numbered or revised edition is a game of its own on BGG.
 */
export function splitEdition(title: string): { core: string; label: string | null } {
  const whole = title.trim();
  const tokens = withoutPrinting(tokenize(whole));
  // The longest run first; a shorter one when that would leave no name.
  for (let i = runStart(tokens); i < tokens.length; i++) {
    if (!namesEdition(tokens.slice(i))) continue;
    const core = whole.slice(0, tokens[i].start).replace(/[\s:([,\-–—]+$/, '');
    if (['', 'the', 'a', 'an'].includes(normalize(core))) continue;
    return { core, label: editionFromLabel(whole.slice(tokens[i].start, tokens[tokens.length - 1].end)).label };
  }
  return { core: whole, label: null };
}

/**
 * An edition from its label, as the API sends it ("Deluxe", "Collector's
 * Edition") or as a title spells it ("The Complete Collection"). A label that
 * only tells the printing or language ("2019", "2nd edition", "Retail",
 * "English/German") is the standard edition.
 */
export function editionFromLabel(label: string): Edition {
  const parts = tokenize(label)
    .map((t) => (has(SHORT_LABELS, t.word) ? { ...t, word: SHORT_LABELS[t.word] } : t))
    .filter(({ word }) => word && word !== 'the' && word !== 'version' && !isEditionWord(word));
  const words = parts.map((p) => p.word);
  const naming = new Set<number>();
  for (let end = words.length; end > 0; ) {
    const unit = namingUnit(words, end);
    for (let i = end - unit; i < end; i++) naming.add(i);
    end -= unit || 1;
  }
  const isPrinting = (w: string, i: number) =>
    PRINTING_WORDS.has(w) ||
    isOrdinal(w) ||
    /^\d{1,4}$/.test(w) ||
    PRINTING_PAIRS.has(`${w} ${words[i + 1]}`) ||
    PRINTING_PAIRS.has(`${words[i - 1]} ${w}`);
  // Every word understood: leave the printing out ("English Deluxe" is the
  // deluxe one). Else keep the label as it is, not to garble a name.
  const understood = words.every((w, i) => naming.has(i) || isPrinting(w, i));
  if (understood && naming.size === 0) return STANDARD_EDITION;

  const shown = parts
    .filter((_, i) => !understood || naming.has(i))
    .map(({ word, text }) => {
      if (has(NAMING_WORDS, word)) return NAMING_WORDS[word];
      if (has(ORDINAL_WORDS, word)) return ORDINAL_WORDS[word];
      return ORDINAL_RE.test(word) ? word : text.charAt(0).toUpperCase() + text.slice(1);
    });
  let text = shown.join(' ');
  if (text.length > MAX_LABEL_CHARS) text = `${text.slice(0, MAX_LABEL_CHARS - 1).trim()}…`;

  const anniversary = words.includes('anniversary');
  const key = shown
    .map((s) => normalize(s).replace(/^(\d+)(st|nd|rd|th)$/, '$1'))
    // "10 Year Anniversary" is the "10th Anniversary"
    .filter((w) => !(anniversary && isYearWord(w)))
    .sort()
    .join(' ');
  return { key, label: text };
}

/**
 * The edition an item is: what its name ends with (when the API's label is
 * another one, the name is the surer), or the API's label when the name says
 * nothing; the standard one when neither names a real edition.
 */
export function editionOf(item: { name?: string; edition?: string }): Edition {
  const byLabel = item.edition ? editionFromLabel(item.edition) : STANDARD_EDITION;
  const suffix = splitEdition(item.name ?? '').label;
  if (!suffix) return byLabel;
  const byName = editionFromLabel(suffix);
  return byName.key === byLabel.key ? byLabel : byName;
}

/**
 * True when an item's name or label has a word for another product in it
 * ("Deluxe", "10th Anniversary", "Big Box"). A label the vocabulary doesn't
 * know ("A New Challenge", an ordinary printing of Pandemic) says nothing
 * either way. Reads the whole label, not the chip's shortened one.
 */
export function isSpecialEdition(item: { name?: string; edition?: string }): boolean {
  if (splitEdition(item.name ?? '').label) return true;
  const words = tokenize(item.edition ?? '').map((t) => (has(SHORT_LABELS, t.word) ? SHORT_LABELS[t.word] : t.word));
  return words.some((_, i) => namingUnit(words, i + 1) > 0);
}

/** The edition for a sentence: "Deluxe edition", "Complete Collection". */
export function editionPhrase(label: string): string {
  return /(edition|collection|box|set)$/i.test(label) ? label : `${label} edition`;
}

/**
 * The edition `item` is of the game called `core`, or null when it is
 * something else: an add-on, another game in the series, an insert. After the
 * game's name only an edition phrase, or the item's own API label, may follow.
 * The game's name alone, or with only a printing label, is the standard edition.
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
