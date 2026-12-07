import { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Modal,
  TextInput,
  FlatList,
} from 'react-native';
import { Slider } from '@miblanchard/react-native-slider';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { complexityLabel } from '@/services/xmlParser';
import type { GameEntry, ComplexityLabel } from '@/types/bgg';

const COMPLEXITY_COLORS: Record<ComplexityLabel, string> = {
  Light: '#10B981',
  'Medium Light': '#06B6D4',
  Medium: '#F59E0B',
  'Medium Heavy': '#F97316',
  Heavy: '#EF4444',
};

const PLAYER_OPTIONS = [null, 1, 2, 3, 4, 5, 6] as const;

const ALL_COMPLEXITY_LABELS: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

const TIME_STEPS = [0, 30, 45, 60, 90, 120, 180, 240];
const TIME_STEP_LABELS = ['', '30m', '45m', '1h', '90m', '2h', '3h', 'Any'];

function pickRandom<T>(arr: T[]): T | null {
  if (arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

function formatTime(min: number, max: number): string {
  if (min === 0 && max === 0) return 'Unknown';
  if (min === max || max === 0) return `${min} min`;
  return `${min}–${max} min`;
}

export default function RollScreen() {
  const router = useRouter();
  const notRecommendedThreshold = useSettingsStore((s) => s.notRecommendedThreshold);
  const bggUsername = useSettingsStore((s) => s.bggUsername);

  const filters = useFilterStore();
  const games = useCollectionStore((s) => s.games);
  const getFilteredGames = useCollectionStore((s) => s.getFilteredGames);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const getAllFriendGames = useFriendsStore((s) => s.getAllFriendGames);
  const friends = useFriendsStore((s) => s.friends);
  const toggleFriend = useFriendsStore((s) => s.toggleFriend);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const errorMessage = useCollectionStore((s) => s.errorMessage);

  const [result, setResult] = useState<GameEntry | null>(null);
  const [rolling, setRolling] = useState(false);
  const [noGamesFound, setNoGamesFound] = useState(false);
  const [showMechModal, setShowMechModal] = useState(false);
  const [mechSearch, setMechSearch] = useState('');

  const allMechanisms = useMemo(() => {
    const mechs = new Set<string>();
    games.forEach((g) => g.mechanisms?.forEach((m) => mechs.add(m)));
    return Array.from(mechs).sort();
  }, [games]);

  const handleRoll = useCallback(() => {
    setRolling(true);
    setNoGamesFound(false);

    setTimeout(() => {
      const ownGames = getFilteredGames({
        playerCount: filters.playerCount,
        complexityLabels: filters.complexityLabels,
        minTime: filters.minTime,
        maxTime: filters.maxTime,
        notRecommendedThreshold,
        includeExpansions: filters.includeExpansions,
        includeFriendGames: false,
        mechanismFilter: filters.mechanismFilter,
      });

      const friendGames = getAllFriendGames().filter((g) => {
        if (g.isExpansion || !g.enabled) return false;
        const pref = gamePrefs[g.bggId];

        // Complexity — "Any" includes unknown-weight games; specific label excludes them
        const effectiveWeight = pref?.manualWeight ?? g.averageWeight;
        const isAnyComplexity = filters.complexityLabels.length === 5;
        if (!isAnyComplexity) {
          if (effectiveWeight === 0) return false;
          if (!filters.complexityLabels.includes(complexityLabel(effectiveWeight))) return false;
        }

        // Playtime — use preferred playtime override if set
        const prefPlaytime = pref?.preferredPlaytime ?? null;
        if (prefPlaytime != null) {
          if (filters.minTime > 0 && prefPlaytime < filters.minTime) return false;
          if (filters.maxTime < 240 && prefPlaytime > filters.maxTime) return false;
        } else {
          if (filters.minTime > 0 && g.maxPlaytime > 0 && g.maxPlaytime < filters.minTime) return false;
          if (filters.maxTime < 240 && g.minPlaytime > filters.maxTime) return false;
        }

        // Player count — use preferred counts override if set
        if (filters.playerCount !== null) {
          const prefPcs = pref?.preferredPlayerCounts ??
            (pref?.preferredPlayerCount != null ? [pref.preferredPlayerCount] : null);
          if (prefPcs && prefPcs.length > 0) {
            if (!prefPcs.includes(filters.playerCount)) return false;
          } else {
            if (g.minPlayers > filters.playerCount || g.maxPlayers < filters.playerCount) return false;
          }
        }
        return true;
      });

      const pool = [...ownGames, ...friendGames];
      const picked = pickRandom(pool);

      if (!picked) setNoGamesFound(true);
      setResult(picked);
      setRolling(false);
    }, 400);
  }, [filters, getFilteredGames, getAllFriendGames, gamePrefs, notRecommendedThreshold]);

  // No username set — prompt user to go to settings
  if (!bggUsername) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <Text className="text-5xl mb-4">🎲</Text>
        <Text className="text-textPrimary text-2xl font-bold mb-2">Roll For Game</Text>
        <Text className="text-textSecondary text-center mb-6">
          Set your BoardGameGeek username in Settings to load your collection.
        </Text>
        <TouchableOpacity
          className="bg-primary px-6 py-3 rounded-xl"
          onPress={() => router.push('/(tabs)/settings')}
        >
          <Text className="text-black font-semibold text-base">Go to Settings</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  // Collection is loading for the first time (no games cached yet)
  if (fetchStatus === 'loading' && games.length === 0) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <ActivityIndicator color="#06B6D4" size="large" />
        <Text className="text-textSecondary mt-4 text-sm">Loading your collection…</Text>
      </SafeAreaView>
    );
  }

  // BGG fetch failed
  if (fetchStatus === 'error') {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <Text className="text-textPrimary text-lg font-semibold mb-2">Could not load collection</Text>
        <Text className="text-textSecondary text-sm text-center mb-2">
          Check your internet connection or BGG username in Settings.
        </Text>
        {errorMessage ? (
          <Text className="text-danger text-xs text-center mb-4 font-mono">{errorMessage}</Text>
        ) : null}
        <TouchableOpacity
          className="bg-surface border border-border px-6 py-3 rounded-xl mt-2"
          onPress={() => syncCollection(bggUsername, true)}
        >
          <Text className="text-primary font-semibold">Retry</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const timeLowIndex = Math.max(0, TIME_STEPS.indexOf(filters.minTime));
  const timeHighIndex = (() => {
    const idx = TIME_STEPS.indexOf(filters.maxTime);
    return idx >= 0 ? idx : TIME_STEPS.length - 1;
  })();

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-1 px-4 pt-3 pb-4">
          {/* Header */}
          <Text className="text-textPrimary text-2xl font-bold mb-0.5">Roll For Game</Text>
          <Text className="text-textSecondary text-xs mb-4">
            {fetchStatus === 'loading' ? 'Syncing collection…' : 'Pick a game for tonight'}
          </Text>

          {/* Player count */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Players
          </Text>
          <View className="flex-row flex-wrap gap-2 mb-3">
            {PLAYER_OPTIONS.map((count) => {
              const label = count === null ? 'Any' : count === 6 ? '6+' : String(count);
              const active = filters.playerCount === count;
              return (
                <TouchableOpacity
                  key={label}
                  onPress={() => filters.setPlayerCount(count === null || active ? null : count)}
                  className={`rounded-full px-3 py-1.5 border ${
                    active ? 'border-primary' : 'bg-surface border-border'
                  }`}
                  style={active ? { backgroundColor: '#06B6D4' } : {}}
                >
                  <Text
                    className={`text-sm font-semibold ${
                      active ? 'text-black' : 'text-textSecondary'
                    }`}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Complexity */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Complexity
          </Text>
          <View className="flex-row flex-wrap gap-2 mb-1.5">
            {(['Any', ...ALL_COMPLEXITY_LABELS] as const).map((item) => {
              const isAny = item === 'Any';
              const active = isAny
                ? filters.complexityLabels.length === ALL_COMPLEXITY_LABELS.length
                : filters.complexityLabels.length < ALL_COMPLEXITY_LABELS.length && filters.complexityLabels.includes(item as ComplexityLabel);
              const color = isAny ? '#06B6D4' : COMPLEXITY_COLORS[item as ComplexityLabel];
              return (
                <TouchableOpacity
                  key={item}
                  onPress={() => {
                    if (isAny) {
                      filters.setAllComplexity();
                    } else {
                      filters.toggleComplexityLabel(item as ComplexityLabel);
                    }
                  }}
                  style={{
                    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1,
                    backgroundColor: active ? color : 'transparent',
                    borderColor: active ? color : '#2A2A2A',
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: active ? '#000' : '#A3A3A3' }}>
                    {item}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>


          {/* Play time */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Play Time
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 }}>
            {TIME_STEP_LABELS.map((label, i) => (
              <Text
                key={i}
                style={{
                  fontSize: 10,
                  color: i >= timeLowIndex && i <= timeHighIndex ? '#06B6D4' : '#737373',
                  fontWeight: (i === timeLowIndex || i === timeHighIndex) ? '700' : '400',
                }}
              >
                {label}
              </Text>
            ))}
          </View>
          <Slider
            value={[timeLowIndex, timeHighIndex]}
            minimumValue={0}
            maximumValue={TIME_STEPS.length - 1}
            step={1}
            onValueChange={(vals) => {
              const [lo, hi] = vals as [number, number];
              filters.setMinTime(TIME_STEPS[lo]);
              filters.setMaxTime(TIME_STEPS[hi]);
            }}
            minimumTrackTintColor="#06B6D4"
            maximumTrackTintColor="#2A2A2A"
            thumbTintColor="#06B6D4"
            containerStyle={{ marginBottom: 8 }}
          />


          {/* Expansions + Mechanism on one row */}
          {allMechanisms.length > 0 && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                {/* Include expansions */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text className="text-textSecondary text-sm">Expansions</Text>
                  <TouchableOpacity
                    onPress={() => filters.setIncludeExpansions(!filters.includeExpansions)}
                    style={{
                      paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, borderWidth: 1,
                      backgroundColor: filters.includeExpansions ? '#06B6D4' : 'transparent',
                      borderColor: filters.includeExpansions ? '#06B6D4' : '#2A2A2A',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: filters.includeExpansions ? '#000' : '#A3A3A3' }}>
                      {filters.includeExpansions ? 'On' : 'Off'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Mechanism */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text className="text-textSecondary text-sm">Mechanism</Text>
                  <TouchableOpacity
                    onPress={() => { setMechSearch(''); setShowMechModal(true); }}
                    style={{
                      paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, borderWidth: 1,
                      backgroundColor: filters.mechanismFilter.length > 0 ? '#06B6D4' : 'transparent',
                      borderColor: filters.mechanismFilter.length > 0 ? '#06B6D4' : '#2A2A2A',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: filters.mechanismFilter.length > 0 ? '#000' : '#A3A3A3' }}>
                      {filters.mechanismFilter.length > 0 ? `${filters.mechanismFilter.length} selected` : 'Any'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Modal visible={showMechModal} animationType="slide" presentationStyle="pageSheet">
                <View style={{ flex: 1, backgroundColor: '#0D0D0D' }}>
                  {/* Header */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#2A2A2A' }}>
                    <TouchableOpacity onPress={() => { filters.clearMechanismFilter(); setShowMechModal(false); }}>
                      <Text style={{ color: '#EF4444', fontSize: 14, fontWeight: '600' }}>Clear</Text>
                    </TouchableOpacity>
                    <Text style={{ color: '#F5F5F5', fontSize: 17, fontWeight: '700' }}>Mechanism</Text>
                    <TouchableOpacity onPress={() => setShowMechModal(false)}>
                      <Text style={{ color: '#06B6D4', fontSize: 16, fontWeight: '600' }}>Done</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Search */}
                  <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: '#2A2A2A' }}>
                    <TextInput
                      value={mechSearch}
                      onChangeText={setMechSearch}
                      placeholder="Search mechanisms…"
                      placeholderTextColor="#737373"
                      style={{ backgroundColor: '#1A1A1A', color: '#F5F5F5', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, borderWidth: 1, borderColor: '#2A2A2A' }}
                      autoCorrect={false}
                      clearButtonMode="while-editing"
                    />
                  </View>

                  {/* List */}
                  <FlatList
                    data={allMechanisms.filter((m) => m.toLowerCase().includes(mechSearch.toLowerCase()))}
                    keyExtractor={(item) => item}
                    keyboardShouldPersistTaps="handled"
                    renderItem={({ item }) => {
                      const active = filters.mechanismFilter.includes(item);
                      return (
                        <TouchableOpacity
                          onPress={() => filters.toggleMechanism(item)}
                          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#1A1A1A' }}
                        >
                          <Text style={{ color: active ? '#06B6D4' : '#F5F5F5', fontSize: 15 }}>{item}</Text>
                          {active && <Text style={{ color: '#06B6D4', fontSize: 16 }}>✓</Text>}
                        </TouchableOpacity>
                      );
                    }}
                    ListFooterComponent={
                      filters.mechanismFilter.length > 0 ? (
                        <TouchableOpacity onPress={filters.clearMechanismFilter} style={{ padding: 16 }}>
                          <Text style={{ color: '#EF4444', fontSize: 14, fontWeight: '600' }}>Clear all</Text>
                        </TouchableOpacity>
                      ) : null
                    }
                  />
                </View>
              </Modal>
            </>
          )}

          {/* Friends */}
          {friends.length > 0 && (
            <View style={{ marginBottom: 12 }}>
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
                Friends
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {friends.map((f) => (
                  <TouchableOpacity
                    key={f.username}
                    onPress={() => toggleFriend(f.username)}
                    style={{
                      paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1,
                      backgroundColor: f.enabled ? '#06B6D4' : 'transparent',
                      borderColor: f.enabled ? '#06B6D4' : '#2A2A2A',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: f.enabled ? '#000' : '#A3A3A3' }}>
                      {f.username}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Roll button */}
          <TouchableOpacity
            className="rounded-2xl py-4 items-center mb-3"
            style={{ backgroundColor: '#06B6D4' }}
            onPress={handleRoll}
            disabled={rolling}
            activeOpacity={0.8}
          >
            {rolling ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text className="text-black text-xl font-bold">
                {result ? 'Re-Roll 🎲' : 'Roll 🎲'}
              </Text>
            )}
          </TouchableOpacity>

          {/* No games warning */}
          {noGamesFound && !rolling && (
            <View className="bg-surface rounded-xl p-4 mb-4 border border-border">
              <Text className="text-textPrimary font-semibold mb-1">No games found</Text>
              <Text className="text-textSecondary text-sm">
                No games match your current filters. Try relaxing the player count, complexity, or
                time range.
              </Text>
            </View>
          )}

          {/* Result card */}
          {result && !rolling && (
            <ResultCard game={result} onPress={() => router.push(`/game/${result.bggId}`)} />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ResultCard({ game, onPress }: { game: GameEntry; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={{ flexDirection: 'row', backgroundColor: '#1A1A1A', borderRadius: 16, borderWidth: 1, borderColor: '#2A2A2A', overflow: 'hidden' }}
      onPress={onPress}
      activeOpacity={0.85}
    >
      {/* Thumbnail */}
      {game.image ? (
        <Image source={{ uri: game.image }} style={{ width: 120, height: 120 }} resizeMode="cover" />
      ) : (
        <View style={{ width: 120, height: 120, backgroundColor: '#262626', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 32 }}>🎲</Text>
        </View>
      )}

      {/* Info */}
      <View style={{ flex: 1, padding: 12, justifyContent: 'space-between' }}>
        <View>
          <Text style={{ color: '#F5F5F5', fontSize: 15, fontWeight: '700', marginBottom: 2 }} numberOfLines={2}>
            {game.title}
          </Text>
          {game.yearPublished > 0 && (
            <Text style={{ color: '#737373', fontSize: 11, marginBottom: 6 }}>({game.yearPublished})</Text>
          )}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          <StatBadge label={game.minPlayers === game.maxPlayers ? `${game.minPlayers}p` : `${game.minPlayers}–${game.maxPlayers}p`} />
          <StatBadge label={formatTime(game.minPlaytime, game.maxPlaytime)} />
          {game.averageWeight > 0 && <ComplexityBadge label={game.complexityLabel} />}
        </View>

        <Text style={{ color: '#06B6D4', fontSize: 11, fontWeight: '600', marginTop: 6 }}>
          Tap for details →
        </Text>
      </View>
    </TouchableOpacity>
  );
}

function StatBadge({ label }: { label: string }) {
  return (
    <View className="bg-surfaceAlt rounded-full px-3 py-1">
      <Text className="text-textSecondary text-xs">{label}</Text>
    </View>
  );
}

function ComplexityBadge({ label }: { label: ComplexityLabel }) {
  const color = COMPLEXITY_COLORS[label];
  return (
    <View className="rounded-full px-3 py-1" style={{ backgroundColor: color + '25' }}>
      <Text style={{ color }} className="text-xs font-semibold">
        {label}
      </Text>
    </View>
  );
}

