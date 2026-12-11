import type { GameEntry } from '@/types/bgg';

/**
 * What this session has rolled: games already shown (no repeats) and games
 * passed on with "Not this one". Session only, never saved; the Roll screen
 * starts a fresh one whenever the pool changes (filters, who's playing, sync).
 */
export type RollSession = { seen: string[]; vetoed: string[] };

export const EMPTY_SESSION: RollSession = { seen: [], vetoed: [] };

export type NextPick = {
  pick: GameEntry | null;
  session: RollSession;
  /** Every game had been shown (or passed on), so the session started over. */
  restarted: boolean;
};

/**
 * Picks the next game: never one shown or vetoed this session. `veto` is the
 * game on screen being passed on ("Not this one"). When nothing is left, the
 * session starts over: games seen come back first, and only when everything
 * was vetoed do vetoed games come back too. A restart never repeats the game
 * just shown, unless it is the only one.
 *
 * With `weight`, the pick among the games left is weighted (the session rules
 * above are unchanged): a game of weight 2 is twice as likely as one of 1.
 */
export function nextPick(
  pool: GameEntry[],
  session: RollSession,
  opts: {
    veto?: string | null;
    current?: string | null;
    random?: () => number;
    /** Roll style weights (services/rollStyle.ts); none means every candidate is equally likely. */
    weight?: (g: GameEntry) => number;
  } = {}
): NextPick {
  const random = opts.random ?? Math.random;
  if (pool.length === 0) return { pick: null, session: EMPTY_SESSION, restarted: false };

  const vetoed = opts.veto && !session.vetoed.includes(opts.veto) ? [...session.vetoed, opts.veto] : session.vetoed;
  const seen = new Set(session.seen);
  const vetoedSet = new Set(vetoed);

  let candidates = pool.filter((g) => !seen.has(g.bggId) && !vetoedSet.has(g.bggId));
  let restarted = false;
  let next: RollSession = { seen: session.seen, vetoed };

  if (candidates.length === 0) {
    restarted = true;
    const last = opts.veto ?? opts.current ?? session.seen[session.seen.length - 1] ?? null;
    candidates = pool.filter((g) => !vetoedSet.has(g.bggId));
    next = { seen: [], vetoed };
    if (candidates.length === 0) {
      candidates = pool;
      next = { seen: [], vetoed: [] };
    }
    if (candidates.length > 1 && last) {
      const notLast = candidates.filter((g) => g.bggId !== last);
      if (notLast.length > 0) candidates = notLast;
    }
  }

  const pick = weightedPick(candidates, random, opts.weight);
  return { pick, session: { ...next, seen: [...next.seen, pick.bggId] }, restarted };
}

/** Smallest weight a game can have, so a roll style never rules a game out. */
const MIN_WEIGHT = 0.01;

/**
 * One of `items`, each as likely as its weight (all equal without `weight`).
 * With equal weights this is exactly the uniform floor(random * n) pick.
 */
export function weightedPick<T>(items: T[], random: () => number, weight?: (t: T) => number): T {
  const r = Math.min(Math.max(random(), 0), 1 - Number.EPSILON);
  if (!weight) return items[Math.min(items.length - 1, Math.floor(r * items.length))];
  const ws = items.map((t) => {
    const w = weight(t);
    return Number.isFinite(w) && w > MIN_WEIGHT ? w : MIN_WEIGHT;
  });
  const total = ws.reduce((a, b) => a + b, 0);
  let target = r * total;
  for (let i = 0; i < items.length; i++) {
    target -= ws[i];
    if (target < 0) return items[i];
  }
  return items[items.length - 1];
}
