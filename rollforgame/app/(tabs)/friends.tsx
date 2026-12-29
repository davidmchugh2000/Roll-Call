import { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { friendShareMessage } from '@/services/friendLink';
import { shareText } from '@/services/share';
import { SHARE_ICON } from '@/components/ShareGameButton';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { GameEntry } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, cardShape, controlShape, primaryButtonShape, readableColumn } from '@/components/Themed';
import { IconButton } from '@/components/IconButton';
import { EmptyState } from '@/components/EmptyState';
import { Toggle } from '@/components/Toggle';
import { formatAge } from '@/services/deviceCache';
import { ownedBaseIds } from '@/services/expansions';
import { searchGames } from '@/services/search';
import { thumbUri } from '@/services/expansionThumbs';
import { DiceIcon } from '@/components/DiceIcon';

export default function FriendsScreen() {
  const theme = useAppTheme();
  const friends = useFriendsStore((s) => s.friends);
  const addFriend = useFriendsStore((s) => s.addFriend);
  const removeFriend = useFriendsStore((s) => s.removeFriend);
  const toggleFriendGame = useFriendsStore((s) => s.toggleFriendGame);
  const setAllFriendGamesEnabled = useFriendsStore((s) => s.setAllFriendGamesEnabled);
  const removeFriendGame = useFriendsStore((s) => s.removeFriendGame);
  const syncFriend = useFriendsStore((s) => s.syncFriend);
  const syncAllFriends = useFriendsStore((s) => s.syncAllFriends);
  const myUsername = useSettingsStore((s) => s.bggUsername);

  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [expandedFriends, setExpandedFriends] = useState<Set<string>>(new Set());
  const [searchByFriend, setSearchByFriend] = useState<Record<string, string>>({});
  const [pulling, setPulling] = useState(false);

  // Pull to refresh: syncs every friend, one at a time (kind to BGG).
  const handlePull = async () => {
    setPulling(true);
    try {
      await syncAllFriends(true);
    } finally {
      setPulling(false);
    }
  };

  const handleAdd = async () => {
    const username = input.trim();
    if (!username) return;
    setAdding(true);
    try {
      await addFriend(username);
      setInput('');
    } catch {
      Alert.alert("Couldn't add friend", `Couldn't load collection for "${username}". Check the username and try again.`);
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = (username: string) => {
    Alert.alert(
      'Remove friend',
      `Remove ${username}'s collection from Roll For Game?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeFriend(username) },
      ]
    );
  };

  const toggleExpanded = (username: string) => {
    setExpandedFriends((prev) => {
      const next = new Set(prev);
      if (next.has(username)) {
        next.delete(username);
      } else {
        next.add(username);
      }
      return next;
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <FlatList
        data={friends}
        keyExtractor={(item) => item.username}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, ...readableColumn }}
        refreshControl={
          friends.length > 0 ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={handlePull}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
              progressBackgroundColor={theme.colors.surface}
              accessibilityLabel="Pull to sync all friends"
            />
          ) : undefined
        }
        ListHeaderComponent={
          <View className="pt-6 pb-3">
            <View className="flex-row items-center justify-between mb-1">
              <Heading className="text-textPrimary text-2xl">Friends</Heading>
              {myUsername ? (
                <IconButton
                  accessibilityLabel="Share my username"
                  accessibilityHint="Sends a link that adds you as a friend in Roll For Game"
                  onPress={() => shareText(friendShareMessage(myUsername))}
                  size={28}
                >
                  <Ionicons name={SHARE_ICON} size={20} color={theme.colors.link} />
                </IconButton>
              ) : null}
            </View>
            <Text className="text-textMuted text-xs mb-4">
              Add a friend's BGG username to include their collection in your rolls.
            </Text>

            {/* Add friend input */}
            <View className="flex-row mb-6" style={{ gap: 8 }}>
              <TextInput
                className="flex-1 bg-surface text-textPrimary px-4 py-3 border-border"
                style={controlShape(theme)}
                placeholder="BGG username…"
                placeholderTextColor={theme.colors.textMuted}
                accessibilityLabel="Friend's BGG username"
                value={input}
                onChangeText={setInput}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={handleAdd}
                returnKeyType="done"
              />
              <TouchableOpacity
                className="bg-primary px-4 items-center justify-center"
                onPress={handleAdd}
                disabled={adding || !input.trim()}
                accessibilityRole="button"
                accessibilityLabel={adding ? 'Adding friend' : 'Add friend'}
                accessibilityState={{ disabled: adding || !input.trim(), busy: adding }}
                style={[primaryButtonShape(theme), { minHeight: 44 }]}
              >
                {adding ? (
                  <ActivityIndicator color={theme.colors.onPrimary} size="small" />
                ) : (
                  <Text className="text-onPrimary font-semibold">Add</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="people-outline"
            message="No friends yet. Add a BGG username above to roll from their games too."
            style={{ marginTop: 16 }}
          />
        }
        renderItem={({ item }) => {
          const isExpanded = expandedFriends.has(item.username);
          const search = searchByFriend[item.username] ?? '';
          const baseGames = item.games.filter((g) => !g.isExpansion);
          const filtered = searchGames(baseGames, search);
          // With a search, the all on/off toggle acts on the games shown and
          // their expansions, like Collection's "Enable N shown" (review L23).
          const searching = search.trim().length > 0;
          const shownIds = new Set(filtered.map((g) => g.bggId));
          const baseIds = searching ? ownedBaseIds(item.games) : null;
          const toggleGames = baseIds
            ? item.games.filter((g) => shownIds.has(g.bggId) || shownIds.has(baseIds.get(g.bggId) ?? ''))
            : item.games;
          const toggleAllOn = toggleGames.length > 0 && toggleGames.every((g) => g.enabled);

          return (
            <View className="mb-3">
              {/* Friend row */}
              <View className="bg-surface px-4 py-3 border-border flex-row items-center" style={cardShape(theme)}>
                <View className="flex-1">
                  <Text className="text-textPrimary font-semibold">{item.username}</Text>
                  <Text className="text-textMuted text-xs mt-0.5">
                    {item.fetchStatus === 'loading'
                      ? 'Loading…'
                      : item.fetchStatus === 'error'
                      ? 'Error loading collection'
                      : item.notSaved
                      ? `${baseGames.length} games · too many to keep offline`
                      : `${baseGames.length} games${item.lastUpdated ? ` · updated ${formatAge(item.lastUpdated)}` : ''}`}
                  </Text>
                </View>

                {/* Sync */}
                <TouchableOpacity
                  className="mr-3"
                  onPress={() => syncFriend(item.username, true)}
                  disabled={item.fetchStatus === 'loading'}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={item.fetchStatus === 'loading' ? `Syncing ${item.username}` : `Sync ${item.username}`}
                  accessibilityState={{ disabled: item.fetchStatus === 'loading', busy: item.fetchStatus === 'loading' }}
                >
                  {item.fetchStatus === 'loading' ? (
                    <ActivityIndicator color={theme.colors.primary} size="small" />
                  ) : (
                    <Text className="text-link text-xs font-semibold">Sync</Text>
                  )}
                </TouchableOpacity>

                {/* Remove */}
                <IconButton
                  accessibilityLabel={`Remove ${item.username}`}
                  onPress={() => handleRemove(item.username)}
                  size={28}
                  style={{ marginLeft: 12 }}
                >
                  <Text className="text-danger text-lg">✕</Text>
                </IconButton>
              </View>

              {/* View games toggle */}
              {baseGames.length > 0 && (
                <TouchableOpacity
                  onPress={() => toggleExpanded(item.username)}
                  className="flex-row items-center justify-center"
                  style={{ paddingVertical: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel={isExpanded ? `Hide ${item.username}'s games` : `View ${baseGames.length} of ${item.username}'s games`}
                  accessibilityState={{ expanded: isExpanded }}
                >
                  <Text className="text-link text-xs font-semibold mr-1">
                    {isExpanded ? 'Hide games' : `View ${baseGames.length} games`}
                  </Text>
                  <Text className="text-link text-xs">{isExpanded ? '▲' : '▼'}</Text>
                </TouchableOpacity>
              )}

              {/* Expanded game list */}
              {isExpanded && (
                <View className="mt-1">
                  <View className="flex-row items-center justify-between" style={{ marginBottom: 6 }}>
                    <Text className="text-textSecondary text-sm">{searching ? `Enable ${filtered.length} shown` : 'Enable all'}</Text>
                    <Toggle
                      accessibilityLabel={
                        searching
                          ? `Include ${filtered.length} shown of ${item.username}'s games`
                          : `Include all of ${item.username}'s games`
                      }
                      value={toggleAllOn}
                      onValueChange={() =>
                        searching
                          ? setAllFriendGamesEnabled(item.username, !toggleAllOn, toggleGames.map((g) => g.bggId))
                          : setAllFriendGamesEnabled(item.username, !toggleAllOn)
                      }
                    />
                  </View>
                  {baseGames.length > 6 && (
                    <TextInput
                      className="bg-surface text-textPrimary px-4 py-2 mb-2 border-border text-sm"
                      style={controlShape(theme)}
                      placeholder="Search…"
                      placeholderTextColor={theme.colors.textMuted}
                      accessibilityLabel={`Search ${item.username}'s games`}
                      value={search}
                      onChangeText={(v) =>
                        setSearchByFriend((prev) => ({ ...prev, [item.username]: v }))
                      }
                    />
                  )}
                  {filtered.map((game) => (
                    <FriendGameRow
                      key={game.bggId}
                      game={game}
                      username={item.username}
                      onToggle={() => toggleFriendGame(item.username, game.bggId)}
                      onRemove={() => removeFriendGame(item.username, game.bggId)}
                    />
                  ))}
                  {filtered.length === 0 && (
                    <Text className="text-textMuted text-xs text-center py-3">No games found.</Text>
                  )}
                </View>
              )}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

function FriendGameRow({ game, username, onToggle, onRemove }: { game: GameEntry; username: string; onToggle: () => void; onRemove: () => void }) {
  const theme = useAppTheme();
  const uri = thumbUri(game.thumbnail);
  const router = useRouter();

  const handleRemove = () => {
    Alert.alert(
      'Hide game',
      `Hide "${game.title}" from ${username}'s games? You can bring it back in Settings.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Hide', onPress: onRemove },
      ]
    );
  };

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: theme.colors.surface,
        ...controlShape(theme),
        marginBottom: 4,
        borderColor: theme.colors.border,
        overflow: 'hidden',
        opacity: game.enabled ? 1 : 0.45,
      }}
    >
      <TouchableOpacity
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
        activeOpacity={0.7}
        onPress={() => router.push(`/game/${game.bggId}`)}
        accessibilityRole="button"
        accessibilityHint="Opens the game page"
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: 56, height: 56 }} resizeMode="cover" />
        ) : (
          <View style={{ width: 56, height: 56, backgroundColor: theme.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <DiceIcon size={24} color={theme.colors.textMuted} />
          </View>
        )}
        <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Text className="text-textPrimary font-semibold text-sm" numberOfLines={1}>
            {game.title}
          </Text>
          <Text className="text-textMuted text-xs" style={{ marginTop: 2 }}>
            {game.averageWeight > 0 ? `${game.complexityLabel} · ` : ''}{game.minPlayers === game.maxPlayers ? `${game.minPlayers} ${game.minPlayers === 1 ? 'player' : 'players'}` : `${game.minPlayers}–${game.maxPlayers} players`}
          </Text>
        </View>
      </TouchableOpacity>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 10, gap: 10 }}>
        <Toggle accessibilityLabel={`Include ${game.title} in rolls`} value={game.enabled} onValueChange={onToggle} />
        <IconButton accessibilityLabel={`Hide ${game.title}`} onPress={handleRemove} size={28}>
          <Text style={{ color: theme.colors.danger, fontSize: 14 }}>✕</Text>
        </IconButton>
      </View>
    </View>
  );
}
