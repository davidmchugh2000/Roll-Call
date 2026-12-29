/**
 * The Complexity sheet on the game page: a ramp of how much effort a game
 * takes to learn, rising slowly then steeply across BGG weight 1–5, with this
 * game marked on it, up to 5 of the player's own games as dots on it, and one
 * sentence comparing the game with its nearest neighbours on their shelf.
 *
 * The ramp is a formula, not data: a steep exponential normalised to run
 * from 0 at weight 1 to 1 at weight 5, f(w) = (e^(k(w−1)) − 1) / (e^(4k) − 1)
 * with k = STEEPNESS. Steepness and band words are guesses. Pure functions; the
 * sheet is components/ComplexitySheet.tsx.
 */
import { COMPLEXITY_CUTOFFS, complexityLabel } from './xmlParser';
import type { ComplexityLabel, GameEntry, GamePref } from '@/types/bgg';

export const WEIGHT_MIN = 1;
export const WEIGHT_MAX = 5;
/**
 * How fast effort grows per point of weight (k in the ramp formula). At 1.0
 * the curve gets steeper than its average slope at weight 3.6, where games
 * start to feel hard (1.3 put that at 3.7 and looked flat until the end):
 * 2 to 3 is a ~0.09 step of the ramp, 3 to 4 a ~0.24 one and 4 to 5 a ~0.64 one.
 */
export const STEEPNESS = 1.0;
/**
 * Light games sit near the floor of a steep ramp, so what is drawn is lifted
 * by this share of the chart's height (the baseline to the top): dots stay
 * clear of the axis and each other. Applied to every height, so the drawing
 * stays strictly rising; the sentence uses the true ramp, not the lift.
 */
export const VISUAL_LIFT = 0.05;
/** Own games drawn as dots on the ramp. */
export const MAX_DOTS = 5;

/** Where a weight sits across the chart, 0 (weight 1) to 1 (weight 5). */
export function weightToFraction(weight: number): number {
  if (!Number.isFinite(weight)) return 0;
  const f = (weight - WEIGHT_MIN) / (WEIGHT_MAX - WEIGHT_MIN);
  return Math.min(1, Math.max(0, f));
}

const clampWeight = (w: number) => WEIGHT_MIN + weightToFraction(w) * (WEIGHT_MAX - WEIGHT_MIN);

/** Effort to learn before scaling: 1 at weight 1, growing faster the heavier it gets. */
export function effort(weight: number, k = STEEPNESS): number {
  return Math.exp(k * (clampWeight(weight) - WEIGHT_MIN));
}

/** The ramp's height at a weight, 0 at weight 1 and 1 at weight 5. */
export function rampHeight(weight: number, k = STEEPNESS): number {
  return (effort(weight, k) - 1) / (effort(WEIGHT_MAX, k) - 1);
}

/** A ramp height as drawn: lifted off the floor by VISUAL_LIFT, still 0–1 and strictly rising. */
export const drawnHeight = (h: number) => VISUAL_LIFT + (1 - VISUAL_LIFT) * h;

export type Band = { label: ComplexityLabel; short: string; words: string; from: number; to: number };

const BAND_TEXT: Record<ComplexityLabel, { short: string; words: string }> = {
  Light: { short: 'Light', words: 'quick teach' },
  'Medium Light': { short: 'Med L', words: 'a short teach' },
  Medium: { short: 'Medium', words: 'one rules read' },
  'Medium Heavy': { short: 'Med H', words: 'a long teach' },
  Heavy: { short: 'Heavy', words: 'an evening to learn' },
};

/**
 * Axis bands under the ramp: the same five labels and cutoffs as the Roll
 * complexity chips (COMPLEXITY_CUTOFFS), so the chart and Roll always agree.
 * `short` fits the narrow middle bands on the axis. Words are guesses.
 */
export const BANDS: readonly Band[] = COMPLEXITY_CUTOFFS.map((c, i) => ({
  label: c.label,
  ...BAND_TEXT[c.label],
  from: c.from,
  to: COMPLEXITY_CUTOFFS[i + 1]?.from ?? WEIGHT_MAX,
}));

/** The band a weight is in; a boundary weight goes to the heavier band. */
export function bandFor(weight: number): Band {
  return BANDS.find((b) => weight < b.to) ?? BANDS[BANDS.length - 1];
}

export type ShelfGame = {
  id: string;
  name: string;
  weight: number;
  /** The player's own complexity for it (game preferences), not BGG's. */
  userRated: boolean;
};

/**
 * The player's own base games with a weight: their manual complexity when
 * they set one, else BGG's. Expansions, friends' games and games nobody has
 * rated (weight 0) are left out.
 */
export function shelfGames(games: GameEntry[], prefs: Record<string, GamePref | undefined> = {}): ShelfGame[] {
  const out: ShelfGame[] = [];
  for (const g of games) {
    if (!g || g.isExpansion || g.source === 'friend') continue;
    const manual = prefs[g.bggId]?.manualWeight;
    const userRated = manual != null && manual > 0;
    const weight = userRated ? (manual as number) : g.averageWeight;
    if (!(weight > 0)) continue;
    out.push({ id: g.bggId, name: g.title, weight, userRated });
  }
  return out;
}

type RankOf = (id: string) => number | undefined;

const byRank = (rankOf: RankOf) => (a: ShelfGame, b: ShelfGame) =>
  (rankOf(a.id) ?? Infinity) - (rankOf(b.id) ?? Infinity) || a.name.localeCompare(b.name);

/**
 * Up to MAX_DOTS shelf games to draw, best BGG rank first; never the game
 * itself. With `spacing`, a game whose dot would sit within `minGap` points
 * (centre to centre) of this game's marker or of a dot already picked is
 * skipped, and the next best-ranked game is tried instead, so no two dots
 * crowd each other on the curve.
 */
export function pickDots(
  shelf: ShelfGame[],
  currentId: string,
  rankOf: RankOf,
  limit = MAX_DOTS,
  spacing?: { box: RampBox; gameWeight: number; minGap: number }
): ShelfGame[] {
  const ranked = shelf.filter((g) => g.id !== currentId).sort(byRank(rankOf));
  if (!spacing || spacing.box.width - 2 * spacing.box.pad <= 0) return ranked.slice(0, limit);
  const { box, gameWeight, minGap } = spacing;
  const at = (w: number) => [rampX(w, box), rampY(w, box)] as const;
  const taken = [at(gameWeight)];
  const out: ShelfGame[] = [];
  for (const g of ranked) {
    if (out.length >= limit) break;
    const [x, y] = at(g.weight);
    if (taken.some(([tx, ty]) => Math.hypot(x - tx, y - ty) < minGap)) continue;
    taken.push([x, y]);
    out.push(g);
  }
  return out;
}

/**
 * Step sizes, as a share of the whole ramp's climb. With k = 1.0 the ramp
 * climbs 0.09 from weight 2 to 3, 0.24 from 3 to 4 and 0.64 from 4 to 5;
 * Catan 2.3 to Terraforming Mars 3.2 is 0.10, Terraforming Mars to
 * Gloomhaven 3.9 is 0.17.
 * - under SAME_STEP (0.01, about 0.2 of weight among light games): "about the same";
 * - under BIG_STEP (0.12): "a small step"; at or over it, "a big step";
 * - the heavier game is "a much bigger climb" when its climb is at least
 *   MUCH_BIGGER (1.6) times the step up from the lighter one, and, for it to
 *   count even when small, at least MUCH_MIN (0.05) of the ramp.
 * Guesses, tuned to k = 1.0.
 */
export const SAME_STEP = 0.01;
export const BIG_STEP = 0.12;
export const MUCH_BIGGER = 1.6;
export const MUCH_MIN = 0.05;

export type Neighbours = {
  lighter: ShelfGame | null;
  heavier: ShelfGame | null;
  /** Other shelf games (best rank first) as close in weight as "about the same"; they join the first two in the sentence. */
  alsoSame?: ShelfGame[];
};

/**
 * The closest game on the shelf at or below this weight, and the closest
 * above it, from the whole shelf (not just the dots). Ties go to the better
 * BGG rank. Up to two more games within "about the same" are listed too.
 */
export function neighbours(weight: number, shelf: ShelfGame[], currentId: string, rankOf: RankOf = () => undefined): Neighbours {
  const others = shelf.filter((g) => g.id !== currentId);
  const pick = (list: ShelfGame[], closer: (a: ShelfGame, b: ShelfGame) => number) => [...list].sort((a, b) => closer(a, b) || byRank(rankOf)(a, b))[0] ?? null;
  const lighter = pick(others.filter((g) => g.weight <= weight), (a, b) => b.weight - a.weight);
  const heavier = pick(others.filter((g) => g.weight > weight), (a, b) => a.weight - b.weight);
  const alsoSame = others
    .filter((g) => g !== lighter && g !== heavier && Math.abs(climb(weight, g.weight)) < SAME_STEP)
    .sort(byRank(rankOf))
    .slice(0, 2);
  return alsoSame.length ? { lighter, heavier, alsoSame } : { lighter, heavier };
}

/** A piece of the sentence; game names are strong. */
export type Part = { text: string; strong?: boolean };

/** How far up the ramp it is from one weight to another (0–1 of the whole climb). */
export const climb = (from: number, to: number) => rampHeight(to) - rampHeight(from);

type StepSize = 'same' | 'small' | 'big';
const size = (d: number): StepSize => (d < SAME_STEP ? 'same' : d < BIG_STEP ? 'small' : 'big');

/** "A", "A and B", "A, B and C" as sentence parts, names strong. */
export function joinNames(names: string[]): Part[] {
  const parts: Part[] = [];
  names.forEach((n, i) => {
    if (i > 0) parts.push({ text: i === names.length - 1 ? ' and ' : ', ' });
    parts.push({ text: n, strong: true });
  });
  return parts;
}

/**
 * One sentence comparing this game with its neighbours on the shelf.
 * "A small step up from Catan. Terraforming Mars is a much bigger climb."
 * Steps are measured up the ramp, so the same gap in weight is a bigger
 * climb among heavy games; the heavier game's climb is compared with the
 * step up from the lighter one (the effort ratio). Games that are about the
 * same are said together: "About as hard to learn as Catan and Pandemic."
 * Heaviest or lightest on the shelf is said; with nothing on the shelf, the
 * band is described.
 */
export function comparisonSentence(weight: number, nb: Neighbours): Part[] {
  const { lighter, heavier } = nb;
  if (!lighter && !heavier) {
    const band = bandFor(weight);
    return [{ text: `${band.label}: ${band.words}.` }];
  }
  const down = lighter ? climb(lighter.weight, weight) : 0;
  const up = heavier ? climb(weight, heavier.weight) : 0;
  const lighterSame = !!lighter && size(down) === 'same';
  const heavierSame = !!heavier && size(up) === 'same';
  const same = [...(lighterSame ? [lighter!] : []), ...(heavierSame ? [heavier!] : []), ...(nb.alsoSame ?? [])];
  const AS_HARD = 'About as hard to learn as ';

  // Everything close is said once, as one claim.
  if (same.length && (!lighter || lighterSame) && (!heavier || heavierSame)) {
    const parts = [{ text: AS_HARD }, ...joinNames(same.map((g) => g.name))];
    if (same.length === 1 && !lighter) parts.push({ text: ', the lightest game on your shelf' });
    if (same.length === 1 && !heavier) parts.push({ text: ', the heaviest game on your shelf' });
    parts.push({ text: '.' });
    return parts;
  }

  const parts: Part[] = [];
  if (lighterSame) {
    parts.push({ text: AS_HARD }, ...joinNames([lighter!, ...(nb.alsoSame ?? [])].map((g) => g.name)), { text: '.' });
  } else if (lighter) {
    parts.push({ text: size(down) === 'small' ? 'A small step up from ' : 'A big step up from ' }, { text: lighter.name, strong: true });
    if (heavierSame) {
      parts.push({ text: ', and about as hard to learn as ' }, ...joinNames([heavier!, ...(nb.alsoSame ?? [])].map((g) => g.name)), { text: '.' });
      return parts;
    }
    parts.push({ text: '.' });
  } else {
    parts.push({ text: 'Lighter than anything on your shelf.' });
  }
  parts.push({ text: ' ' });
  if (heavier) {
    const s = size(up);
    const much = !!lighter && up >= MUCH_BIGGER * down && (s === 'big' || up >= MUCH_MIN);
    const tail =
      s === 'small' && !much
        ? ' is a small step further.'
        : !lighter
          ? ' is a big climb up.'
          : much
            ? ' is a much bigger climb.'
            : size(down) === 'big'
              ? ' is another big climb.'
              : ' is a bigger climb.';
    parts.push({ text: heavier.name, strong: true }, { text: tail });
  } else {
    parts.push({ text: 'Nothing on your shelf is heavier.' });
  }
  return parts;
}

export const sentenceText = (parts: Part[]) => parts.map((p) => p.text).join('');

/**
 * "Wingspan · 2.45 of 5 · Medium Light", under the sheet's title. With the
 * player's own rating as the weight, pass BGG's too: "... · your rating (BGG 2.45)".
 */
export function sheetSubtitle(name: string, weight: number, bggWeight?: number): string {
  const yours = bggWeight == null ? '' : bggWeight > 0 ? `your rating (BGG ${bggWeight.toFixed(2)})` : 'your rating';
  return [name, `${weight.toFixed(2)} of 5`, complexityLabel(weight), yours].filter(Boolean).join(' · ');
}

/** The chart's summary for screen readers. */
export function chartSummary(name: string, weight: number, dots: ShelfGame[]): string {
  const h = rampHeight(weight);
  const where = h < 0.12 ? 'low on' : h < 0.4 ? 'partway up' : 'high on';
  const band = bandFor(weight);
  const yours = dots.length ? ` Your games: ${dots.map((d) => `${d.name} ${d.weight.toFixed(1)}`).join(', ')}.` : '';
  return `Effort to learn rises steeply with BGG complexity. ${name} sits at ${weight.toFixed(2)}, ${where} the curve: ${band.words}.${yours}`;
}

const GENERIC_TAIL = /\s+(?:the\s+)?(?:(?:miniatures|board|card|dice|strategy|party|word|cooperative|co-op)\s+)*game$/i;
const GENERIC_SUBTITLE =
  /^(?:the\s+)?(?:(?:miniatures|board|card|dice|strategy|party|word|cooperative|co-op|new|revised|deluxe|anniversary|collector'?s|special|legacy)\s+)*(?:game|edition|version|expansion)?$|^(?:\d+(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh)\s+edition$|^(?:season|volume|vol\.?|part|chapter)\s+\w+$|\bedition$/i;

/** "Catan (2015 Edition)" -> "Catan"; "X-Wing Miniatures Game" -> "X-Wing"; "The Foo Board Game" -> "The Foo". */
const clean = (s: string) => {
  let out = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  for (let prev = ''; prev !== out; ) {
    prev = out;
    out = out.replace(GENERIC_TAIL, '').trim() || out;
  }
  return out;
};

const lead = (s: string) => s.split(/\s*(?::|\s[–—-]\s)\s*/)[0].trim();

/**
 * A short label for a chart: the part of the name that tells it apart.
 * "Star Wars: X-Wing Miniatures Game" -> "X-Wing" (the part after the colon
 * is the more specific one), "Pandemic Legacy: Season 1" -> "Pandemic
 * Legacy" (a subtitle that is only an edition or a season is dropped),
 * "Ticket to Ride: Europe" -> "Ticket to Ride" (the prefix is the longer),
 * "Brass: Birmingham" -> "Brass" (a one-word name before the colon is the one
 * people know).
 * When another name in the chart shares the prefix, the part after the colon
 * is used so the labels differ, even when it is only an edition or a season. A leading "The" goes; an ellipsis is the last
 * resort, for what is still longer than max.
 */
export function shortName(name: string, max = 15, others: string[] = []): string {
  const noParens = name.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(.+?)\s*(?::|\s[–—-]\s)\s*(.+)$/.exec(noParens);
  let base: string;
  if (m) {
    const prefix = clean(m[1]);
    const rest = clean(m[2]);
    const restGeneric = !rest || GENERIC_SUBTITLE.test(m[2].trim()) || GENERIC_SUBTITLE.test(rest);
    const shared = others.some((o) => o !== name && lead(o).toLowerCase() === m[1].trim().toLowerCase());
    // Two seasons or editions of one game on the shelf keep their subtitle
    // ("Season 1", "Season 2") so the labels differ (review L17).
    base = restGeneric
      ? shared ? rest || m[2].trim() : prefix
      : shared || (m[2].length > m[1].length && m[1].trim().includes(' ')) ? rest : prefix;
  } else {
    base = clean(noParens);
  }
  base = base.replace(/^the\s+(?=\S)/i, '') || base;
  return base.length > max ? `${base.slice(0, max - 1).trimEnd()}…` : base;
}

/* ---------- drawing geometry ---------- */

export type RampBox = {
  /** Chart width; the ramp runs from pad to width − pad so edge dots aren't cut. */
  width: number;
  pad: number;
  /** y of the ramp's top (weight 5) and of the baseline (weight 1). */
  top: number;
  base: number;
};

export const rampX = (weight: number, box: RampBox) => box.pad + weightToFraction(weight) * (box.width - 2 * box.pad);
export const rampY = (weight: number, box: RampBox) => box.base - drawnHeight(rampHeight(weight)) * (box.base - box.top);

/** Points sampled along the drawn curve; enough that the vector path reads as smooth. */
export const RAMP_SAMPLES = 96;

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/**
 * The ramp as SVG paths in chart coordinates: `line` is the curve from
 * weight 1 to 5, `area` the same curve closed down to the baseline (for the
 * tinted fill). Empty strings while the chart has no width yet.
 */
export function rampPaths(box: RampBox, samples = RAMP_SAMPLES): { line: string; area: string } {
  if (box.width - 2 * box.pad <= 0 || samples < 1) return { line: '', area: '' };
  const pts = Array.from({ length: samples + 1 }, (_, i) => {
    const w = WEIGHT_MIN + (i / samples) * (WEIGHT_MAX - WEIGHT_MIN);
    return `${fmt(rampX(w, box))},${fmt(rampY(w, box))}`;
  });
  const line = `M${pts.join('L')}`;
  const area = `${line}L${fmt(rampX(WEIGHT_MAX, box))},${fmt(box.base)}L${fmt(rampX(WEIGHT_MIN, box))},${fmt(box.base)}Z`;
  return { line, area };
}

/** The ramp's y at an x across the chart, flat beyond its ends. */
function rampYAtX(x: number, box: RampBox): number {
  const span = box.width - 2 * box.pad;
  const f = span > 0 ? Math.min(1, Math.max(0, (x - box.pad) / span)) : 0;
  return rampY(WEIGHT_MIN + f * (WEIGHT_MAX - WEIGHT_MIN), box);
}

export type Rect = { left: number; top: number; width: number; height: number };
export type LabelSide = 'above' | 'aboveHigh' | 'aboveHigher' | 'mast' | 'aboveLeft' | 'right' | 'left' | 'below';
export type LabelRequest = { key: string; weight: number; width: number; height: number; sides?: LabelSide[] };
export type PlacedLabel = Rect & {
  key: string;
  side: LabelSide;
  /** A line from the label down to its point, for labels stacked high above it. */
  leader: Rect | null;
};

/**
 * Dot labels try these in order (the mockup's up, up-left, right, higher
 * up). Light games crowd the flat start of the ramp, so labels can stack up
 * to three rows above their dots.
 */
export const DOT_SIDES: LabelSide[] = ['above', 'aboveLeft', 'right', 'aboveHigh', 'left', 'aboveHigher', 'below'];
/** This game's label sits well above its point, on a line down to it, when there is room. */
export const GAME_SIDES: LabelSide[] = ['mast', 'aboveHigh', 'above', 'aboveLeft', 'left', 'right'];
/** Sides far enough above the point to need a line down to it. */
const LEADER_SIDES: LabelSide[] = ['mast', 'aboveHigh', 'aboveHigher'];
/** Where a leader line stops above its point, clear of the dot. */
const LEADER_STOP = 7;

/**
 * Offsets keep a label clear of its own dot (up to 13 across) with the
 * 3-point gap. Labels centred over their dot slide sideways to stay inside
 * the chart.
 */
function candidate(side: LabelSide, x: number, y: number, w: number, h: number, chartWidth: number): Rect {
  const centred = Math.min(chartWidth - w, Math.max(0, x - w / 2));
  switch (side) {
    case 'above':
      return { left: centred, top: y - h - 10, width: w, height: h };
    case 'aboveHigh':
      return { left: centred, top: y - h - 28, width: w, height: h };
    case 'aboveHigher':
      return { left: centred, top: y - h - 46, width: w, height: h };
    case 'mast':
      return { left: centred, top: y - h - 60, width: w, height: h };
    case 'aboveLeft':
      return { left: x - w - 10, top: y - h - 2, width: w, height: h };
    case 'right':
      return { left: x + 10, top: y + 2, width: w, height: h };
    case 'left':
      return { left: x - w - 10, top: y - h / 2, width: w, height: h };
    case 'below':
      return { left: centred, top: y + 10, width: w, height: h };
  }
}

const overlaps = (a: Rect, b: Rect, gap: number) =>
  a.left < b.left + b.width + gap && b.left < a.left + a.width + gap && a.top < b.top + b.height + gap && b.top < a.top + a.height + gap;

/** True when the ramp line passes through the rect (the ramp only rises, so its ends bound it). */
export function crossesRamp(r: Rect, box: RampBox, tolerance = 1.5): boolean {
  const yLeft = rampYAtX(r.left, box);
  const yRight = rampYAtX(r.left + r.width, box);
  return r.top + tolerance < yLeft && r.top + r.height - tolerance > yRight;
}

/**
 * Places labels next to their points on the ramp, in the order given (first
 * = most important), trying each label's sides in turn. A side is used only
 * if the label stays inside the chart above the baseline, doesn't cross the
 * ramp line, and neither it nor its leader line overlaps a label or line
 * already placed or anything in `blocked` (the dots themselves). A label
 * with no free side is dropped; its dot stays.
 */
export function placeRampLabels(items: LabelRequest[], box: RampBox, blocked: Rect[] = [], gap = 3): PlacedLabel[] {
  if (!(box.width > 0)) return [];
  const placed: PlacedLabel[] = [];
  const lines: Rect[] = [];
  for (const item of items) {
    const x = rampX(item.weight, box);
    const y = rampY(item.weight, box);
    for (const side of item.sides ?? DOT_SIDES) {
      const r = candidate(side, x, y, item.width, item.height, box.width);
      if (r.left < 0 || r.left + r.width > box.width || r.top < 0 || r.top + r.height > box.base) continue;
      if (crossesRamp(r, box)) continue;
      if ([...blocked, ...lines].some((b) => overlaps(r, b, gap)) || placed.some((p) => overlaps(r, p, gap))) continue;
      const bottom = r.top + r.height + 1;
      const leader = LEADER_SIDES.includes(side) ? { left: x - 1, top: bottom, width: 2, height: Math.max(0, y - LEADER_STOP - bottom) } : null;
      if (leader && [...blocked, ...placed].some((b) => overlaps(leader, b, 0))) continue;
      placed.push({ key: item.key, side, ...r, leader });
      if (leader) lines.push(leader);
      break;
    }
  }
  return placed;
}
