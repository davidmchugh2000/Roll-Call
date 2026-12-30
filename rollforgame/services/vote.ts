import type { GameEntry } from '@/types/bgg';
import { nextPick, type RollSession } from '@/services/rollPick';

/**
 * "Roll 3 and vote" (one phone, pass and play): three different games from
 * the Roll pool, then each player hearts one and/or vetoes one.
 */

export type Shortlist = { games: GameEntry[]; session: RollSession };

/**
 * Up to `count` different games from the pool, drawn with nextPick so the
 * shortlist skips games already shown this roll session (and those passed on
 * with "Not this one"), exactly like the main Roll button. Returns the
 * session with the shortlist marked as seen. The pool here can be a small part
 * of Roll's (only games for this many players), so running out of it starts
 * over for the shortlist only and never forgets what Roll has shown.
 */
export function drawShortlist(
  pool: GameEntry[],
  session: RollSession,
  count = 3,
  random: () => number = Math.random,
  weight?: (g: GameEntry) => number
): Shortlist {
  const want = Math.min(count, new Set(pool.map((g) => g.bggId)).size);
  const games: GameEntry[] = [];
  let s = session;
  // A session restart can hand back a game already on the list; a few extra
  // draws cover that, and the fallback below fills anything still missing.
  for (let tries = 0; games.length < want && tries < want * 4; tries++) {
    const next = nextPick(pool, s, { random, weight });
    s = next.session;
    if (next.pick && !games.some((g) => g.bggId === next.pick!.bggId)) games.push(next.pick);
  }
  for (const g of pool) {
    if (games.length >= want) break;
    if (!games.some((x) => x.bggId === g.bggId)) games.push(g);
  }
  const drawn = games.map((g) => g.bggId).filter((id) => !session.seen.includes(id));
  return { games, session: { ...session, seen: [...session.seen, ...drawn] } };
}

/** One player's turn: at most one heart and at most one veto, never on the same game. */
export type Ballot = { heart: string | null; veto: string | null };

export const EMPTY_BALLOT: Ballot = { heart: null, veto: null };

/** Tapping a heart (or a veto) again clears it; a heart and a veto on the same game cancel the older one. */
export function toggleBallot(ballot: Ballot, kind: 'heart' | 'veto', id: string): Ballot {
  if (kind === 'heart') {
    const heart = ballot.heart === id ? null : id;
    return { heart, veto: ballot.veto === heart ? null : ballot.veto };
  }
  const veto = ballot.veto === id ? null : id;
  return { veto, heart: ballot.heart === veto ? null : ballot.heart };
}

export const ballotReady = (b: Ballot) => b.heart !== null || b.veto !== null;

export type Tally = { id: string; hearts: number; vetoes: number; out: boolean };

export type VoteResult = {
  winner: string | null;
  tally: Tally[];
  /** Ids level with the winner (hearts, then vetoes) when chance decided it; empty otherwise. */
  tiedWith: string[];
  /** Every game was vetoed by everyone, so all came back in. */
  allOut: boolean;
};

/**
 * The winner: most hearts among the games not vetoed by every player. A tie
 * on hearts goes to the game with fewer vetoes; one still tied is drawn at
 * random (tiedWith says which, for a short note). If every game was vetoed
 * by everyone (only possible with a one-game shortlist), all count again.
 */
export function tallyVotes(
  candidates: string[],
  ballots: Ballot[],
  random: () => number = Math.random
): VoteResult {
  const voters = ballots.length;
  const tally: Tally[] = candidates.map((id) => {
    const hearts = ballots.filter((b) => b.heart === id).length;
    const vetoes = ballots.filter((b) => b.veto === id).length;
    return { id, hearts, vetoes, out: voters > 0 && vetoes >= voters };
  });
  if (tally.length === 0) return { winner: null, tally, tiedWith: [], allOut: false };

  let field = tally.filter((t) => !t.out);
  const allOut = field.length === 0;
  if (allOut) field = tally;

  const mostHearts = Math.max(...field.map((t) => t.hearts));
  let top = field.filter((t) => t.hearts === mostHearts);
  const fewestVetoes = Math.min(...top.map((t) => t.vetoes));
  top = top.filter((t) => t.vetoes === fewestVetoes);

  const pick = top[Math.min(top.length - 1, Math.floor(random() * top.length))];
  return {
    winner: pick.id,
    tally,
    tiedWith: top.length > 1 ? top.map((t) => t.id).filter((id) => id !== pick.id) : [],
    allOut,
  };
}

export const MAX_VOTERS = 12;

/** Voters the sheet starts on when the Players filter is on Any. */
export const DEFAULT_VOTERS = 2;

/**
 * The number of voters the sheet opens with: the Players filter when set, else
 * DEFAULT_VOTERS. Friends picked in Who's playing never change it (David).
 */
export function startingVoters(playerCount: number | null): number {
  return Math.max(1, Math.min(MAX_VOTERS, playerCount ?? DEFAULT_VOTERS));
}

/** Names for the turns: "Player 1..N". */
export function voterNames(headcount: number): string[] {
  const n = Math.max(1, Math.min(MAX_VOTERS, Math.round(headcount)));
  return Array.from({ length: n }, (_, i) => `Player ${i + 1}`);
}

/** "Chance broke a tie with Catan." / "...with Catan and Azul." */
export function tieNote(names: string[]): string | null {
  if (names.length === 0) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Tied with ${list}; picked at random.`;
}
