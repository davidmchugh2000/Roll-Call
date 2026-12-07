import { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useFriendsStore } from '@/stores/friendsStore';
import type { GameEntry } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, cardShape, controlShape, primaryButtonShape } from '@/components/Themed';

function thumbUri(url: string): string {
  if (!url) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

export default function FriendsScreen() {
  const theme = useAppTheme();
  const friends = useFriendsStore((s) => s.friends);
  const addFriend = useFriendsStore((s) => s.addFriend);
  const removeFriend = useFriendsStore((s) => s.removeFriend);
  const toggleFriendGame = useFriendsStore((s) => s.toggleFriendGame);
  const setAllFriendGamesEnabled = useFriendsStore((s) => s.setAllFriendGamesEnabled);
  const removeFriendGame = useFriendsStore((s) => s.removeFriendGame);
  const syncFriend = useFriendsStore((s) => s.syncFriend);

  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [expandedFriends, setExpandedFriends] = useState<Set<string>>(new Set());
  const [searchByFriend, setSearchByFriend] = useState<Record<string, string>>({});

  const handleAdd = async () => {
    const username = input.trim();
    if (!username) return;
    setAdding(true);
    try {
      await addFriend(username);
      setInput('');
    } catch {
      Alert.alert('Error', `Could not load collection for "${username}". Check the username and try again.`);
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = (username: string) => {
    Alert.alert(
      'Remove Friend',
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
    <SafeAreaView className="flex-1 bg-background">
      <FlatList
        data={friends}
        keyExtractor={(item) => item.username}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        ListHeaderComponent={
          <View className="pt-6 pb-3">
            <Heading className="text-textPrimary text-2xl mb-1">Friends</Heading>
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
                value={input}
                onChangeText={setInput}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={handleAdd}
                returnKeyType="done"
              />
              <TouchableOpacity
                className="bg-primary px-4 items-center justify-center"
                style={primaryButtonShape(theme)}
                onPress={handleAdd}
                disabled={adding || !input.trim()}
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
          <View className="items-center justify-center px-6 mt-16">
            <Text className="text-textSecondary text-center">
              No friends added yet. Enter a BGG username above to share their collection.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isExpanded = expandedFriends.has(item.username);
          const search = searchByFriend[item.username] ?? '';
          const baseGames = item.games.filter((g) => !g.isExpansion);
          const filtered = baseGames.filter((g) =>
            g.title.toLowerCase().includes(search.toLowerCase())
          );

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
                      : `${baseGames.length} games${item.lastUpdated ? ` · updated ${formatAgo(item.lastUpdated)}` : ''}`}
                  </Text>
                </View>

                {/* Sync */}
                <TouchableOpacity
                  className="mr-3"
                  onPress={() => syncFriend(item.username, true)}
                  disabled={item.fetchStatus === 'loading'}
                >
                  {item.fetchStatus === 'loading' ? (
                    <ActivityIndicator color={theme.colors.primary} size="small" />
                  ) : (
                    <Text className="text-link text-xs font-semibold">Sync</Text>
                  )}
                </TouchableOpacity>

                {/* Remove */}
                <TouchableOpacity onPress={() => handleRemove(item.username)} className="ml-3">
                  <Text className="text-danger text-lg">✕</Text>
                </TouchableOpacity>
              </View>

              {/* View games toggle */}
              {baseGames.length > 0 && (
                <TouchableOpacity
                  onPress={() => toggleExpanded(item.username)}
                  className="flex-row items-center justify-center"
                  style={{ paddingVertical: 12 }}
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
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 6 }}>
                    <ToggleSwitch
                      value={item.games.length > 0 && item.games.every((g) => g.enabled)}
                      onValueChange={() => setAllFriendGamesEnabled(item.username, !item.games.every((g) => g.enabled))}
                    />
                  </View>
                  {baseGames.length > 6 && (
                    <TextInput
                      className="bg-surface text-textPrimary px-4 py-2 mb-2 border-border text-sm"
                      style={controlShape(theme)}
                      placeholder="Search…"
                      placeholderTextColor={theme.colors.textMuted}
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
      'Remove Game',
      `Remove "${game.title}" from ${username}'s games?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: onRemove },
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
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: 56, height: 56 }} resizeMode="cover" />
        ) : (
          <View style={{ width: 56, height: 56, backgroundColor: theme.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 20 }}>🎲</Text>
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
        <ToggleSwitch value={game.enabled} onValueChange={onToggle} />
        <TouchableOpacity onPress={handleRemove} style={{ padding: 6 }}>
          <Text style={{ color: theme.colors.danger, fontSize: 14 }}>✕</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function ToggleSwitch({ value, onValueChange }: { value: boolean; onValueChange: () => void }) {
  const theme = useAppTheme();
  return (
    <TouchableOpacity
      onPress={onValueChange}
      activeOpacity={0.8}
      style={{
        width: 42, height: 24, borderRadius: 12,
        backgroundColor: value ? theme.colors.primary : theme.colors.surfaceAlt,
        justifyContent: 'center',
        paddingHorizontal: 2,
      }}
    >
      <View
        style={{
          width: 20, height: 20, borderRadius: 10,
          backgroundColor: theme.colors.knob,
          alignSelf: value ? 'flex-end' : 'flex-start',
        }}
      />
    </TouchableOpacity>
  );
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". */
function formatAgo(timestamp: number): string {
  const min = Math.floor((Date.now() - timestamp) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return `${Math.floor(min / (24 * 60))} d ago`;
}
