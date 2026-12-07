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
