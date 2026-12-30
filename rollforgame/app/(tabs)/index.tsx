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
  Modal,
  TextInput,
  FlatList,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useReduceMotion } from '@/theme/useReduceMotion';
import { useRouter } from 'expo-router';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { dataEpoch, isCurrentEpoch, subscribeDataEpoch } from '@/services/dataEpoch';
import { EMPTY_SESSION, nextPick, type RollSession } from '@/services/rollPick';
import {
  PLAYER_CHIPS,
  playerChipActive,
  playerChipLabel,
  playerChipSpoken,
  playerCountForPeople,
  playerCountMeansAtLeast,
  suggestExpansion,
} from '@/services/rollFilter';
import type { GameEntry, ComplexityLabel } from '@/types/bgg';
import { useBringIntoView } from '@/hooks/useBringIntoView';
import { useRollPool } from '@/hooks/useRollPool';
import { LARGE_ART_MIN, RollResultCard } from '@/components/RollResultCard';
import { RollFilterSummary, rollFilterSummary } from '@/components/RollFilterSummary';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { Heading, cardShape, controlShape, primaryButtonShape, readableColumn } from '@/components/Themed';
import { Chip } from '@/components/Chip';
import { ClearTextButton, CLEAR_TEXT_ROOM } from '@/components/ClearTextButton';
import { IconButton, TEXT_LINK_HIT_SLOP } from '@/components/IconButton';
import { TimeRangeSlider } from '@/components/TimeRangeSlider';
import { FirstSyncProgress, InlineSetup } from '@/components/Onboarding';
import { Roll3Sheet } from '@/components/Roll3Sheet';
import { ShareGameButton } from '@/components/ShareGameButton';
import { PlayUndoBar } from '@/components/PlayUndoBar';
import { usePlaysStore } from '@/stores/playsStore';
import { daysSincePlayed } from '@/services/plays';
import { ratingsOf, rollStyleCaption, rollWeight } from '@/services/rollStyle';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { DiceIcon } from '@/components/DiceIcon';

const ALL_COMPLEXITY_LABELS: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

/** Dice spin before the reveal, then the card settles in (about 600 ms in all). */
const DICE_MS = 450;
const REVEAL_MS = 150;

function revealHaptic() {
  if (Platform.OS === 'web') return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

/** A screen reader wouldn't notice the card appearing. */
function announceRolled(title: string) {
  AccessibilityInfo.announceForAccessibility?.(`Rolled ${title}`);
}

export default function RollScreen() {
  const theme = useAppTheme();
  const c = theme.colors;
  const router = useRouter();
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
  const bringBackPollLeftOut = useFilterStore((s) => s.bringBackPollLeftOut);
  const togglePlaying = useFilterStore((s) => s.togglePlaying);
  const toggleComplexityLabel = useFilterStore((s) => s.toggleComplexityLabel);
  const setAllComplexity = useFilterStore((s) => s.setAllComplexity);
  const setMinTime = useFilterStore((s) => s.setMinTime);
  const setMaxTime = useFilterStore((s) => s.setMaxTime);
  const setIncludeExpansions = useFilterStore((s) => s.setIncludeExpansions);
  const toggleMechanism = useFilterStore((s) => s.toggleMechanism);
  const clearMechanismFilter = useFilterStore((s) => s.clearMechanismFilter);
  const resetFilters = useFilterStore((s) => s.resetFilters);
  const clearFilters = useFilterStore((s) => s.clearFilters);
  const hasFiltersToClear = useFilterStore((s) => s.hasFiltersToClear());
  const games = useCollectionStore((s) => s.games);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const friends = useFriendsStore((s) => s.friends);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const errorMessage = useCollectionStore((s) => s.errorMessage);
  const noSuchUser = useCollectionStore((s) => s.noSuchUser);
  const dropSyncs = useCollectionStore((s) => s.dropSyncs);
  const syncProgress = useCollectionStore((s) => s.syncProgress);
  const plays = usePlaysStore((s) => s.plays);
  const logPlay = usePlaysStore((s) => s.logPlay);
  const rollStyle = useSettingsStore((s) => s.rollStyle);
  const rollHistory = useRollHistoryStore((s) => s.history);
  const noteRoll = useRollHistoryStore((s) => s.noteRoll);

  const [result, setResult] = useState<GameEntry | null>(null);
  const [rolling, setRolling] = useState(false);
  // "Change" opened the filters over a rolled game; the next roll folds them again.
  const [filtersOpen, setFiltersOpen] = useState(false);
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
  // "Delete all my data": forget the rolled game, add-on and session (the
  // vetoed / already-shown lists live in the session) and stop a roll in flight.
  useEffect(
    () =>
      subscribeDataEpoch(() => {
        anim.current?.stop();
        anim.current = null;
        spin.stopAnimation();
        reveal.setValue(1);
        rollingRef.current = false;
        session.current = EMPTY_SESSION;
        setResult(null);
        setAddOn(null);
        setRolling(false);
        setFiltersOpen(false);
        setStartedOver(false);
        setSetup('idle');
        setMechSearch('');
        setShowMechModal(false);
        setShowRoll3(false);
      }),
    [spin, reveal]
  );
  const [showMechModal, setShowMechModal] = useState(false);
  const [showRoll3, setShowRoll3] = useState(false);
  // How many voted for the game on screen, for its "Best with N"; the Players filter once that changes.
  const [votedCount, setVotedCount] = useState<number | null>(null);
  useEffect(() => setVotedCount(null), [playerCount]);
  const getSession = useCallback(() => session.current, []);
  const setSession = useCallback((s: RollSession) => {
    session.current = s;
  }, []);
  const [mechSearch, setMechSearch] = useState('');
  const [errorDismissed, setErrorDismissed] = useState(false);
  // First run: 'started' after Go, 'syncing' once the sync is under way;
  // when it succeeds the screen rolls once by itself.
  const [setup, setSetup] = useState<'idle' | 'started' | 'syncing'>('idle');
  const { bringIntoView, scrollProps, blockProps } = useBringIntoView(reduceMotion);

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

  // The games a roll picks from (who's playing, minus removed friends, and
  // the filters); also drives the count on the Roll button.
  const { pool, poolFor, hasAnyGames, leftOutByPoll, who, playerGames } = useRollPool();
  // Several people ticked while Players is on Any: offer to roll for that many.
  const headcount = playerCountForPeople(who) ?? 1;
  const offerHeadcount = playerCount === null && headcount > 1;
  // Roll style (Settings › Roll Settings): weights for the pick, none for Pure random.
  const myRatings = useMemo(() => ratingsOf(games), [games]);
  const weight = useMemo(
    () => rollWeight(rollStyle, { plays, myRatings, history: rollHistory, now: Date.now() }),
    [rollStyle, plays, myRatings, rollHistory]
  );
  const styleCaption = rollStyleCaption(rollStyle);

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
      setFiltersOpen(false);

      const land = () => {
        setResult(next.pick);
        setVotedCount(null);
        setAddOn(next.pick ? suggestExpansion(next.pick, playerGames) : null);
        if (next.pick) noteRoll(next.pick.bggId);
        rollingRef.current = false;
        setRolling(false);
        revealHaptic();
        if (next.pick) announceRolled(next.pick.title);
        bringIntoView();
      };
      if (reduceMotion) {
        reveal.setValue(1);
        land();
        return;
      }
      const rollEpoch = dataEpoch();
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
        if (!mounted.current || !isCurrentEpoch(rollEpoch)) return;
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
    [pool, result, playerGames, reduceMotion, spin, reveal, weight, noteRoll, bringIntoView]
  );

  // First run: follow the sync started from the inline setup, then land on a roll.
  useEffect(() => {
    if (setup === 'started' && fetchStatus === 'loading') setSetup('syncing');
    else if (setup === 'syncing' && fetchStatus === 'error') setSetup('idle');
    else if (setup === 'syncing' && fetchStatus === 'success') {
      setSetup('idle');
      if (pool.length > 0) handleRoll();
    }
  }, [setup, fetchStatus, pool.length, handleRoll]);

  const startSetup = useCallback(
    (username: string) => {
      setSetup('started');
      setBggUsername(username);
      syncCollection(username, true);
    },
    [setBggUsername, syncCollection]
  );

  // Nothing to roll and no username yet: ask for it right here. Games added
  // by hand, or friends' games, roll without one.
  if (!bggUsername && !hasAnyGames) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <InlineSetup onSubmit={startSetup} onAddYourself={() => router.push('/search')} />
      </SafeAreaView>
    );
  }

  const changeUsernameLink = (
    <TouchableOpacity
      className="py-3 mt-2"
      hitSlop={8}
      onPress={() => {
        // The old username's sync must not land after this.
        dropSyncs(bggUsername);
        setSetup('idle');
        setBggUsername('');
      }}
      accessibilityRole="button"
    >
      <Text className="text-link text-sm">Change username</Text>
    </TouchableOpacity>
  );

  // The first sync is running and nothing is saved yet.
  if (games.length === 0 && (fetchStatus === 'loading' || setup === 'started')) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <FirstSyncProgress progress={syncProgress} username={bggUsername} />
        {changeUsernameLink}
      </SafeAreaView>
    );
  }

  // BGG fetch failed and there is nothing saved to roll from
  if (fetchStatus === 'error' && !hasAnyGames) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <Text className="text-textPrimary text-lg font-semibold mb-2">Couldn't load collection</Text>
        <Text className="text-textSecondary text-sm text-center mb-2">{errorMessage}</Text>
        {/* Asking again won't help a username BGG doesn't know. */}
        {!noSuchUser && (
          <TouchableOpacity
            className="bg-surface border-border px-6 py-3 mt-2"
            style={[controlShape(theme), { minHeight: 44, justifyContent: 'center' }]}
            onPress={() => syncCollection(bggUsername, true)}
            accessibilityRole="button"
          >
            <Text className="text-link font-semibold">Retry</Text>
          </TouchableOpacity>
        )}
        {changeUsernameLink}
      </SafeAreaView>
    );
  }

  // Nothing matches: the Roll button clears the filters instead, if any are set.
  const offerClear = pool.length === 0 && hasAnyGames && hasFiltersToClear;

  // A rolled game takes over the screen: the filters fold into one line until "Change".
  const folded = (rolling || !!result) && !filtersOpen;
  const summary = rollFilterSummary({
    who, playerCount, playerCountAtLeast: playerCountMeansAtLeast(playerCount, playerCountManual),
    minTime, maxTime, complexityLabels, includeExpansions, mechanismFilter,
  });

  // "We played this" and "Not this one": buttons under the large card, links under the small one.
  const actionStyle: ViewStyle = folded
    ? { flexGrow: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10 }
    : { paddingVertical: 10, paddingHorizontal: 16 };
  const linkText = { color: c.link, fontSize: 13, fontWeight: '600' } as const;

  // Under the filters, or under the rolled game once they are folded.
  const rollControls = (
    <>
      {/* Roll button: shows how many games match; when none do, it clears the filters. Quieter under a rolled game. */}
      <TouchableOpacity
        className={`${folded ? 'py-3' : 'py-4'} items-center mb-3`}
        style={
          pool.length > 0 && !folded
            ? [{ backgroundColor: c.primary }, primaryButtonShape(theme)]
            : [controlShape(theme), { backgroundColor: c.surface, borderColor: c.border }]
        }
        onPress={offerClear ? clearFilters : () => handleRoll()}
        disabled={rolling || (pool.length === 0 && !offerClear)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={
          pool.length > 0
            ? `${result || rolling ? 'Roll again' : 'Roll'}, ${pool.length} ${pool.length === 1 ? 'game' : 'games'}`
            : offerClear ? 'No matches. Clear filters' : 'No games to roll yet'
        }
        accessibilityHint={offerClear ? "Keeps who's playing" : undefined}
        accessibilityState={{ disabled: rolling || (pool.length === 0 && !offerClear), busy: rolling }}
      >
        {pool.length > 0 && folded ? (
          <Text className="text-textPrimary text-base font-semibold">
            {`Roll again · ${pool.length} ${pool.length === 1 ? 'game' : 'games'}`}
          </Text>
        ) : pool.length > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 }}>
            <DiceIcon size={24} color={c.onPrimary} />
            <Text className="text-onPrimary text-xl font-bold" style={{ flexShrink: 1 }}>
              {`${result ? 'Roll again' : 'Roll'} · ${pool.length} ${pool.length === 1 ? 'game' : 'games'}`}
            </Text>
          </View>
        ) : (
          <Text className={`${offerClear ? 'text-link' : 'text-textSecondary'} text-base font-semibold`}>
            {offerClear ? 'No matches. Clear filters' : 'No games to roll yet'}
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
      {pool.length >= 2 && (
        <TouchableOpacity
          onPress={() => setShowRoll3(true)}
          disabled={rolling}
          accessibilityRole="button"
          accessibilityLabel="Roll 3 and vote"
          accessibilityHint="Rolls three games for everyone to vote on, passing the phone around"
          hitSlop={8}
          style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 16, marginTop: -4, marginBottom: 6 }}
        >
          <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Roll 3 and vote</Text>
        </TouchableOpacity>
      )}

      {startedOver && !rolling && (
        <Text style={{ color: c.textMuted, fontSize: 12, textAlign: 'center', marginBottom: 8 }}>
          Seen everything, starting over
        </Text>
      )}
    </>
  );

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        {...scrollProps}
        contentContainerStyle={{ flexGrow: 1 }}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-1 px-4 pt-3 pb-4" style={readableColumn}>
          {/* Header */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Heading className="text-textPrimary text-2xl mb-0.5">Roll For Game</Heading>
            {hasActiveFilters && !folded && (
              <TouchableOpacity onPress={resetFilters} hitSlop={TEXT_LINK_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Reset filters">
                <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Reset</Text>
              </TouchableOpacity>
            )}
          </View>
          {folded ? (
            <View style={{ height: 8 }} />
          ) : (
            <Text className="text-textSecondary text-xs mb-4">
              {fetchStatus === 'loading' ? 'Syncing collection…' : 'Pick a game for tonight'}
            </Text>
          )}

          {/* Sync failed: keep rolling from saved games, say so quietly */}
          {fetchStatus === 'error' && !!bggUsername && !errorDismissed && (
            <View
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 12,
                backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border,
                paddingHorizontal: 12, paddingVertical: 8, marginBottom: 12,
              }}
            >
              <Text style={{ flex: 1, color: c.textSecondary, fontSize: 12 }}>
                {noSuchUser && errorMessage ? errorMessage : "Couldn't sync with BGG. Rolling from your saved games."}
              </Text>
              <TouchableOpacity
                onPress={() => syncCollection(bggUsername, true)}
                hitSlop={TEXT_LINK_HIT_SLOP}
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

          {folded ? (
            <RollFilterSummary text={summary} onChange={() => setFiltersOpen(true)} disabled={rolling} />
          ) : (
            <>
              {/* Who's playing (Game Night): whose games are rolled; Players stays as set */}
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
              {offerHeadcount && (
                <TouchableOpacity
                  onPress={() => setPlayerCount(headcount)}
                  // Less above than below, so it doesn't cover the chips.
                  hitSlop={{ ...TEXT_LINK_HIT_SLOP, top: 8 }}
                  accessibilityRole="button"
                  accessibilityHint="Sets Players to this number"
                  style={{ alignSelf: 'flex-start', marginTop: -4, marginBottom: 12 }}
                >
                  <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>
                    {`${headcount} playing. Only games for ${headcount}?`}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Games the BGG poll says to skip at this count */}
              {leftOutByPoll > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, marginTop: -4, marginBottom: 12 }}>
                  <Text style={{ color: c.textMuted, fontSize: 13 }}>
                    {`${leftOutByPoll} left out: not great with ${playerCount}`}
                  </Text>
                  <TouchableOpacity
                    onPress={bringBackPollLeftOut}
                    // Less above than below, so it doesn't cover the chips.
                    hitSlop={{ ...TEXT_LINK_HIT_SLOP, top: 8 }}
                    accessibilityRole="button"
                    accessibilityHint="Rolls them too, until you change the number of players"
                  >
                    <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Bring back</Text>
                  </TouchableOpacity>
                </View>
              )}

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
            </>
          )}

          {allMechanisms.length > 0 && (
            <>
              <Modal
                visible={showMechModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowMechModal(false)}
              >
                {/* Android draws a sheet under the status and navigation bars; an iPhone sheet starts below them. */}
                <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={Platform.OS === 'android' ? ['top', 'bottom'] : []}>
                  {/* Header */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: c.border, ...readableColumn }}>
                    <TouchableOpacity
                      onPress={clearMechanismFilter}
                      hitSlop={TEXT_LINK_HIT_SLOP}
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
                  <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: c.border, ...readableColumn }}>
                    <TextInput
                      value={mechSearch}
                      onChangeText={setMechSearch}
                      placeholder="Search mechanisms…"
                      placeholderTextColor={c.textMuted}
                      style={{ backgroundColor: c.surface, color: c.textPrimary, ...controlShape(theme), paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, borderColor: c.border, ...CLEAR_TEXT_ROOM }}
                      autoCorrect={false}
                      spellCheck={false}
                      autoComplete="off"
                      autoCapitalize="none"
                      clearButtonMode="while-editing"
                    />
                    <ClearTextButton value={mechSearch} onClear={() => setMechSearch('')} label="Clear mechanism search" right={12} />
                  </View>

                  {/* List */}
                  <FlatList
                    data={allMechanisms.filter((m) => m.toLowerCase().includes(mechSearch.toLowerCase()))}
                    keyExtractor={(item) => item}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={readableColumn}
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
                </SafeAreaView>
              </Modal>
            </>
          )}

          {!folded && rollControls}
          <Roll3Sheet
            visible={showRoll3}
            poolFor={poolFor}
            getSession={getSession}
            onSession={setSession}
            playerCount={playerCount}
            weight={weight}
            onClose={() => setShowRoll3(false)}
            onChoose={(g, opts) => {
              setShowRoll3(false);
              setStartedOver(false);
              setFiltersOpen(false);
              setResult(g);
              setVotedCount(opts.players);
              setAddOn(suggestExpansion(g, playerGames));
              reveal.setValue(1);
              noteRoll(g.bggId);
              // Logging a play announces the game itself.
              if (opts.played) logPlay(g.bggId, g.title);
              else announceRolled(g.title);
              bringIntoView();
            }}
          />

          {/* Dice tumble while rolling (skipped with Reduce Motion) */}
          {rolling && (
            <View style={{ flexGrow: 1, minHeight: LARGE_ART_MIN, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Rolling">
              <Animated.View
                style={{
                  transform: [
                    { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '720deg'] }) },
                    { scale: spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.8, 1.2, 1] }) },
                  ],
                }}
              >
                <DiceIcon size={80} color={c.primary} />
              </Animated.View>
            </View>
          )}

          {/* Result card: as large as the screen allows, or a small one under the open filters */}
          {result && !rolling && (
            <Animated.View
              {...blockProps}
              style={{
                flexGrow: folded ? 1 : 0,
                opacity: reveal,
                transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) }],
              }}
            >
              <View style={{ flexGrow: folded ? 1 : 0 }}>
                <RollResultCard
                  large={folded}
                  game={result}
                  playerCount={votedCount ?? playerCount}
                  addOn={addOn}
                  onPress={() => router.push(`/game/${result.bggId}`)}
                />
                {/* A sibling, not inside the card, so a screen reader reaches it. */}
                <ShareGameButton name={result.title} id={result.bggId} style={{ position: 'absolute', right: 6, ...(folded ? { bottom: 6 } : { top: 6 }) }} />
              </View>
              <View
                style={
                  folded
                    ? { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12, marginBottom: 10 }
                    : { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 4 }
                }
              >
                {daysSincePlayed(plays, result.bggId, Date.now()) === 0 ? (
                  <View style={actionStyle}>
                    <Text style={{ color: c.textMuted, fontSize: folded ? 15 : 13 }}>Played today ✓</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => logPlay(result.bggId, result.title)}
                    accessibilityRole="button"
                    accessibilityHint="Logs a play of this game on this phone"
                    hitSlop={folded ? undefined : 8}
                    style={[actionStyle, folded && primaryButtonShape(theme), folded && { backgroundColor: c.primary }]}
                  >
                    <Text style={folded ? { color: c.onPrimary, fontSize: 16, fontWeight: '700' } : linkText}>We played this</Text>
                  </TouchableOpacity>
                )}
                {pool.some((g) => g.bggId !== result.bggId) && (
                  <TouchableOpacity
                    onPress={() => handleRoll(true)}
                    accessibilityRole="button"
                    accessibilityHint="Rolls a different game"
                    hitSlop={folded ? undefined : 8}
                    style={[actionStyle, folded && controlShape(theme), folded && { backgroundColor: c.surface, borderColor: c.border }]}
                  >
                    <Text style={folded ? { color: c.textPrimary, fontSize: 16, fontWeight: '600' } : linkText}>Not this one</Text>
                  </TouchableOpacity>
                )}
              </View>
            </Animated.View>
          )}
          {folded && rollControls}
        </View>
      </ScrollView>
      <PlayUndoBar />
    </SafeAreaView>
  );
}
