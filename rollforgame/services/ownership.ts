import type { GameEntry } from '@/types/bgg';
import type { CatalogDetails } from '@/services/catalogDetails';
import { complexityLabel } from '@/services/xmlParser';

type FriendLike = { username: string; games: GameEntry[] };

/** Friends whose saved collections include the game, in friends-list order. */
export function friendsOwning(friends: FriendLike[], bggId: string): string[] {
  return friends.filter((f) => f.games.some((g) => g.bggId === bggId)).map((f) => f.username);
}

/**
 * One quiet line: "Also owned by Sam, Alex" when you own it too, "Owned by
 * Sam" when you don't, null when no friend has it. Past three names the rest
 * are counted ("Sam, Alex, Priya and 2 more").
 */
export function ownersLine(names: string[], youOwnIt: boolean): string | null {
  if (names.length === 0) return null;
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return `${youOwnIt ? 'Also owned by' : 'Owned by'} ${shown}`;
}

/**
 * The entry saved when a game is added from its page. A friend's copy is
 * the best source (it has BGG's player poll), without their rating; otherwise BGG's details;
 * otherwise just the name, which the game page fills in once BGG answers.
 */
export function collectionEntryFor(
  bggId: string,
  sources: { details?: CatalogDetails | null; friendGame?: GameEntry; name?: string; year?: number }
): GameEntry {
  const { details, friendGame } = sources;
  if (friendGame) {
    const { friendUsername: _name, userRating: _theirs, ...rest } = friendGame;
    return { ...rest, bggId, source: 'own', enabled: true };
  }
  const weight = details?.weight ?? 0;
  return {
    bggId,
    title: details?.name || sources.name || `Game ${bggId}`,
    thumbnail: details?.thumbnail ?? '',
    image: details?.image ?? '',
    minPlayers: details?.minPlayers ?? 0,
    maxPlayers: details?.maxPlayers ?? 0,
    minPlaytime: details?.minPlaytime ?? 0,
    maxPlaytime: details?.maxPlaytime ?? 0,
    averageWeight: weight,
    complexityLabel: complexityLabel(weight),
    playerPollData: details?.playerPollData ?? [],
    yearPublished: details?.year || sources.year || 0,
    description: details?.description ?? '',
    isExpansion: details?.isExpansion ?? false,
    parentGameId: details?.baseGame?.id,
    parentGameTitle: details?.baseGame?.name,
    expansionIds: [],
    mechanisms: details?.allMechanics ?? details?.mechanics ?? [],
    enabled: true,
    source: 'own',
  };
}
