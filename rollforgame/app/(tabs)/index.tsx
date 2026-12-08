import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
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
import { useReduceMotion } from '@/theme/useReduceMotion';
import { useRouter } from 'expo-router';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { EMPTY_SESSION, nextPick, type RollSession } from '@/services/rollPick';
import {
  PLAYER_CHIPS,
  buildRollPool,
  gamesOfPlayers,
  playerChipActive,
  playerChipLabel,
  playerChipSpoken,
  playerCountFit,
  playerCountFitLabel,
  playerCountMeansAtLeast,
  suggestExpansion,
} from '@/services/rollFilter';
import type { GameEntry, ComplexityLabel } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { Heading, cardShape, controlShape, primaryButtonShape } from '@/components/Themed';
import { Chip } from '@/components/Chip';
import { IconButton } from '@/components/IconButton';
import { TimeRangeSlider } from '@/components/TimeRangeSlider';
import { FirstSyncProgress, InlineSetup } from '@/components/Onboarding';
import { Roll3Sheet } from '@/components/Roll3Sheet';
import { ShareGameButton } from '@/components/ShareGameButton';
import { PlayUndoBar } from '@/components/PlayUndoBar';
import { usePlaysStore } from '@/stores/playsStore';
import { daysSincePlayed } from '@/services/plays';
import { ratingsOf, rollStyleCaption, rollWeight } from '@/services/rollStyle';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';

const ALL_COMPLEXITY_LABELS: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

/** Dice spin before the reveal, then the card settles in (about 600 ms in all). */
const DICE_MS = 450;
const REVEAL_MS = 150;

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

  const playerCount = useFilterStore((s) => s.playerCount);
  const playerCountManual = useFilterStore((s) => s.playerCountManual);
  const complexityLabels = useFilterStore((s) => s.complexityLabels);
  const minTime = useFilterStore((s) => s.minTime);
  const maxTime = useFilterStore((s) => s.maxTime);
  const includeExpansions = useFilterStore((s) => s.includeExpansions);
  const mechanismFilter = useFilterStore((s) => s.mechanismFilter);
  const meIsPlaying = useFilterStore((s) => s.meIsPlaying);
  const playingFriends = useFilterStore((s) => s.playingFriends);
  const hasActiveFilters = useFilterStore((s) => s.hasActiveFilters());
  const setPlayerCount = useFilterStore((s) => s.setPlayerCount);
  const togglePlaying = useFilterStore((s) => s.togglePlaying);
  const toggleComplexityLabel = useFilterStore((s) => s.toggleComplexityLabel);
  const setAllComplexity = useFilterStore((s) => s.setAllComplexity);
  const setMinTime = useFilterStore((s) => s.setMinTime);
  const setMaxTime = useFilterStore((s) => s.setMaxTime);
  const setIncludeExpansions = useFilterStore((s) => s.setIncludeExpansions);
  const toggleMechanism = useFilterStore((s) => s.toggleMechanism);
  const clearMechanismFilter = useFilterStore((s) => s.clearMechanismFilter);
  const resetFilters = useFilterStore((s) => s.resetFilters);
  const games = useCollectionStore((s) => s.games);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const friends = useFriendsStore((s) => s.friends);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const errorMessage = useCollectionStore((s) => s.errorMessage);
  const syncProgress = useCollectionStore((s) => s.syncProgress);
  const plays = usePlaysStore((s) => s.plays);
  const logPlay = usePlaysStore((s) => s.logPlay);
  const rollStyle = useSettingsStore((s) => s.rollStyle);
  const rollHistory = useRollHistoryStore((s) => s.history);
  const noteRoll = useRollHistoryStore((s) => s.noteRoll);

  const [result, setResult] = useState<GameEntry | null>(null);
  const [rolling, setRolling] = useState(false);
  // Guards against a second tap before state catches up; the animation is kept
  // so it can be stopped on unmount.
  const rollingRef = useRef(false);
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const [addOn, setAddOn] = useState<string | null>(null);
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
      anim.current?.stop();
      anim.current = null;
      spin.stopAnimation();
      reveal.stopAnimation();
    };
  }, [spin, reveal]);
  const [showMechModal, setShowMechModal] = useState(false);
  const [showRoll3, setShowRoll3] = useState(false);
  const getSession = useCallback(() => session.current, []);
  const setSession = useCallback((s: RollSession) => {
    session.current = s;
  }, []);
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

  // Mechanisms of your games and your friends' games, so a mechanism only a
  // friend's game has can still be picked (review L28).
  const allMechanisms = useMemo(() => {
    const mechs = new Set<string>();
    const add = (g: { mechanisms?: string[] }) => g.mechanisms?.forEach((m) => mechs.add(m));
    games.forEach(add);
    friends.forEach((f) => f.games.forEach(add));
    return Array.from(mechs).sort();
  }, [games, friends]);

  const friendNames = useMemo(() => friends.map((f) => f.username), [friends]);

  // Who's playing, minus friends who have since been removed (review M9).
  const who = useMemo(() => {
    const current = playingFriends.filter((n) => friendNames.includes(n));
    return { meIsPlaying: meIsPlaying || current.length === 0, playingFriends: current };
  }, [meIsPlaying, playingFriends, friendNames]);

  // Who's playing decides whose collections the roll draws from.
  const players = useMemo(() => gamesOfPlayers(games, friends, who), [games, friends, who]);

  // The games a roll picks from; also drives the count on the Roll button.
  const pool = useMemo(
    () =>
      buildRollPool(players.ownGames, players.friendGames, gamePrefs, {
        playerCount: playerCount,
        complexityLabels: complexityLabels,
        minTime: minTime,
        maxTime: maxTime,
        notRecommendedThreshold,
        playerCountAtLeast: playerCountMeansAtLeast(playerCount, playerCountManual),
        includeExpansions: includeExpansions,
        mechanismFilter: mechanismFilter,
      }),
    [
      players,
      gamePrefs,
      notRecommendedThreshold,
      playerCount,
      playerCountManual,
      complexityLabels,
      minTime,
      maxTime,
      includeExpansions,
      mechanismFilter,
    ]
  );
  // Roll style (Settings › Roll Settings): weights for the pick, none for Pure random.
  const myRatings = useMemo(() => ratingsOf(games), [games]);
  const weight = useMemo(
    () => rollWeight(rollStyle, { plays, myRatings, history: rollHistory, now: Date.now() }),
    [rollStyle, plays, myRatings, rollHistory]
  );
  const styleCaption = rollStyleCaption(rollStyle);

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
      if (pool.length === 0 || rollingRef.current) return;
      const next = nextPick(pool, session.current, {
        veto: veto ? result?.bggId : null,
        current: result?.bggId,
        weight,
      });
      session.current = next.session;
      setStartedOver(next.restarted);

      const land = () => {
        setResult(next.pick);
        setAddOn(next.pick ? suggestExpansion(next.pick, games) : null);
        if (next.pick) noteRoll(next.pick.bggId);
        rollingRef.current = false;
        setRolling(false);
        revealHaptic();
      };
      if (reduceMotion) {
        reveal.setValue(1);
        land();
        return;
      }
      rollingRef.current = true;
      setRolling(true);
      spin.setValue(0);
      anim.current = Animated.timing(spin, {
        toValue: 1,
        duration: DICE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      });
      anim.current.start(() => {
        if (!mounted.current) return;
        reveal.setValue(0);
        land();
        anim.current = Animated.timing(reveal, {
          toValue: 1,
          duration: REVEAL_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        });
        anim.current.start();
      });
    },
    [pool, result, games, reduceMotion, spin, reveal, weight, noteRoll]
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
            {hasActiveFilters && (
              <TouchableOpacity onPress={resetFilters} hitSlop={12} accessibilityRole="button" accessibilityLabel="Reset filters">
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
                {[{ key: null as string | null, label: 'You', on: meIsPlaying }]
                  .concat(friends.map((f) => ({ key: f.username, label: f.username, on: playingFriends.includes(f.username) })))
                  .map(({ key, label, on }) => (
                    <Chip
                      key={key ?? '@me'}
                      label={label}
                      selected={on}
                      onPress={() => togglePlaying(key, friendNames)}
                      accessibilityLabel={key === null ? 'You are playing' : `${label} is playing`}
                    />
                  ))}
              </ScrollView>
            </View>
          )}

          {/* Player count */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Players
            {friends.length > 0 && playerCount !== null && !playerCountManual ? (
              <Text style={{ textTransform: 'none', letterSpacing: 0, fontWeight: '400' }}> · from who's playing</Text>
            ) : null}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingRight: 8 }}
            style={{ flexGrow: 0, marginBottom: 12 }}
          >
            {PLAYER_CHIPS.map((chip) => {
              const active = playerChipActive(chip, playerCount);
              return (
                <Chip
                  key={chip ?? 'any'}
                  label={playerChipLabel(chip)}
                  role="radio"
                  selected={active}
                  idleBackground="surface"
                  accessibilityLabel={playerChipSpoken(chip)}
                  onPress={() => setPlayerCount(chip === null || active ? null : chip)}
                />
              );
            })}
          </ScrollView>

          {/* Complexity */}
          <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">
            Complexity
          </Text>
          <View className="flex-row flex-wrap gap-2 mb-1.5">
            {(['Any', ...ALL_COMPLEXITY_LABELS] as const).map((item) => {
              const isAny = item === 'Any';
              const active = isAny
                ? complexityLabels.length === ALL_COMPLEXITY_LABELS.length
                : complexityLabels.length < ALL_COMPLEXITY_LABELS.length && complexityLabels.includes(item as ComplexityLabel);
              return (
                <Chip
                  key={item}
                  label={item}
                  selected={active}
                  dotColor={isAny ? undefined : complexityColor(theme, item as ComplexityLabel)}
                  accessibilityLabel={isAny ? 'Any complexity' : `${item} complexity`}
                  onPress={() => {
                    if (isAny) {
                      setAllComplexity();
                    } else {
                      toggleComplexityLabel(item as ComplexityLabel);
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
            minTime={minTime}
            maxTime={maxTime}
            onChange={(minTime, maxTime) => {
              setMinTime(minTime);
              setMaxTime(maxTime);
            }}
          />


          {/* Expansions + Mechanism on one row */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                {/* Include expansions */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text className="text-textSecondary text-sm">Expansions</Text>
                  <Chip
                    label={includeExpansions ? 'On' : 'Off'}
                    role="switch"
                    size="sm"
                    selected={includeExpansions}
                    accessibilityLabel="Include expansions"
                    onPress={() => setIncludeExpansions(!includeExpansions)}
                  />
                </View>

                {/* Mechanism */}
                {allMechanisms.length > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text className="text-textSecondary text-sm">Mechanism</Text>
                  <Chip
                    label={mechanismFilter.length > 0 ? `${mechanismFilter.length} selected` : 'Any'}
                    role="button"
                    size="sm"
                    selected={mechanismFilter.length > 0}
                    accessibilityLabel={`Mechanism: ${mechanismFilter.length > 0 ? `${mechanismFilter.length} selected` : 'any'}`}
                    accessibilityHint="Opens the mechanism list"
                    onPress={() => { setMechSearch(''); setShowMechModal(true); }}
                  />
                </View>
                )}
              </View>

          {allMechanisms.length > 0 && (
            <>
              <Modal
                visible={showMechModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowMechModal(false)}
              >
                <View style={{ flex: 1, backgroundColor: c.background }}>
                  {/* Header */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: c.border }}>
                    <TouchableOpacity
                      onPress={() => { clearMechanismFilter(); setShowMechModal(false); }}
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
                      const active = mechanismFilter.includes(item);
                      return (
                        <TouchableOpacity
                          onPress={() => toggleMechanism(item)}
                          accessibilityRole="checkbox"
                          accessibilityLabel={item}
                          accessibilityState={{ checked: active }}
                          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: c.surface }}
                        >
                          <Text style={{ color: active ? c.primaryText : c.textPrimary, fontSize: 15 }}>{item}</Text>
                          {active && <Text style={{ color: c.primaryText, fontSize: 16 }}>✓</Text>}
                        </TouchableOpacity>
                      );
                    }}
                    ListFooterComponent={
                      mechanismFilter.length > 0 ? (
                        <TouchableOpacity onPress={clearMechanismFilter} style={{ padding: 16 }} accessibilityRole="button">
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

          {/* A quiet reminder when the roll leans (Settings › Roll Settings) */}
          {styleCaption && pool.length > 1 && (
            <Text style={{ color: c.textMuted, fontSize: 12, textAlign: 'center', marginTop: -6, marginBottom: 6 }}>
              {styleCaption}
            </Text>
          )}

          {/* Roll 3 and vote (pass and play) */}
          {pool.length >= 2 && !rolling && (
            <TouchableOpacity
              onPress={() => setShowRoll3(true)}
              accessibilityRole="button"
              accessibilityLabel="Roll 3 and vote"
              accessibilityHint="Rolls three games for everyone to vote on, passing the phone around"
              hitSlop={8}
              style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 16, marginTop: -4, marginBottom: 6 }}
            >
              <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Roll 3 and vote</Text>
            </TouchableOpacity>
          )}
          <Roll3Sheet
            visible={showRoll3}
            pool={pool}
            getSession={getSession}
            onSession={setSession}
            who={who}
            headcount={playerCount}
            weight={weight}
            onClose={() => setShowRoll3(false)}
            onChoose={(g, opts) => {
              setShowRoll3(false);
              setStartedOver(false);
              setResult(g);
              setAddOn(suggestExpansion(g, games));
              reveal.setValue(1);
              noteRoll(g.bggId);
              if (opts?.played) logPlay(g.bggId, g.title);
            }}
          />

          {startedOver && !rolling && (
            <Text style={{ color: c.textMuted, fontSize: 12, textAlign: 'center', marginBottom: 8 }}>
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
              <View>
                <ResultCard
                  game={result}
                  playerCount={playerCount}
                  addOn={addOn}
                  onPress={() => router.push(`/game/${result.bggId}`)}
                />
                {/* A sibling, not inside the card, so a screen reader reaches it. */}
                <ShareGameButton name={result.title} id={result.bggId} style={{ position: 'absolute', top: 6, right: 6 }} />
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 4 }}>
                {daysSincePlayed(plays, result.bggId, Date.now()) === 0 ? (
                  <Text style={{ color: c.textMuted, fontSize: 13, paddingVertical: 10, paddingHorizontal: 16 }}>Played today ✓</Text>
                ) : (
                  <TouchableOpacity
                    onPress={() => logPlay(result.bggId, result.title)}
                    accessibilityRole="button"
                    accessibilityHint="Logs a play of this game on this phone"
                    hitSlop={8}
                    style={{ paddingVertical: 10, paddingHorizontal: 16 }}
                  >
                    <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>We played this</Text>
                  </TouchableOpacity>
                )}
                {pool.length > 1 && (
                  <TouchableOpacity
                    onPress={() => handleRoll(true)}
                    accessibilityRole="button"
                    accessibilityHint="Rolls a different game"
                    hitSlop={8}
                    style={{ paddingVertical: 10, paddingHorizontal: 16 }}
                  >
                    <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Not this one</Text>
                  </TouchableOpacity>
                )}
              </View>
            </Animated.View>
          )}
        </View>
      </ScrollView>
      <PlayUndoBar />
    </SafeAreaView>
  );
}

function ResultCard({
  game,
  playerCount,
  addOn,
  onPress,
}: {
  game: GameEntry;
  playerCount: number | null;
  addOn: string | null;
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
          <Heading style={{ color: c.textPrimary, fontSize: 15, marginBottom: 2, paddingRight: 28 }} numberOfLines={2}>
            {game.title}
          </Heading>
          {game.yearPublished > 0 && (
            <Text style={{ color: c.textMuted, fontSize: 12, marginBottom: 6 }}>({game.yearPublished})</Text>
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
              fontSize: 12, fontWeight: '600', marginTop: 6,
            }}
          >
            {playerCountFitLabel(fit, playerCount)}
          </Text>
        )}

        {addOn && (
          <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 6 }} numberOfLines={1}>
            Add {addOn}?
          </Text>
        )}

        <Text style={{ color: c.link, fontSize: 12, fontWeight: '600', marginTop: 6 }}>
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

