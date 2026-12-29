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
