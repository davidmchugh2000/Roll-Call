import AsyncStorage from '@react-native-async-storage/async-storage';
import { readSaved } from './safeStorage';

/** The last searches that led somewhere (a result was opened), newest first. */
export const RECENT_SEARCHES_KEY = '@rfg/recentSearches';
export const MAX_RECENT = 5;

/** Puts a query first, dropping an earlier copy (letter case and spacing ignored); keeps MAX_RECENT. */
export function addRecent(list: string[], query: string, max = MAX_RECENT): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q) return list;
  const key = q.toLowerCase();
  return [q, ...list.filter((x) => x.trim().replace(/\s+/g, ' ').toLowerCase() !== key)].slice(0, max);
}

export async function loadRecentSearches(): Promise<string[]> {
  try {
    const parsed: unknown = (await readSaved(RECENT_SEARCHES_KEY, Array.isArray)) ?? [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export async function saveRecentSearches(list: string[]): Promise<void> {
  try {
    if (list.length) await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list));
    else await AsyncStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Recents are a nicety; a failed save is not worth a message.
  }
}

/**
 * The badge on a search result: "Owned" for a game in your collection, else
 * "Sam has it" / "Sam +2 have it" from friends' collections, else null.
 */
export function ownershipBadge(id: string, ownedIds: ReadonlySet<string>, ownersById: ReadonlyMap<string, string[]>): string | null {
  if (ownedIds.has(id)) return 'Owned';
  const names = ownersById.get(id);
  if (!names?.length) return null;
  return names.length === 1 ? `${names[0]} has it` : `${names[0]} +${names.length - 1} have it`;
}

/** Game id -> friends who have it, in friends-list order, built once per list. */
export function ownersIndex(friends: { username: string; games: { bggId: string }[] }[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const f of friends) {
    for (const id of new Set(f.games.map((g) => g.bggId))) {
      const names = map.get(id);
      if (names) names.push(f.username);
      else map.set(id, [f.username]);
    }
  }
  return map;
}
