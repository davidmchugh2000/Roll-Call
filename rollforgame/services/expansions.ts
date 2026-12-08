/**
 * The expansions of a game, merged from what the app already knows: the
 * user's own and friends' collections, and the expansion links in the BGG
 * details fetched for the game page.
 */
import type { GameEntry } from '@/types/bgg';

export type ExpansionRow = {
  id: string;
  /** Without the base game's "Name: " prefix. */
  name: string;
  /** 0 when unknown. */
  year: number;
  owned: boolean;
  /** A collection entry's thumbnail; '' when the row came from BGG's links only. */
  thumbnail: string;
};

export type ExpansionLink = { id: string; name: string };

/** "Catan: Seafarers" -> "Seafarers" for the base "Catan". Never strips to nothing. */
export function stripBasePrefix(name: string, baseName: string): string {
  const n = name.trim();
  const base = baseName.trim();
  if (!base) return n;
  for (const sep of [': ', ' - ', ' – ']) {
    const prefix = `${base}${sep}`;
    if (n.toLowerCase().startsWith(prefix.toLowerCase()) && n.length > prefix.length) return n.slice(prefix.length).trim();
  }
  return n;
}

/**
 * Merges expansions by id: collection entries (own first, then friends'),
 * then BGG's links. A collection entry wins on name and year; owned rows come
 * first, then alphabetical.
 */
export function mergeExpansions(opts: {
  baseId: string;
  baseName: string;
  /** The user's own collection, manual adds included. */
  ownGames: GameEntry[];
  friendGames: GameEntry[];
  links?: ExpansionLink[];
}): ExpansionRow[] {
  const { baseId, baseName, ownGames, friendGames, links } = opts;
  const byId = new Map<string, ExpansionRow>();
  const fromEntry = (g: GameEntry, owned: boolean) => {
    if (!g.isExpansion || g.parentGameId !== baseId || g.bggId === baseId) return;
    const prev = byId.get(g.bggId);
    byId.set(g.bggId, {
      id: g.bggId,
      name: stripBasePrefix(prev?.name ?? g.title, baseName),
      year: prev?.year || g.yearPublished || 0,
      owned: (prev?.owned ?? false) || owned,
      thumbnail: prev?.thumbnail || g.thumbnail || '',
    });
  };
  ownGames.forEach((g) => fromEntry(g, true));
  friendGames.forEach((g) => fromEntry(g, false));
  for (const l of links ?? []) {
    if (!l || !l.id || l.id === baseId || byId.has(l.id)) continue;
    const name = stripBasePrefix(l.name ?? '', baseName);
    if (!name) continue;
    byId.set(l.id, { id: l.id, name, year: 0, owned: false, thumbnail: '' });
  }
  // An expansion the user owns may be linked from BGG only; mark it owned.
  const ownIds = new Set(ownGames.map((g) => g.bggId));
  return [...byId.values()]
    .map((r) => (ownIds.has(r.id) ? { ...r, owned: true } : r))
    .sort((a, b) => Number(b.owned) - Number(a.owned) || a.name.localeCompare(b.name));
}
