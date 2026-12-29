import { useEffect, useMemo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { collectionEntryFor, friendsOwning, ownersLine } from '@/services/ownership';
import type { CatalogDetails } from '@/services/catalogDetails';
import { useAppTheme } from '@/theme/useAppTheme';
import { cardShape } from '@/components/Themed';

/** "Also owned by Sam, Alex" under the game's title; nothing when no friend has it. */
export function OwnedByLine({ bggId }: { bggId: string }) {
  const friends = useFriendsStore((s) => s.friends);
  const games = useCollectionStore((s) => s.games);
  const youOwnIt = useMemo(() => games.some((g) => g.bggId === bggId), [games, bggId]);
  const line = useMemo(() => ownersLine(friendsOwning(friends, bggId), youOwnIt), [friends, bggId, youOwnIt]);
  if (!line) return null;
  return <Text className="text-textMuted text-xs mb-4" style={{ marginTop: -8 }}>{line}</Text>;
}

/**
 * "Add to my collection" for a BGG game you don't have (a hand add, kept
 * through syncs like the custom games), or "In collection ✓" when you do.
 */
export function CollectionStatus({
  bggId,
  details,
  name,
  year,
}: {
  bggId: string;
  details: CatalogDetails | null;
  name: string;
  year: number;
}) {
  const theme = useAppTheme();
  const games = useCollectionStore((s) => s.games);
  const blacklisted = useCollectionStore((s) => s.blacklistedIds.includes(bggId));
  const addGame = useCollectionStore((s) => s.addGame);
  const unblacklistGame = useCollectionStore((s) => s.unblacklistGame);
  const friends = useFriendsStore((s) => s.friends);
  const owned = useMemo(() => games.some((g) => g.bggId === bggId), [games, bggId]);
  const added = useCollectionStore((s) => s.manualAdds[bggId]);
  const updateAddedGame = useCollectionStore((s) => s.updateAddedGame);

  // Added before BGG had answered, or by a version that didn't keep the
  // player votes: no sync will fill those in, so do it here.
  useEffect(() => {
    if (!details || added?.source !== 'own') return;
    const missing =
      (!added.playerPollData?.length && !!details.playerPollData?.length) || (!added.maxPlayers && details.maxPlayers > 0);
    if (!missing) return;
    void updateAddedGame(bggId, collectionEntryFor(bggId, { details, name, year }));
  }, [bggId, details, name, year, added, updateAddedGame]);

  if (owned) {
    return (
      <Text className="text-textSecondary text-sm font-semibold mb-3" accessibilityLabel="In your collection">
        In collection ✓
      </Text>
    );
  }

  const add = async () => {
    // A game hidden with "Hide from collection" would be hidden again by every sync.
    if (blacklisted) await unblacklistGame(bggId);
    const friendGame = friends.flatMap((f) => f.games).find((g) => g.bggId === bggId);
    await addGame(collectionEntryFor(bggId, { details, friendGame, name, year }));
  };

  return (
    <View className="mb-5">
      <TouchableOpacity
        onPress={add}
        accessibilityRole="button"
        accessibilityLabel="Add to my collection"
        className="bg-surface border-border px-4 items-center justify-center"
        style={[cardShape(theme), { minHeight: 44 }]}
      >
        <Text className="text-link text-sm font-semibold">Add to my collection</Text>
      </TouchableOpacity>
    </View>
  );
}
