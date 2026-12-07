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
 */
export function nextPick(
  pool: GameEntry[],
  session: RollSession,
  opts: { veto?: string | null; current?: string | null; random?: () => number } = {}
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

  const pick = candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
  return { pick, session: { ...next, seen: [...next.seen, pick.bggId] }, restarted };
}
