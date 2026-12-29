/**
 * The expansions of a game, merged from what the app already knows: the
 * user's own and friends' collections, and the expansion links in the BGG
 * details fetched for the game page.
 */
import type { GameEntry } from '@/types/bgg';
import { decodeHtml } from './xmlParser';

export type ExpansionRow = {
  id: string;
  /** Without the base game's "Name: " prefix. */
  name: string;
  /** 0 when unknown. */
  year: number;
  owned: boolean;
  /** A collection entry's thumbnail; '' when the row came from BGG's links only. */
  thumbnail: string;
  /** A promo, mini expansion, fan expansion, language pack or accessory: listed last. */
  minor: boolean;
};

export type ExpansionLink = { id: string; name: string };

/**
 * Small add-ons most players skip, told by their BGG name: promos, mini and
 * fan expansions, language and translation kits, and accessories (sleeves,
 * inserts, playmats...). A guess from the name; BGG doesn't mark them.
 */
const MINOR =
  /\bpromo(s|tional)?\b|\bmini[- ]?expansions?\b|\bfan[- ]?(made|expansion|created)\b|\blanguage\b|\btranslation\b|\b(rules|language|translation) (pack|kit|sheet)\b|\b(german|french|spanish|italian|polish|japanese|chinese|korean|russian|portuguese|dutch|czech|hungarian|swedish|finnish|danish|norwegian) (edition|version|rules|cards?|pack|kit)\b|\bupgrade (pack|kit)\b|\bsleeves?\b|\binserts?\b|\borgani[sz]ers?\b|\bplaymats?\b|\bstickers?\b|\bcoins? set\b|\breplacement\b|\berrata\b|\bbonus card\b|\bsingle card\b|\bkickstarter exclusive\b/i;

export function isMinorExpansion(name: string): boolean {
  return MINOR.test(name);
}

/**
 * The list's order: owned first, then the real expansions before the minor
 * ones, each by popularity (BGG rating count, once known), then newest first,
 * then by name.
 */
export function orderExpansions(
  rows: ExpansionRow[],
  info: Record<string, { ratings: number; year: number } | undefined>
): ExpansionRow[] {
  const ratings = (r: ExpansionRow) => info[r.id]?.ratings ?? -1;
  const year = (r: ExpansionRow) => r.year || info[r.id]?.year || 0;
  return [...rows].sort(
    (a, b) =>
      Number(b.owned) - Number(a.owned) ||
      Number(a.minor) - Number(b.minor) ||
      ratings(b) - ratings(a) ||
      year(b) - year(a) ||
      a.name.localeCompare(b.name)
  );
}

/**
 * For each expansion in a collection, the base game in it to list it under.
 * Only one parent is saved per expansion, and it may be a game you don't own,
 * so a base game that lists the expansion counts too; an expansion of an
 * expansion goes under that one's base game. Left out when there is none.
 */
export function ownedBaseIds(games: GameEntry[]): Map<string, string> {
  const byId = new Map(games.map((g) => [g.bggId, g]));
  const listedBy = new Map<string, string>();
  for (const g of games) {
    for (const id of g.expansionIds ?? []) {
      // A base game's list wins over another expansion's.
      const prev = listedBy.get(id);
      if (!prev || (byId.get(prev)!.isExpansion && !g.isExpansion)) listedBy.set(id, g.bggId);
    }
  }
  const out = new Map<string, string>();
  for (const g of games) {
    if (!g.isExpansion) continue;
    const seen = new Set<string>();
    let at: GameEntry | undefined = g;
    while (at?.isExpansion && !seen.has(at.bggId)) {
      seen.add(at.bggId);
      const saved: GameEntry | undefined = at.parentGameId ? byId.get(at.parentGameId) : undefined;
      const listed: GameEntry | undefined = byId.get(listedBy.get(at.bggId) ?? '');
      at = saved && !(saved.isExpansion && listed && !listed.isExpansion) ? saved : listed;
    }
    if (at && !at.isExpansion) out.set(g.bggId, at.bggId);
  }
  return out;
}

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
 * then BGG's links. A collection entry wins on name and year. Owned rows come
 * first, then the rest by orderExpansions with nothing known yet (minor ones
 * last, then by name).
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
      minor: isMinorExpansion(g.title),
    });
  };
  ownGames.forEach((g) => fromEntry(g, true));
  friendGames.forEach((g) => fromEntry(g, false));
  for (const l of links ?? []) {
    if (!l || !l.id || l.id === baseId || byId.has(l.id)) continue;
    // BGG's link names keep entities ("Thunder&#039;s Edge").
    const full = decodeHtml(l.name ?? '');
    const name = stripBasePrefix(full, baseName);
    if (!name) continue;
    byId.set(l.id, { id: l.id, name, year: 0, owned: false, thumbnail: '', minor: isMinorExpansion(full) });
  }
  // An expansion the user owns may be linked from BGG only; mark it owned.
  const ownIds = new Set(ownGames.map((g) => g.bggId));
  return orderExpansions(
    [...byId.values()].map((r) => (ownIds.has(r.id) ? { ...r, owned: true } : r)),
    {}
  );
}
