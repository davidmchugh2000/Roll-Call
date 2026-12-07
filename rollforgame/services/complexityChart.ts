/**
 * The Complexity sheet on the game page: BGG's weight curve across the
 * top-ranked games (data/weightCurve.json, built by
 * scripts/build-weight-curve.js), this game marked on it, and a few of the
 * player's own games as labelled dots. Pure functions; the sheet is
 * components/ComplexitySheet.tsx.
 */
import { complexityLabel } from './xmlParser';
import type { GameEntry, GamePref } from '@/types/bgg';

export const WEIGHT_MIN = 1;
export const WEIGHT_MAX = 5;
/** Own games drawn as dots on the curve. */
export const MAX_DOTS = 5;
/** Shelf games named in the sentence under the curve. */
export const MAX_CLOSEST = 2;

export type WeightCurve = {
  v: number;
  source: string;
  /** True while the bins are an estimate rather than BGG data. */
  guess: boolean;
  generatedAt: string;
  games: number;
  min: number;
  max: number;
  bins: number[];
};

export function isWeightCurve(v: unknown): v is WeightCurve {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    Array.isArray(d.bins) &&
    d.bins.length > 0 &&
    d.bins.every((b) => typeof b === 'number' && Number.isFinite(b) && b >= 0) &&
    typeof d.games === 'number'
  );
}

/** Where a weight sits across the chart, 0 (weight 1) to 1 (weight 5). */
export function weightToFraction(weight: number): number {
  if (!Number.isFinite(weight)) return 0;
  const f = (weight - WEIGHT_MIN) / (WEIGHT_MAX - WEIGHT_MIN);
  return Math.min(1, Math.max(0, f));
}

/** The bin a weight falls in; 5.0 goes in the last bin. Same rule as the build script. */
export function binIndex(weight: number, bins: number): number {
  return Math.min(bins - 1, Math.max(0, Math.floor(weightToFraction(weight) * bins)));
}

/** Counts per bin; weight 0 (no votes) is skipped. */
export function binWeights(weights: number[], bins = 40): number[] {
  const counts = new Array<number>(bins).fill(0);
  for (const w of weights) {
    if (!Number.isFinite(w) || w <= 0) continue;
    counts[binIndex(w, bins)]++;
  }
  return counts;
}

/** Bar heights 0-1, tallest bar 1. */
export function barHeights(bins: number[]): number[] {
  const max = Math.max(0, ...bins);
  return bins.map((b) => (max > 0 ? b / max : 0));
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

/** Up to MAX_DOTS shelf games to draw, best BGG rank first; never the game itself. */
export function pickDots(shelf: ShelfGame[], currentId: string, rankOf: RankOf, limit = MAX_DOTS): ShelfGame[] {
  return shelf.filter((g) => g.id !== currentId).sort(byRank(rankOf)).slice(0, limit);
}

export type ShelfComparison = {
  /** Other shelf games this one is heavier / lighter than. */
  heavier: number;
  lighter: number;
  total: number;
  closest: ShelfGame[];
};

export function compareToShelf(weight: number, shelf: ShelfGame[], currentId: string, rankOf: RankOf = () => undefined): ShelfComparison {
  const others = shelf.filter((g) => g.id !== currentId);
  const closest = [...others]
    .sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight) || byRank(rankOf)(a, b))
    .slice(0, MAX_CLOSEST);
  return {
    heavier: others.filter((g) => g.weight < weight).length,
    lighter: others.filter((g) => g.weight > weight).length,
    total: others.length,
    closest,
  };
}

/**
 * "Heavier than 4 of your 10 games. Closest on your shelf: Catan and
 * Pandemic." When the game is on the shelf itself it is compared with the
 * other games. '' with nothing to compare against.
 */
export function shelfSentence(cmp: ShelfComparison, owned: boolean): string {
  const { heavier, lighter, total } = cmp;
  if (total === 0) return '';
  const other = owned ? 'other ' : '';
  const games = `${other}${total === 1 ? 'game' : 'games'}`;
  let first: string;
  if (heavier === total || lighter === total) {
    const word = heavier === total ? 'Heavier' : 'Lighter';
    first = total === 1 ? `${word} than the ${owned ? 'other' : 'one'} game on your shelf.` : `${word} than all ${total} ${games} on your shelf.`;
  } else if (heavier === 0) {
    first = `Not heavier than any of your ${total} ${games}.`;
  } else {
    first = `Heavier than ${heavier} of your ${total} ${games}.`;
  }
  const names = cmp.closest.map((g) => g.name);
  const closest = names.length ? ` Closest on your shelf: ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]}.` : '';
  return first + closest;
}

/** "Complexity · Wingspan · 2.45 of 5 · Medium Light". */
export function sheetTitle(name: string, weight: number): string {
  return ['Complexity', name, `${weight.toFixed(2)} of 5`, complexityLabel(weight)].filter(Boolean).join(' · ');
}

/** The line under the curve, honest about a guessed curve. */
export function curveCaption(curve: Pick<WeightCurve, 'games' | 'guess'>): string {
  if (curve.guess) return 'Curve: an estimated shape for now, not yet measured from BGG.';
  const n = curve.games >= 1000 ? Math.round(curve.games / 500) * 500 : Math.round(curve.games / 10) * 10;
  return `Curve: about ${n.toLocaleString('en-US')} top-ranked BGG games.`;
}

/** Shortens a label for the chart: "Twilight Imperium: Fourth Edition" -> "Twilight Imper…". */
export function shortName(name: string, max = 15): string {
  const base = name.split(/[:(–—]/)[0].trim() || name;
  return base.length > max ? `${base.slice(0, max - 1).trimEnd()}…` : base;
}

export type LabelRequest = { key: string; x: number; lines: string[] };
export type PlacedLabel = { key: string; left: number; width: number };

/**
 * Places dot labels centered under their dots, kept inside the chart, in the
 * order given (first = most important). A label that would overlap one
 * already placed is dropped (its dot stays). Widths are estimated from the
 * character count.
 */
export function placeLabels(items: LabelRequest[], chartWidth: number, opts: { charWidth?: number; gap?: number } = {}): PlacedLabel[] {
  const charWidth = opts.charWidth ?? 6;
  const gap = opts.gap ?? 6;
  if (!(chartWidth > 0)) return [];
  const placed: PlacedLabel[] = [];
  for (const item of items) {
    const width = Math.min(chartWidth, Math.max(...item.lines.map((l) => l.length), 1) * charWidth + 4);
    const left = Math.min(chartWidth - width, Math.max(0, item.x - width / 2));
    const clash = placed.some((p) => left < p.left + p.width + gap && p.left < left + width + gap);
    if (!clash) placed.push({ key: item.key, left, width });
  }
  return placed;
}
