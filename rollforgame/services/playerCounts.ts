/**
 * The player count card on the game page: one column of vote bars per player
 * count. Yes votes grow up from a baseline (best a darker shade of the theme's
 * primary, recommended a lighter one)
 * and not-recommended votes hang below it, so good and bad split by
 * direction, not just shade.
 *
 * Works from the raw "suggested number of players" poll (collection games,
 * and searched games fetched since catalog details kept it), or, for details
 * cached before that, from the best/recommended lists alone. Counts with
 * under MIN_VOTES votes are left faded, as in playerCountSummary.
 */
import type { PlayerPollEntry } from '@/types/bgg';

/** Fewer votes than this and a count says nothing (playerCountSummary's rule). */
export const MIN_VOTES = 5;
/** Height for yes votes above the line and for no votes below it, in points. */
export const BAR_UP = 36;
export const BAR_DOWN = 26;
/** The shortest a Best or Good segment is drawn, so a small one stays visible next to a big one. */
export const MIN_SEGMENT = 5;
/** Above this many counts the box range is cut short with an "N+" column (party games say 4–99). */
export const MAX_COLUMNS = 10;

/**
 * best: "best" got the most votes. good: best + recommended beat not
 * recommended. no: they didn't (number struck through). thin: under
 * MIN_VOTES votes, or not in the poll at all (faded).
 */
export type CountState = 'best' | 'good' | 'no' | 'thin';

export type CountColumn = {
  label: string;
  state: CountState;
  /** Heights in points: best (solid) and recommended (lighter tint) above the line, red below it. */
  bestUp: number;
  goodUp: number;
  noDown: number;
  /** Raw poll votes (poll mode only; undefined for counts the poll doesn't list). */
  votes?: { best: number; recommended: number; notRecommended: number; total: number };
};

/**
 * poll: bars from vote counts. lists: only best/recommended lists are known
 * (old cached details): best is a full solid bar, good a full outline, the
 * rest faded with no bar. none: no poll (custom games), no columns.
 */
export type PlayerCountMode = 'poll' | 'lists' | 'none';

export type PlayerCountCardModel = {
  mode: PlayerCountMode;
  /** "Players · 1–5", or just "Players" when the box doesn't say. */
  title: string;
  /** e.g. "Best 4, 6 or 8"; '' when nothing is best. */
  bestText: string;
  columns: CountColumn[];
  /** One summary for screen readers, e.g. "2 to 8 players. Best with 4, 6 or 8. Recommended with 4 to 8." */
  accessibilityLabel: string;
};

export type PlayerCountInput = {
  minPlayers: number;
  maxPlayers: number;
  /** Raw poll; when it has a count with enough votes it wins over the lists. */
  poll?: PlayerPollEntry[] | null;
  bestWith?: string[] | null;
  recommendedWith?: string[] | null;
};

/**
 * Runs joined, gaps with "or": ["4","6","8"] -> "4, 6 or 8", ["3","4"] ->
 * "3–4", and BGG's "8+" carries on a run ending at 8: "4–8+" ("8+" alone
 * after a lone 8).
 */
export function formatBestList(counts: string[]): string {
  const labels = [...new Set(counts.map((c) => String(c).trim()).filter(Boolean))].sort((a, b) => sortKey(a) - sortKey(b));
  const runs: { start: string; end: string; endN: number }[] = [];
  for (const label of labels) {
    const m = /^(\d+)(\+)?$/.exec(label);
    const n = m ? Number(m[1]) : NaN;
    const last = runs[runs.length - 1];
    if (m && last && !m[2] && n === last.endN + 1 && !last.end.endsWith('+')) Object.assign(last, { end: label, endN: n });
    else if (m && last && m[2] && n === last.endN && !last.end.endsWith('+')) {
      // "8" then "8+" reads "8+" (8 or more), not "8–8+".
      if (last.start === last.end) last.start = label;
      last.end = label;
    }
    else runs.push({ start: label, end: label, endN: n });
  }
  const parts = runs.map((r) => (r.start === r.end ? r.start : `${r.start}–${r.end}`));
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`;
}

/** Sort key: "8+" goes just after 8. Anything else unknown goes last. */
function sortKey(label: string): number {
  const m = /^(\d+)(\+)?$/.exec(label);
  if (!m) return Number.MAX_SAFE_INTEGER;
  return Number(m[1]) + (m[2] ? 0.5 : 0);
}

const clean = (list: string[] | null | undefined) => (list ?? []).map((c) => String(c).trim()).filter(Boolean);
const votes = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

type Votes = { best: number; recommended: number; notRecommended: number };

/** The state one poll entry gives its count. */
export function countState(v: Votes): CountState {
  const b = votes(v.best);
  const r = votes(v.recommended);
  const x = votes(v.notRecommended);
  if (b + r + x < MIN_VOTES) return 'thin';
  if (b >= r && b >= x) return 'best';
  if (b + r > x) return 'good';
  return 'no';
}

const RANK: Record<CountState, number> = { best: 3, good: 2, no: 1, thin: 0 };

type Draft = { label: string; state: CountState; votes: Votes | null };

/** The box range, ordered; [0, 0] when unknown. */
function boxRange(minPlayers: number, maxPlayers: number): [number, number] {
  let min = Math.max(0, Math.floor(minPlayers || 0));
  let max = Math.max(0, Math.floor(maxPlayers || 0));
  if (min > 0 && max === 0) max = min;
  if (min === 0 && max > 0) min = 1;
  if (min > max) [min, max] = [max, min];
  return [min, max];
}

export function playerCountCard(input: PlayerCountInput): PlayerCountCardModel | null {
  const [min, max] = boxRange(input.minPlayers, input.maxPlayers);
  const poll = new Map<string, Votes>();
  for (const p of Array.isArray(input.poll) ? input.poll : []) {
    const label = String(p?.numPlayers ?? '').trim();
    if (label && !poll.has(label)) poll.set(label, p);
  }
  const listBest = new Set(clean(input.bestWith));
  const listGood = new Set(clean(input.recommendedWith));
  const mode: PlayerCountMode = [...poll.values()].some((v) => countState(v) !== 'thin')
    ? 'poll'
    : listBest.size || listGood.size
      ? 'lists'
      : 'none';

  const draftFor = (label: string): Draft => {
    if (mode === 'poll') {
      const v = poll.get(label);
      return { label, state: v ? countState(v) : 'thin', votes: v ?? null };
    }
    if (mode === 'lists') return { label, state: listBest.has(label) ? 'best' : listGood.has(label) ? 'good' : 'thin', votes: null };
    return { label, state: 'thin', votes: null };
  };
  // Counts the voters know about: the poll's, or the lists'.
  const known: Draft[] =
    mode === 'poll' ? [...poll.keys()].map(draftFor) : mode === 'lists' ? [...new Set([...listBest, ...listGood])].map(draftFor) : [];

  const drafts: Draft[] = [];
  const seen = new Set<string>();
  const add = (d: Draft) => {
    if (seen.has(d.label)) return;
    seen.add(d.label);
    drafts.push(d);
  };

  let cutAt = Infinity;
  if (min > 0) {
    const last = max - min + 1 > MAX_COLUMNS ? min + MAX_COLUMNS - 2 : max;
    for (let n = min; n <= last; n++) add(draftFor(String(n)));
    if (last < max) {
      cutAt = last + 1;
      // One column for the rest of the range, drawn as its most liked count.
      const rest = known
        .filter((d) => sortKey(d.label) >= cutAt)
        .sort((a, b) => RANK[b.state] - RANK[a.state] || total(b.votes) - total(a.votes));
      add({ ...(rest[0] ?? { state: 'thin', votes: null }), label: `${cutAt}+` });
    }
  }
  // Counts outside the box (BGG's "8+", or a box with no range) only when voters like them.
  for (const d of known) {
    if (sortKey(d.label) >= cutAt || (d.state !== 'best' && d.state !== 'good')) continue;
    add(d);
  }
  drafts.sort((a, b) => sortKey(a.label) - sortKey(b.label));
  if (!drafts.length) return null;

  const title = min > 0 ? `Players · ${min === max ? min : `${min}–${max}`}` : 'Players';
  const range = min > 0 ? (min === max ? `${min} ${min === 1 ? 'player' : 'players'}` : `${min} to ${max} players`) : 'Players';
  if (mode === 'none') {
    // No poll: the box range is all there is, said in the title.
    if (min === 0) return null;
    return { mode, title, bestText: '', columns: [], accessibilityLabel: `${range}.` };
  }

  const columns = mode === 'poll' ? pollColumns(drafts) : drafts.map(listColumn);
  const labelsIn = (states: CountState[]) => columns.filter((c) => states.includes(c.state)).map((c) => c.label);
  const best = labelsIn(['best']);
  const liked = labelsIn(['best', 'good']);
  const disliked = labelsIn(['no']);
  const said = (s: string) => s.replace(/–/g, ' to ');
  const accessibilityLabel = [
    `${range}.`,
    best.length ? `Best with ${said(formatBestList(best))}.` : '',
    liked.length ? `Recommended with ${said(formatBestList(liked))}.` : '',
    disliked.length ? `Not recommended with ${said(formatBestList(disliked))}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return { mode, title, bestText: best.length ? `Best ${formatBestList(best)}` : '', columns, accessibilityLabel };
}

const total = (v: Votes | null) => (v ? votes(v.best) + votes(v.recommended) + votes(v.notRecommended) : 0);

/** A visible bar for any vote at all, however small next to the biggest count. */
const height = (n: number, scale: number) => (n > 0 ? Math.max(1, n * scale) : 0);

/**
 * One scale for every bar, up and down, so a vote is the same height
 * anywhere: the biggest yes total fills BAR_UP, unless the biggest no total
 * would overflow BAR_DOWN, then that sets it.
 */
function pollColumns(drafts: Draft[]): CountColumn[] {
  const maxYes = Math.max(0, ...drafts.map((d) => (d.votes ? votes(d.votes.best) + votes(d.votes.recommended) : 0)));
  const maxNo = Math.max(0, ...drafts.map((d) => (d.votes ? votes(d.votes.notRecommended) : 0)));
  const scale = Math.min(maxYes > 0 ? BAR_UP / maxYes : Infinity, maxNo > 0 ? BAR_DOWN / maxNo : Infinity);
  return drafts.map((d) => {
    const raw = d.votes
      ? { best: votes(d.votes.best), recommended: votes(d.votes.recommended), notRecommended: votes(d.votes.notRecommended), total: total(d.votes) }
      : undefined;
    if (!d.votes || !Number.isFinite(scale)) return { label: d.label, state: d.state, bestUp: 0, goodUp: 0, noDown: 0, votes: raw };
    let bestUp = height(votes(d.votes.best), scale);
    let goodUp = height(votes(d.votes.recommended), scale);
    // Both voted: keep each segment at least MIN_SEGMENT tall, taking the
    // room from the other so the column never grows past its true total.
    if (bestUp > 0 && goodUp > 0) {
      const sum = bestUp + goodUp;
      if (sum >= 2 * MIN_SEGMENT) {
        if (goodUp < MIN_SEGMENT) [goodUp, bestUp] = [MIN_SEGMENT, sum - MIN_SEGMENT];
        else if (bestUp < MIN_SEGMENT) [bestUp, goodUp] = [MIN_SEGMENT, sum - MIN_SEGMENT];
      }
    }
    return {
      label: d.label,
      state: d.state,
      bestUp,
      goodUp,
      noDown: height(votes(d.votes.notRecommended), scale),
      votes: raw,
    };
  });
}

/** Whole-number percentages that add up to 100 (largest remainder); zeros when there are no votes. */
export function percentSplit(parts: number[]): number[] {
  const sum = parts.reduce((a, b) => a + b, 0);
  if (sum <= 0) return parts.map(() => 0);
  const exact = parts.map((p) => (p / sum) * 100);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return out;
}

/** The text pieces for a tapped column's detail line. */
export type ColumnDetail = {
  /** "3 players", "1 player", "8+ players". */
  label: string;
  /** "412 votes" / "1 vote"; '' when there is no vote data. */
  votesText: string;
  /** Whole-number percentages (sum 100) in poll mode with votes; null otherwise. */
  percents: { best: number; recommended: number; notRecommended: number } | null;
  /** Fewer than MIN_VOTES votes: too few to judge. */
  few: boolean;
  /** One plain sentence when there are no percentages to show; '' when percents is set. */
  note: string;
  /** Spoken version for screen readers. */
  accessibilityLabel: string;
};

export function columnDetail(col: CountColumn, mode: PlayerCountMode): ColumnDetail {
  const plural = col.label === '1' ? 'player' : 'players';
  const label = `${col.label} ${plural}`;
  if (mode === 'lists') {
    const note =
      col.state === 'best' ? `Best with ${label} (from BGG's summary; no vote counts)`
      : col.state === 'good' ? `Recommended with ${label} (from BGG's summary; no vote counts)`
      : '';
    return { label, votesText: '', percents: null, few: false, note, accessibilityLabel: note ? `${note}.` : label };
  }
  const v = col.votes;
  if (mode !== 'poll' || !v || v.total <= 0) {
    const note = `No votes for ${label}`;
    return { label, votesText: '', percents: null, few: false, note, accessibilityLabel: `${note}.` };
  }
  const [best, recommended, notRecommended] = percentSplit([v.best, v.recommended, v.notRecommended]);
  const votesText = `${v.total.toLocaleString()} ${v.total === 1 ? 'vote' : 'votes'}`;
  const few = v.total < MIN_VOTES;
  return {
    label,
    votesText,
    percents: { best, recommended, notRecommended },
    few,
    note: '',
    accessibilityLabel: `${label}: best ${best} percent, recommended ${recommended} percent, not recommended ${notRecommended} percent, ${votesText}${few ? ', too few to judge' : ''}`,
  };
}

/** Without vote counts: best is a full solid bar, good a full outline, the rest nothing. */
function listColumn(d: Draft): CountColumn {
  return {
    label: d.label,
    state: d.state,
    bestUp: d.state === 'best' ? BAR_UP : 0,
    goodUp: d.state === 'good' ? BAR_UP : 0,
    noDown: 0,
  };
}
