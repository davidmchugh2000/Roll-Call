import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  PanResponder,
} from 'react-native';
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
  const friends = useFriendsStore((s) => s.friends);
  const toggleFriend = useFriendsStore((s) => s.toggleFriend);
  const getAllFriendGames = useFriendsStore((s) => s.getAllFriendGames);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const errorMessage = useCollectionStore((s) => s.errorMessage);

  const [result, setResult] = useState<GameEntry | null>(null);
  const [rolling, setRolling] = useState(false);
  const [noGamesFound, setNoGamesFound] = useState(false);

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
        includeExpansions: false,
        includeFriendGames: false,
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
          <Text className="text-textMuted text-xs mb-3">
            Works for games with a complexity override set. BGG weight data coming soon.
          </Text>

          {/* Play time */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Play Time
          </Text>
          <RangeSlider
            labels={TIME_STEP_LABELS}
            lowIndex={timeLowIndex}
            highIndex={timeHighIndex}
            onChangeLow={(i) => filters.setMinTime(TIME_STEPS[i])}
            onChangeHigh={(i) => filters.setMaxTime(TIME_STEPS[i])}
          />

          {/* Friends */}
          {friends.length > 0 && (
            <>
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
                Friends
              </Text>
              <View className="flex-row flex-wrap gap-2 mb-3">
                {friends.map((friend) => (
                  <TouchableOpacity
                    key={friend.username}
                    onPress={() => toggleFriend(friend.username)}
                    className={`rounded-full px-3 py-1.5 border ${
                      friend.enabled ? 'border-primary' : 'bg-surface border-border'
                    }`}
                    style={friend.enabled ? { backgroundColor: '#06B6D4' } : {}}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        friend.enabled ? 'text-black' : 'text-textSecondary'
                      }`}
                    >
                      {friend.username}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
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

function RangeSlider({
  labels,
  lowIndex,
  highIndex,
  onChangeLow,
  onChangeHigh,
}: {
  labels: string[];
  lowIndex: number;
  highIndex: number;
  onChangeLow: (index: number) => void;
  onChangeHigh: (index: number) => void;
}) {
  const trackWidth = useRef(0);
  const dragging = useRef<'low' | 'high' | null>(null);
  const lowRef = useRef(lowIndex);
  const highRef = useRef(highIndex);
  lowRef.current = lowIndex;
  highRef.current = highIndex;
  const onChangeLowRef = useRef(onChangeLow);
  onChangeLowRef.current = onChangeLow;
  const onChangeHighRef = useRef(onChangeHigh);
  onChangeHighRef.current = onChangeHigh;

  const getIdx = (x: number) =>
    Math.max(0, Math.min(labels.length - 1, Math.round((x / trackWidth.current) * (labels.length - 1))));

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        if (!trackWidth.current) return;
        const idx = getIdx(e.nativeEvent.locationX);
        dragging.current = Math.abs(idx - lowRef.current) <= Math.abs(idx - highRef.current) ? 'low' : 'high';
        if (dragging.current === 'low') {
          onChangeLowRef.current(Math.min(idx, highRef.current));
        } else {
          onChangeHighRef.current(Math.max(idx, lowRef.current));
        }
      },
      onPanResponderMove: (e) => {
        if (!trackWidth.current || !dragging.current) return;
        const idx = getIdx(e.nativeEvent.locationX);
        if (dragging.current === 'low') {
          onChangeLowRef.current(Math.max(0, Math.min(idx, highRef.current)));
        } else {
          onChangeHighRef.current(Math.max(lowRef.current, Math.min(idx, labels.length - 1)));
        }
      },
      onPanResponderRelease: () => { dragging.current = null; },
    })
  ).current;

  const lowPct = lowIndex / (labels.length - 1);
  const highPct = highIndex / (labels.length - 1);

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        {labels.map((label, i) => (
          <Text
            key={i}
            style={{
              fontSize: 10,
              color: i >= lowIndex && i <= highIndex ? '#06B6D4' : '#737373',
              fontWeight: (i === lowIndex || i === highIndex) ? '700' : '400',
            }}
          >
            {label}
          </Text>
        ))}
      </View>
      <View
        style={{ height: 28, justifyContent: 'center' }}
        onLayout={(e) => { trackWidth.current = e.nativeEvent.layout.width; }}
        {...panResponder.panHandlers}
      >
        <View style={{ height: 3, backgroundColor: '#2A2A2A', borderRadius: 2 }} />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${lowPct * 100}%` as any,
            width: `${(highPct - lowPct) * 100}%` as any,
            height: 3,
            backgroundColor: '#06B6D4',
          }}
        />
        <View style={{ position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' }}>
          {labels.map((_, i) => (
            <View
              key={i}
              style={{
                width: 2, height: 6,
                backgroundColor: i >= lowIndex && i <= highIndex ? '#06B6D4' : '#3A3A3A',
                borderRadius: 1,
              }}
            />
          ))}
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${lowPct * 100}%` as any,
            transform: [{ translateX: -9 }],
            width: 18, height: 18, borderRadius: 9,
            backgroundColor: '#06B6D4',
            borderWidth: 2, borderColor: '#1A1A1A',
          }}
        />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${highPct * 100}%` as any,
            transform: [{ translateX: -9 }],
            width: 18, height: 18, borderRadius: 9,
            backgroundColor: '#06B6D4',
            borderWidth: 2, borderColor: '#1A1A1A',
          }}
        />
      </View>
    </View>
  );
}
