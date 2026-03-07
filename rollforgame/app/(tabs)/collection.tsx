import { useState, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Switch,
  TextInput,
  Alert,
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { searchGames, fetchThingDetails, mergeCollectionWithDetails } from '@/services/bggApi';
import type { GameEntry, GamePref } from '@/types/bgg';

const COMPLEXITY_ORDER = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

type SortKey = 'name' | 'complexity' | 'players' | 'time';

function thumbUri(url: string): string {
  if (!url) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

function formatPlayers(min: number, max: number): string {
  const n = min === max ? min : null;
  if (n !== null) return `${n} ${n === 1 ? 'player' : 'players'}`;
  return `${min}–${max} players`;
}

export default function CollectionScreen() {
  const router = useRouter();
  const bggUsername = useSettingsStore((s) => s.bggUsername);
  const games = useCollectionStore((s) => s.games);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const toggleGame = useCollectionStore((s) => s.toggleGame);
  const addGame = useCollectionStore((s) => s.addGame);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);

  const [search, setSearch] = useState('');
  const [showExpansions, setShowExpansions] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [showAddModal, setShowAddModal] = useState(false);

  const grouped = useMemo(() => {
    const filtered = games.filter((g) => {
      const matchesSearch = g.title.toLowerCase().includes(search.toLowerCase());
      const matchesType = showExpansions ? true : !g.isExpansion;
      return matchesSearch && matchesType;
    });

    const baseGames = filtered.filter((g) => !g.isExpansion);
    const expansionMap = new Map<string, GameEntry[]>();

    games
      .filter((g) => g.isExpansion && g.parentGameId)
      .forEach((exp) => {
        const pid = exp.parentGameId!;
        if (!expansionMap.has(pid)) expansionMap.set(pid, []);
        expansionMap.get(pid)!.push(exp);
      });

    const sorted = [...baseGames].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.title.localeCompare(b.title);
        case 'complexity':
          return (
            COMPLEXITY_ORDER.indexOf(a.complexityLabel) -
            COMPLEXITY_ORDER.indexOf(b.complexityLabel)
          );
        case 'players':
          return b.maxPlayers - a.maxPlayers;
        case 'time':
          return (a.maxPlaytime || 999) - (b.maxPlaytime || 999);
        default:
          return 0;
      }
    });

    return sorted.map((base) => ({
      base,
      expansions: expansionMap.get(base.bggId) ?? [],
    }));
  }, [games, search, showExpansions, sortKey]);

  const handleRefresh = () => {
    if (bggUsername) syncCollection(bggUsername, true);
  };

  const ownedCount = games.filter((g) => !g.isExpansion).length;
  const enabledCount = games.filter((g) => !g.isExpansion && g.enabled).length;

  return (
    <SafeAreaView className="flex-1 bg-background">
      {/* Header */}
      <View className="px-4 pt-6 pb-3">
        <View className="flex-row items-center justify-between mb-1">
          <Text className="text-textPrimary text-2xl font-bold">Collection</Text>
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <TouchableOpacity
              onPress={() => setShowAddModal(true)}
              className="bg-primary rounded-full items-center justify-center"
              style={{ width: 28, height: 28 }}
            >
              <Text className="text-black font-bold text-lg leading-none">+</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleRefresh} disabled={fetchStatus === 'loading'}>
              {fetchStatus === 'loading' ? (
                <ActivityIndicator color="#06B6D4" size="small" />
              ) : (
                <Text className="text-primary text-sm font-semibold">Refresh</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
        <Text className="text-textMuted text-xs mb-4">
          {enabledCount} of {ownedCount} games active · Tap a game to manage it
        </Text>

        {/* Search bar */}
        <TextInput
          className="bg-surface text-textPrimary rounded-xl px-4 py-3 mb-3 border border-border"
          placeholder="Search games…"
          placeholderTextColor="#737373"
          value={search}
          onChangeText={setSearch}
        />

        {/* Sort buttons */}
        <View className="flex-row mb-3" style={{ gap: 6 }}>
          {(['name', 'complexity', 'players', 'time'] as SortKey[]).map((key) => (
            <TouchableOpacity
              key={key}
              onPress={() => setSortKey(key)}
              className={`px-3 py-1 rounded-full border ${
                sortKey === key ? 'bg-primary border-primary' : 'bg-background border-border'
              }`}
            >
              <Text
                className={`text-xs font-semibold ${
                  sortKey === key ? 'text-black' : 'text-textSecondary'
                }`}
              >
                {key === 'name' ? 'A–Z' : key === 'complexity' ? 'Weight' : key === 'players' ? 'Players' : 'Time'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Expansions toggle */}
        <View className="flex-row items-center justify-between">
          <Text className="text-textSecondary text-sm">Show expansions</Text>
          <Switch
            value={showExpansions}
            onValueChange={setShowExpansions}
            trackColor={{ false: '#262626', true: '#06B6D4' }}
            thumbColor="#fff"
          />
        </View>
      </View>

      {/* Empty state */}
      {grouped.length === 0 && fetchStatus !== 'loading' && (
        <View className="flex-1 items-center justify-center px-6">
          <Text className="text-textSecondary text-center">
            {bggUsername
              ? 'No games found. Try refreshing or adjusting your search.'
              : 'Set your BGG username in Settings to load your collection.'}
          </Text>
        </View>
      )}

      {/* Game list */}
      <FlatList
        data={grouped}
        keyExtractor={(item) => item.base.bggId}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        renderItem={({ item }) => (
          <GameGroup
            base={item.base}
            expansions={item.expansions}
            onToggle={toggleGame}
            onPress={(id) => router.push(`/game/${id}`)}
            getGamePref={(id) => gamePrefs[id]}
          />
        )}
      />

      {/* Add Game Modal */}
      <AddGameModal
        visible={showAddModal}
        onClose={() => setShowAddModal(false)}
        onAdd={(game) => {
          addGame(game);
          setShowAddModal(false);
        }}
        existingIds={new Set(games.map((g) => g.bggId))}
      />
    </SafeAreaView>
  );
}

function AddGameModal({
  visible,
  onClose,
  onAdd,
  existingIds,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (game: GameEntry) => void;
  existingIds: Set<string>;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ id: string; name: string; year: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const handleSearch = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await searchGames(query.trim());
      setResults(res);
    } catch {
      Alert.alert('Search failed', 'Could not search BGG. Please try again.');
    } finally {
      setSearching(false);
    }
  };

  const handleAdd = async (id: string, name: string) => {
    setAdding(id);
    try {
      const details = await fetchThingDetails([id]);
      const merged = mergeCollectionWithDetails(
        [{
          objectid: id,
          subtype: 'boardgame',
          name,
          yearpublished: '0',
          thumbnail: '',
          image: '',
          minplayers: '1',
          maxplayers: '1',
          minplaytime: '0',
          maxplaytime: '0',
          averageweight: '0',
          own: true,
        }],
        details,
        'own'
      );
      if (merged.length > 0) onAdd(merged[0]);
    } catch {
      Alert.alert('Error', 'Could not fetch game details.');
    } finally {
      setAdding(null);
    }
  };

  const handleClose = () => {
    setQuery('');
    setResults([]);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <SafeAreaView className="flex-1 bg-background">
        <View className="px-4 pt-4 pb-3 flex-row items-center justify-between">
          <Text className="text-textPrimary text-xl font-bold">Add Game</Text>
          <TouchableOpacity onPress={handleClose}>
            <Text className="text-primary text-sm font-semibold">Done</Text>
          </TouchableOpacity>
        </View>

        <View className="px-4 flex-row mb-4" style={{ gap: 8 }}>
          <TextInput
            className="flex-1 bg-surface text-textPrimary rounded-xl px-4 py-3 border border-border"
            placeholder="Search BGG…"
            placeholderTextColor="#737373"
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={handleSearch}
            returnKeyType="search"
            autoFocus
          />
          <TouchableOpacity
            className="bg-primary rounded-xl px-4 py-3 justify-center"
            onPress={handleSearch}
            disabled={searching}
          >
            {searching ? (
              <ActivityIndicator color="#000" size="small" />
            ) : (
              <Text className="text-black font-semibold">Search</Text>
            )}
          </TouchableOpacity>
        </View>

        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          renderItem={({ item }) => {
            const already = existingIds.has(item.id);
            return (
              <View className="bg-surface rounded-xl px-4 py-3 mb-2 flex-row items-center border border-border">
                <View className="flex-1 mr-3">
                  <Text className="text-textPrimary font-semibold" numberOfLines={2}>{item.name}</Text>
                  {item.year ? <Text className="text-textMuted text-xs mt-0.5">{item.year}</Text> : null}
                </View>
                {already ? (
                  <Text className="text-textMuted text-xs">In library</Text>
                ) : (
                  <TouchableOpacity
                    className="bg-primary rounded-full px-3 py-1"
                    onPress={() => handleAdd(item.id, item.name)}
                    disabled={adding === item.id}
                  >
                    {adding === item.id ? (
                      <ActivityIndicator color="#000" size="small" />
                    ) : (
                      <Text className="text-black font-semibold text-sm">Add</Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          }}
          ListEmptyComponent={
            !searching && results.length === 0 && query.length > 0 ? (
              <Text className="text-textMuted text-center mt-8">No results. Try a different search.</Text>
            ) : null
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

function GameGroup({
  base,
  expansions,
  onToggle,
  onPress,
  getGamePref,
}: {
  base: GameEntry;
  expansions: GameEntry[];
  onToggle: (id: string) => void;
  onPress: (id: string) => void;
  getGamePref: (id: string) => GamePref | undefined;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View className="mb-2">
      <GameRow
        game={base}
        pref={getGamePref(base.bggId)}
        onToggle={onToggle}
        onPress={() => onPress(base.bggId)}
        onExpandPress={expansions.length > 0 ? () => setExpanded((v) => !v) : undefined}
        expansionCount={expansions.length}
        expansionsOpen={expanded}
      />
      {expanded &&
        expansions.map((exp) => (
          <View key={exp.bggId} className="pl-4 border-l-2 border-border ml-4">
            <GameRow
              game={exp}
              pref={getGamePref(exp.bggId)}
              onToggle={onToggle}
              onPress={() => onPress(exp.bggId)}
              isExpansion
            />
          </View>
        ))}
    </View>
  );
}

function GameRow({
  game,
  pref,
  onToggle,
  onPress,
  onExpandPress,
  expansionCount = 0,
  expansionsOpen = false,
  isExpansion = false,
}: {
  game: GameEntry;
  pref?: GamePref;
  onToggle: (id: string) => void;
  onPress: () => void;
  onExpandPress?: () => void;
  expansionCount?: number;
  expansionsOpen?: boolean;
  isExpansion?: boolean;
}) {
  const uri = thumbUri(game.thumbnail);
  const prefCounts = pref?.preferredPlayerCounts ??
    (pref?.preferredPlayerCount != null ? [pref.preferredPlayerCount] : null);
  const hasPref = prefCounts != null || pref?.preferredPlaytime != null || pref?.manualWeight != null;

  return (
    <View
      style={{
        backgroundColor: '#1A1A1A',
        borderRadius: 12,
        marginBottom: 4,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#2A2A2A',
        overflow: 'hidden',
        opacity: game.enabled ? 1 : 0.5,
      }}
    >
      {/* Tappable area — thumbnail + info */}
      <TouchableOpacity
        onPress={onPress}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
        activeOpacity={0.7}
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: 64, height: 64 }} resizeMode="cover" />
        ) : (
          <View style={{ width: 64, height: 64, backgroundColor: '#262626', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 24 }}>🎲</Text>
          </View>
        )}

        <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 10 }}>
          <Text className="text-textPrimary font-semibold" numberOfLines={1}>
            {game.title}
          </Text>
          <Text className="text-textMuted text-xs" style={{ marginTop: 2 }}>
            {prefCounts && prefCounts.length > 0
              ? `★ ${prefCounts.join(', ')} ${prefCounts.length === 1 ? 'player' : 'players'}`
              : formatPlayers(game.minPlayers, game.maxPlayers)}
            {pref?.preferredPlaytime != null ? ` · ★${pref.preferredPlaytime}m` : ''}
            {pref?.manualWeight != null ? ` · w${pref.manualWeight.toFixed(1)}` : ''}
            {isExpansion ? ' · Expansion' : ''}
          </Text>
          {expansionCount > 0 && (
            <TouchableOpacity onPress={onExpandPress} style={{ marginTop: 3 }}>
              <Text className="text-primary text-xs">
                {expansionCount} expansion{expansionCount > 1 ? 's' : ''} {expansionsOpen ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Prefs indicator dot */}
        {hasPref && (
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#06B6D4', marginRight: 8 }} />
        )}
      </TouchableOpacity>

      {/* Switch — stays outside touchable */}
      <View style={{ paddingRight: 12 }}>
        <Switch
          value={game.enabled}
          onValueChange={() => onToggle(game.bggId)}
          trackColor={{ false: '#262626', true: '#06B6D4' }}
          thumbColor="#fff"
        />
      </View>
    </View>
  );
}
