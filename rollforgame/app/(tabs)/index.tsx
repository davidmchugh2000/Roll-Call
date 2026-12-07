import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  TextInput,
  FlatList,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { EMPTY_SESSION, nextPick, type RollSession } from '@/services/rollPick';
import { buildRollPool, gamesOfPlayers, playerCountFit, playerCountFitLabel } from '@/services/rollFilter';
import type { GameEntry, ComplexityLabel } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { Heading, cardShape, controlShape, primaryButtonShape } from '@/components/Themed';
import { Chip } from '@/components/Chip';
import { IconButton } from '@/components/IconButton';
import { TimeRangeSlider } from '@/components/TimeRangeSlider';
import { FirstSyncProgress, InlineSetup } from '@/components/Onboarding';

const PLAYER_OPTIONS = [null, 1, 2, 3, 4, 5, 6] as const;

const ALL_COMPLEXITY_LABELS: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

/** Dice spin before the reveal, then the card settles in (about 600 ms in all). */
const DICE_MS = 450;
const REVEAL_MS = 150;

/** Is the phone's Reduce Motion setting on? Kept up to date while mounted. */
function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v) => alive && setReduce(!!v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => setReduce(!!v));
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return reduce;
}

function revealHaptic() {
  if (Platform.OS === 'web') return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

function formatTime(min: number, max: number): string {
  if (min === 0 && max === 0) return 'Unknown';
  if (min === max || max === 0) return `${min} min`;
  return `${min}–${max} min`;
}

export default function RollScreen() {
  const theme = useAppTheme();
  const c = theme.colors;
  const router = useRouter();
  const notRecommendedThreshold = useSettingsStore((s) => s.notRecommendedThreshold);
  const bggUsername = useSettingsStore((s) => s.bggUsername);
  const setBggUsername = useSettingsStore((s) => s.setBggUsername);

  const filters = useFilterStore();
  const games = useCollectionStore((s) => s.games);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const friends = useFriendsStore((s) => s.friends);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const errorMessage = useCollectionStore((s) => s.errorMessage);
  const syncProgress = useCollectionStore((s) => s.syncProgress);

  const [result, setResult] = useState<GameEntry | null>(null);
  const [rolling, setRolling] = useState(false);
  const [startedOver, setStartedOver] = useState(false);
  const session = useRef<RollSession>(EMPTY_SESSION);
  const reduceMotion = useReduceMotion();
  const spin = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(1)).current;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      spin.stopAnimation();
      reveal.stopAnimation();
    };
  }, [spin, reveal]);
  const [showMechModal, setShowMechModal] = useState(false);
  const [mechSearch, setMechSearch] = useState('');
  const [errorDismissed, setErrorDismissed] = useState(false);
  // First run: 'started' after Go, 'syncing' once the sync is under way;
  // when it succeeds the screen rolls once by itself.
  const [setup, setSetup] = useState<'idle' | 'started' | 'syncing'>('idle');
  const scrollRef = useRef<ScrollView>(null);
  const scrollToResult = useRef(false);

  // A new sync attempt brings the banner back if that one fails too.
  useEffect(() => {
    if (fetchStatus === 'loading') setErrorDismissed(false);
  }, [fetchStatus]);

  const allMechanisms = useMemo(() => {
    const mechs = new Set<string>();
    games.forEach((g) => g.mechanisms?.forEach((m) => mechs.add(m)));
    return Array.from(mechs).sort();
  }, [games]);

  const friendNames = useMemo(() => friends.map((f) => f.username), [friends]);

  // Who's playing decides whose collections the roll draws from.
  const players = useMemo(
    () =>
      gamesOfPlayers(games, friends, {
        meIsPlaying: filters.meIsPlaying,
        playingFriends: filters.playingFriends,
      }),
    [games, friends, filters.meIsPlaying, filters.playingFriends]
  );

  // The games a roll picks from; also drives the count on the Roll button.
  const pool = useMemo(
    () =>
      buildRollPool(players.ownGames, players.friendGames, gamePrefs, {
        playerCount: filters.playerCount,
        complexityLabels: filters.complexityLabels,
        minTime: filters.minTime,
        maxTime: filters.maxTime,
        notRecommendedThreshold,
        includeExpansions: filters.includeExpansions,
        mechanismFilter: filters.mechanismFilter,
      }),
    [
      players,
      gamePrefs,
      notRecommendedThreshold,
      filters.playerCount,
      filters.complexityLabels,
      filters.minTime,
      filters.maxTime,
      filters.includeExpansions,
      filters.mechanismFilter,
    ]
  );
  const hasAnyGames = games.length > 0 || friends.some((f) => f.games.length > 0);

  // A new pool (filters, who's playing, a sync) starts a new roll session.
  const poolKey = useMemo(() => pool.map((g) => g.bggId).join(','), [pool]);
  useEffect(() => {
    session.current = EMPTY_SESSION;
    setStartedOver(false);
  }, [poolKey]);

  // Rolls a game not shown yet this session; veto passes on the one on screen.
  const handleRoll = useCallback(
    (veto = false) => {
      if (pool.length === 0 || rolling) return;
      const next = nextPick(pool, session.current, {
        veto: veto ? result?.bggId : null,
        current: result?.bggId,
      });
      session.current = next.session;
      setStartedOver(next.restarted);

      const land = () => {
        setResult(next.pick);
        setRolling(false);
        revealHaptic();
      };
      if (reduceMotion) {
        reveal.setValue(1);
        land();
        return;
      }
      setRolling(true);
      spin.setValue(0);
      Animated.timing(spin, {
        toValue: 1,
        duration: DICE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start(() => {
        if (!mounted.current) return;
        reveal.setValue(0);
        land();
        Animated.timing(reveal, {
          toValue: 1,
          duration: REVEAL_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        }).start();
      });
    },
    [pool, rolling, result, reduceMotion, spin, reveal]
  );

  // First run: follow the sync started from the inline setup, then land on a roll.
  useEffect(() => {
    if (setup === 'started' && fetchStatus === 'loading') setSetup('syncing');
    else if (setup === 'syncing' && fetchStatus === 'error') setSetup('idle');
    else if (setup === 'syncing' && fetchStatus === 'success') {
      setSetup('idle');
      if (pool.length > 0) {
        scrollToResult.current = true;
        handleRoll();
      }
    }
  }, [setup, fetchStatus, pool.length, handleRoll]);

  // Bring that first result into view once it lands.
  useEffect(() => {
    if (result && scrollToResult.current) {
      scrollToResult.current = false;
      scrollRef.current?.scrollToEnd?.({ animated: true });
    }
  }, [result]);

  const startSetup = useCallback(
    (username: string) => {
      setSetup('started');
      setBggUsername(username);
      syncCollection(username, true);
    },
    [setBggUsername, syncCollection]
  );

  // No username yet: ask for it right here.
  if (!bggUsername) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <InlineSetup onSubmit={startSetup} />
      </SafeAreaView>
    );
  }

  // The first sync is running and nothing is saved yet.
  if (games.length === 0 && (fetchStatus === 'loading' || setup === 'started')) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <FirstSyncProgress progress={syncProgress} username={bggUsername} />
      </SafeAreaView>
    );
  }

  // BGG fetch failed and there is nothing saved to roll from
  if (fetchStatus === 'error' && !hasAnyGames) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <Text className="text-textPrimary text-lg font-semibold mb-2">Could not load collection</Text>
        <Text className="text-textSecondary text-sm text-center mb-2">
          Check your internet connection and your BGG username.
        </Text>
        {errorMessage ? (
          <Text className="text-danger text-xs text-center mb-4 font-mono">{errorMessage}</Text>
        ) : null}
        <TouchableOpacity
          className="bg-surface border-border px-6 py-3 mt-2"
          style={controlShape(theme)}
          onPress={() => syncCollection(bggUsername, true)}
          accessibilityRole="button"
        >
          <Text className="text-link font-semibold">Retry</Text>
        </TouchableOpacity>
        <TouchableOpacity
          className="py-3 mt-2"
          hitSlop={8}
          onPress={() => setBggUsername('')}
          accessibilityRole="button"
        >
          <Text className="text-link text-sm">Change username</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ flexGrow: 1 }}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-1 px-4 pt-3 pb-4">
          {/* Header */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Heading className="text-textPrimary text-2xl mb-0.5">Roll For Game</Heading>
            {filters.hasActiveFilters() && (
              <TouchableOpacity onPress={filters.resetFilters} hitSlop={12} accessibilityRole="button" accessibilityLabel="Reset filters">
                <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Reset</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text className="text-textSecondary text-xs mb-4">
            {fetchStatus === 'loading' ? 'Syncing collection…' : 'Pick a game for tonight'}
          </Text>

          {/* Sync failed: keep rolling from saved games, say so quietly */}
          {fetchStatus === 'error' && !errorDismissed && (
            <View
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 12,
                backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border,
                paddingHorizontal: 12, paddingVertical: 8, marginBottom: 12,
              }}
            >
              <Text style={{ flex: 1, color: c.textSecondary, fontSize: 12 }}>
                Couldn't sync with BGG. Rolling from your saved games.
              </Text>
              <TouchableOpacity
                onPress={() => syncCollection(bggUsername, true)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Retry sync"
              >
                <Text style={{ color: c.link, fontSize: 12, fontWeight: '600' }}>Retry</Text>
              </TouchableOpacity>
              <IconButton accessibilityLabel="Dismiss" onPress={() => setErrorDismissed(true)} size={24}>
                <Text style={{ color: c.textMuted, fontSize: 14 }}>✕</Text>
              </IconButton>
            </View>
          )}

          {/* Who's playing (Game Night): sets Players and whose games are rolled */}
          {friends.length > 0 && (
            <View style={{ marginBottom: 12 }}>
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
                Who's playing
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {[{ key: null as string | null, label: 'You', on: filters.meIsPlaying }]
                  .concat(friends.map((f) => ({ key: f.username, label: f.username, on: filters.playingFriends.includes(f.username) })))
                  .map(({ key, label, on }) => (
                    <Chip
                      key={key ?? '@me'}
                      label={label}
                      selected={on}
                      onPress={() => filters.togglePlaying(key, friendNames)}
                      accessibilityLabel={key === null ? 'You are playing' : `${label} is playing`}
                    />
                  ))}
              </ScrollView>
            </View>
          )}

          {/* Player count */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Players
            {friends.length > 0 && filters.playerCount !== null && !filters.playerCountManual ? (
              <Text style={{ textTransform: 'none', letterSpacing: 0, fontWeight: '400' }}> · from who's playing</Text>
            ) : null}
          </Text>
          <View className="flex-row flex-wrap gap-2 mb-3">
            {PLAYER_OPTIONS.map((count) => {
              const label = count === null ? 'Any' : count === 6 ? '6+' : String(count);
              const active = filters.playerCount === count;
              return (
                <Chip
                  key={label}
                  label={label}
                  role="radio"
                  selected={active}
                  idleBackground="surface"
                  accessibilityLabel={
                    count === null ? 'Any number of players' : count === 6 ? '6 or more players' : count === 1 ? '1 player' : `${count} players`
                  }
                  onPress={() => filters.setPlayerCount(count === null || active ? null : count)}
                />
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
              return (
                <Chip
                  key={item}
                  label={item}
                  selected={active}
                  dotColor={isAny ? undefined : complexityColor(theme, item as ComplexityLabel)}
                  accessibilityLabel={isAny ? 'Any complexity' : `${item} complexity`}
                  onPress={() => {
                    if (isAny) {
                      filters.setAllComplexity();
                    } else {
                      filters.toggleComplexityLabel(item as ComplexityLabel);
                    }
                  }}
                />
              );
            })}
          </View>


          {/* Play time */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Play Time
          </Text>
          <TimeRangeSlider
            minTime={filters.minTime}
            maxTime={filters.maxTime}
            onChange={(minTime, maxTime) => {
              filters.setMinTime(minTime);
              filters.setMaxTime(maxTime);
            }}
          />


          {/* Expansions + Mechanism on one row */}
          {allMechanisms.length > 0 && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                {/* Include expansions */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text className="text-textSecondary text-sm">Expansions</Text>
                  <Chip
                    label={filters.includeExpansions ? 'On' : 'Off'}
                    role="switch"
                    size="sm"
                    selected={filters.includeExpansions}
                    accessibilityLabel="Include expansions"
                    onPress={() => filters.setIncludeExpansions(!filters.includeExpansions)}
                  />
                </View>

                {/* Mechanism */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text className="text-textSecondary text-sm">Mechanism</Text>
                  <Chip
                    label={filters.mechanismFilter.length > 0 ? `${filters.mechanismFilter.length} selected` : 'Any'}
                    role="button"
                    size="sm"
                    selected={filters.mechanismFilter.length > 0}
                    accessibilityLabel={`Mechanism: ${filters.mechanismFilter.length > 0 ? `${filters.mechanismFilter.length} selected` : 'any'}`}
                    accessibilityHint="Opens the mechanism list"
                    onPress={() => { setMechSearch(''); setShowMechModal(true); }}
                  />
                </View>
              </View>

              <Modal visible={showMechModal} animationType="slide" presentationStyle="pageSheet">
                <View style={{ flex: 1, backgroundColor: c.background }}>
                  {/* Header */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: c.border }}>
                    <TouchableOpacity
                      onPress={() => { filters.clearMechanismFilter(); setShowMechModal(false); }}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel="Clear mechanisms"
                    >
                      <Text style={{ color: c.danger, fontSize: 14, fontWeight: '600' }}>Clear</Text>
                    </TouchableOpacity>
                    <Text style={{ color: c.textPrimary, fontSize: 17, fontWeight: '700' }}>Mechanism</Text>
                    <TouchableOpacity onPress={() => setShowMechModal(false)} hitSlop={12} accessibilityRole="button">
                      <Text style={{ color: c.link, fontSize: 16, fontWeight: '600' }}>Done</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Search */}
                  <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: c.border }}>
                    <TextInput
                      value={mechSearch}
                      onChangeText={setMechSearch}
                      placeholder="Search mechanisms…"
                      placeholderTextColor={c.textMuted}
                      style={{ backgroundColor: c.surface, color: c.textPrimary, ...controlShape(theme), paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, borderColor: c.border }}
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
                          accessibilityRole="checkbox"
                          accessibilityLabel={item}
                          accessibilityState={{ checked: active }}
                          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: c.surface }}
                        >
                          <Text style={{ color: active ? c.primary : c.textPrimary, fontSize: 15 }}>{item}</Text>
                          {active && <Text style={{ color: c.primary, fontSize: 16 }}>✓</Text>}
                        </TouchableOpacity>
                      );
                    }}
                    ListFooterComponent={
                      filters.mechanismFilter.length > 0 ? (
                        <TouchableOpacity onPress={filters.clearMechanismFilter} style={{ padding: 16 }} accessibilityRole="button">
                          <Text style={{ color: c.danger, fontSize: 14, fontWeight: '600' }}>Clear all</Text>
                        </TouchableOpacity>
                      ) : null
                    }
                  />
                </View>
              </Modal>
            </>
          )}

          {/* Roll button: shows how many games match; softened when none do */}
          <TouchableOpacity
            className="py-4 items-center mb-3"
            style={
              pool.length > 0
                ? [{ backgroundColor: c.primary }, primaryButtonShape(theme)]
                : [controlShape(theme), { backgroundColor: c.surface, borderColor: c.border }]
            }
            onPress={() => handleRoll()}
            disabled={rolling || pool.length === 0}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={
              pool.length > 0
                ? `${result ? 'Roll again' : 'Roll'}, ${pool.length} ${pool.length === 1 ? 'game' : 'games'}`
                : hasAnyGames ? 'No matches. Loosen filters' : 'No games to roll yet'
            }
            accessibilityState={{ disabled: rolling || pool.length === 0, busy: rolling }}
          >
            {pool.length > 0 ? (
              <Text className="text-onPrimary text-xl font-bold">
                {`${result ? 'Re-Roll' : 'Roll'} 🎲 · ${pool.length} ${pool.length === 1 ? 'game' : 'games'}`}
              </Text>
            ) : (
              <Text className="text-textSecondary text-base font-semibold">
                {hasAnyGames ? 'No matches. Loosen filters' : 'No games to roll yet'}
              </Text>
            )}
          </TouchableOpacity>

          {startedOver && !rolling && (
            <Text style={{ color: c.textMuted, fontSize: 11, textAlign: 'center', marginBottom: 8 }}>
              Seen everything, starting over
            </Text>
          )}

          {/* Dice tumble while rolling (skipped with Reduce Motion) */}
          {rolling && (
            <View style={{ height: 120, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Rolling">
              <Animated.Text
                style={{
                  fontSize: 48,
                  transform: [
                    { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '720deg'] }) },
                    { scale: spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.8, 1.2, 1] }) },
                  ],
                }}
              >
                🎲
              </Animated.Text>
            </View>
          )}

          {/* Result card */}
          {result && !rolling && (
            <Animated.View
              style={{
                opacity: reveal,
                transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) }],
              }}
            >
              <ResultCard
                game={result}
                playerCount={filters.playerCount}
                onPress={() => router.push(`/game/${result.bggId}`)}
              />
              {pool.length > 1 && (
                <TouchableOpacity
                  onPress={() => handleRoll(true)}
                  accessibilityRole="button"
                  accessibilityHint="Rolls a different game"
                  hitSlop={8}
                  style={{ alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16, marginTop: 4 }}
                >
                  <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Not this one</Text>
                </TouchableOpacity>
              )}
            </Animated.View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ResultCard({
  game,
  playerCount,
  onPress,
}: {
  game: GameEntry;
  playerCount: number | null;
  onPress: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  // Only from poll data already on the game; friend games often have none.
  const fit = playerCountFit(game, playerCount);
  return (
    <TouchableOpacity
      style={{ flexDirection: 'row', backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border, overflow: 'hidden' }}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityHint="Opens the game page"
    >
      {/* Thumbnail */}
      {game.image ? (
        <Image source={{ uri: game.image }} style={{ width: 120, height: 120 }} resizeMode="cover" />
      ) : (
        <View style={{ width: 120, height: 120, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 32 }}>🎲</Text>
        </View>
      )}

      {/* Info */}
      <View style={{ flex: 1, padding: 12, justifyContent: 'space-between' }}>
        <View>
          <Heading style={{ color: c.textPrimary, fontSize: 15, marginBottom: 2 }} numberOfLines={2}>
            {game.title}
          </Heading>
          {game.yearPublished > 0 && (
            <Text style={{ color: c.textMuted, fontSize: 11, marginBottom: 6 }}>({game.yearPublished})</Text>
          )}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          <StatBadge label={game.minPlayers === game.maxPlayers ? `${game.minPlayers}p` : `${game.minPlayers}–${game.maxPlayers}p`} />
          <StatBadge label={formatTime(game.minPlaytime, game.maxPlaytime)} />
          {game.averageWeight > 0 && <ComplexityBadge label={game.complexityLabel} />}
        </View>

        {fit && playerCount != null && (
          <Text
            style={{
              color: fit === 'best' ? c.success : fit === 'ok' ? c.textSecondary : c.warning,
              fontSize: 11, fontWeight: '600', marginTop: 6,
            }}
          >
            {playerCountFitLabel(fit, playerCount)}
          </Text>
        )}

        <Text style={{ color: c.link, fontSize: 11, fontWeight: '600', marginTop: 6 }}>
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
  const theme = useAppTheme();
  const color = complexityColor(theme, label);
  return (
    <View className="bg-surfaceAlt rounded-full px-3 py-1 flex-row items-center" style={{ gap: 5 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
      <Text className="text-textSecondary text-xs font-semibold">{label}</Text>
    </View>
  );
}

