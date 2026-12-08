import type { GameEntry } from '@/types/bgg';

export type CollectionOverlays = {
  enabledStates: Record<string, boolean>;
  blacklistedIds: string[];
  removedIds: string[];
  manualAdds: Record<string, GameEntry>;
};

/**
 * Builds the list shown in the app from the BGG collection plus the user's
 * own changes: hidden (blacklisted or removed) games are dropped, hand-added
 * games are appended, and saved on/off toggles are applied.
 */
export function buildCollection(synced: GameEntry[], o: CollectionOverlays): GameEntry[] {
  const hidden = new Set([...o.blacklistedIds, ...o.removedIds]);
  const seen = new Set<string>();
  const out: GameEntry[] = [];
  const push = (g: GameEntry) => {
    if (hidden.has(g.bggId) || seen.has(g.bggId)) return;
    seen.add(g.bggId);
    out.push({ ...g, enabled: o.enabledStates[g.bggId] ?? g.enabled });
  };
  synced.forEach(push);
  Object.values(o.manualAdds).forEach(push);
  return out;
}

export function enabledStatesOf(games: GameEntry[]): Record<string, boolean> {
  return Object.fromEntries(games.map((g) => [g.bggId, g.enabled]));
}

/**
 * Why a BGG answer looks broken compared with what is saved, or null when it
 * looks fine: an empty base-game list while base games are saved, or an empty
 * expansion list while expansions are saved. Shared with friends' syncs.
 */
export function suspiciousAnswer(saved: GameEntry[], baseCount: number, expansionCount: number): string | null {
  if (baseCount === 0 && saved.some((g) => !g.isExpansion)) {
    return expansionCount === 0 ? 'BGG returned an empty collection.' : 'BGG returned no base games.';
  }
  if (expansionCount === 0 && saved.some((g) => g.isExpansion)) return 'BGG returned no expansions.';
  return null;
}

// Collections (keyed "own:<user>" / "friend:<user>") whose last sync got an
// empty expansion list with a healthy base list, this app run.
const emptyExpansionsOnce = new Set<string>();

/**
 * suspiciousAnswer, plus a way out for someone who really removed all their
 * expansions on BGG: an empty expansion list is refused the first time (a
 * BGG hiccup looks the same), and accepted when the next sync of the same
 * collection, with base games present, gets an empty list again. Two empty
 * answers in a row from the expansions call while the base call works is
 * taken as real. The first refusal says to sync again. Kept in memory only,
 * so a restart starts over (a refusal is the safe side).
 */
export function checkSyncAnswer(
  key: string,
  saved: GameEntry[],
  baseCount: number,
  expansionCount: number
): string | null {
  const why = suspiciousAnswer(saved, baseCount, expansionCount);
  const onlyExpansionsEmpty = why !== null && baseCount > 0 && expansionCount === 0;
  if (!onlyExpansionsEmpty) {
    // A healthy answer, or a broken base list: start counting again.
    if (why === null || baseCount === 0) emptyExpansionsOnce.delete(key);
    return why;
  }
  if (emptyExpansionsOnce.delete(key)) return null; // second empty answer in a row: accept it
  emptyExpansionsOnce.add(key);
  return `${why} If you removed them all on BGG, sync again to confirm.`;
}

/** Tests: forget the empty-expansions answers seen. */
export function resetSyncAnswerChecks() {
  emptyExpansionsOnce.clear();
}
