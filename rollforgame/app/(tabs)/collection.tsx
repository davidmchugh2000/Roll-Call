import { useState, useMemo, useEffect } from 'react';
import { formatPrefTime } from '@/components/GamePrefsSheet';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Alert,
  Image,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { complexityLabel, ownRating } from '@/services/xmlParser';
import { formatPlayers } from '@/services/catalogDetails';
import { ownedBaseIds } from '@/services/expansions';
import { thumbUri } from '@/services/expansionThumbs';
import { buildGameIndex, searchGames, sortTitle } from '@/services/search';
import { byNotPlayedLately, daysAgoText, daysBetween, type PlayLog } from '@/services/plays';
import { effectiveWeight } from '@/services/rollFilter';
import { subscribeDataEpoch } from '@/services/dataEpoch';
import { usePlaysStore } from '@/stores/playsStore';
import type { GameEntry, GamePref, ComplexityLabel } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { EmptyState } from '@/components/EmptyState';
import { Heading, controlShape, primaryButtonShape, readableColumn } from '@/components/Themed';
import { Chip } from '@/components/Chip';
import { ClearTextButton, CLEAR_TEXT_ROOM } from '@/components/ClearTextButton';
import { IconButton, TEXT_LINK_HIT_SLOP } from '@/components/IconButton';
import { FilterButton } from '@/components/FilterButton';
import { CollectionFilterSheet } from '@/components/CollectionFilterSheet';
import { NO_COLLECTION_FILTERS, collectionFilterCount, filterCollection, type CollectionSort } from '@/services/collectionView';
import { Toggle } from '@/components/Toggle';
import { CollectionWorthLine } from '@/components/CollectionWorthLine';
import { DiceIcon } from '@/components/DiceIcon';

const UNKNOWN_WEIGHT_LAST = 99;

/** "never played" / "played 12 days ago", shown on rows while sorting by "Not played lately". */
function playedNote(plays: PlayLog, id: string, now: number): string {
  const last = plays[id]?.last;
  return last ? `played ${daysAgoText(daysBetween(last, now))}` : 'never played';
}

const byTitle = (a: GameEntry, b: GameEntry) => sortTitle(a.title).localeCompare(sortTitle(b.title));

export default function CollectionScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const bggUsername = useSettingsStore((s) => s.bggUsername);
  const showWorth = useSettingsStore((s) => s.showCollectionWorth);
  const showWishlist = useSettingsStore((s) => s.showWishlist);
  const games = useCollectionStore((s) => s.games);
  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const toggleGame = useCollectionStore((s) => s.toggleGame);
  const setEnabledForAll = useCollectionStore((s) => s.setEnabledForAll);
  const addCustomGame = useCollectionStore((s) => s.addCustomGame);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const plays = usePlaysStore((s) => s.plays);

  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<CollectionSort>('name');
  // Not saved: every app start shows the whole collection.
  const [filters, setFilters] = useState(NO_COLLECTION_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const notRecommendedThreshold = useSettingsStore((s) => s.notRecommendedThreshold);
  const filterCount = collectionFilterCount(filters);
  const [showAddModal, setShowAddModal] = useState(false);

  // Another collection, or "Delete all my data": nothing of the last one stays hidden behind its filters.
  useEffect(() => {
    const startOver = () => {
      setSearch('');
      setFilters(NO_COLLECTION_FILTERS);
      setFiltersOpen(false);
    };
    startOver();
    return subscribeDataEpoch(startOver);
  }, [bggUsername]);

  const searchIndex = useMemo(() => buildGameIndex(games), [games]);

  // The games that pass the filters; the search narrows them further.
  const fitting = useMemo(
    () => new Set(filterCollection(games, gamePrefs, filters, notRecommendedThreshold).map((g) => g.bggId)),
    [games, gamePrefs, filters, notRecommendedThreshold]
  );

  const grouped = useMemo(() => {
    const matched = new Set(searchGames(games, search, searchIndex).map((g) => g.bggId));
    const baseOf = ownedBaseIds(games);
    const expansionMap = new Map<string, GameEntry[]>();

    games.forEach((exp) => {
      const pid = baseOf.get(exp.bggId);
      // A game found only through its expansions shows just the ones that match.
      if (!pid || !(matched.has(pid) || matched.has(exp.bggId))) return;
      if (!expansionMap.has(pid)) expansionMap.set(pid, []);
      expansionMap.get(pid)!.push(exp);
    });
    // Expansions go with their base game: the filters look at the base game only.
    const baseGames = games.filter(
      (g) => !g.isExpansion && fitting.has(g.bggId) && (matched.has(g.bggId) || expansionMap.has(g.bggId))
    );

    // In title order first; the sorts below keep it among equals.
    const sorted = [...baseGames].sort(byTitle).sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return 0;
        case 'complexity':
          // By weight (your own rating first), lightest first; unknown weights last.
          return (
            (effectiveWeight(a, gamePrefs[a.bggId]) || UNKNOWN_WEIGHT_LAST) -
              (effectiveWeight(b, gamePrefs[b.bggId]) || UNKNOWN_WEIGHT_LAST) ||
            a.title.localeCompare(b.title)
          );
        case 'players':
          return b.maxPlayers - a.maxPlayers;
        case 'time':
          return (a.maxPlaytime || 999) - (b.maxPlaytime || 999);
        case 'played':
          // byNotPlayedLately below does this one.
          return 0;
        case 'rated':
          // Highest first; games you haven't rated last.
          return (b.userRating ?? 0) - (a.userRating ?? 0);
        default:
          return 0;
      }
    });
    const ordered = sortKey === 'played' ? byNotPlayedLately(sorted, (g) => g.bggId, plays) : sorted;

    return ordered.map((base) => ({
      base,
      expansions: expansionMap.get(base.bggId) ?? [],
      foundByExpansion: !matched.has(base.bggId),
    }));
  }, [games, search, searchIndex, fitting, sortKey, plays, gamePrefs]);

  // Expansions whose base game isn't in the collection, listed at the end.
  const otherExpansions = useMemo(() => {
    const baseOf = ownedBaseIds(games);
    const others = games.filter((g) => g.isExpansion && !baseOf.has(g.bggId));
    if (others.length === 0) return others;
    const matched = new Set(searchGames(games, search, searchIndex).map((g) => g.bggId));
    // No base game to go by, so these are filtered as they are.
    return others.filter((g) => matched.has(g.bggId) && fitting.has(g.bggId)).sort(byTitle);
  }, [games, search, searchIndex, fitting]);
  const hasRatings = useMemo(() => games.some((g) => !g.isExpansion && !!g.userRating), [games]);
  const mechanisms = useMemo(() => {
    const baseOf = ownedBaseIds(games);
    // Only of games the filter looks at: base games, and expansions listed on their own.
    const looked = games.filter((g) => !g.isExpansion || !baseOf.has(g.bggId));
    return Array.from(new Set(looked.flatMap((g) => g.mechanisms ?? []))).sort();
  }, [games]);

  // Pull to refresh: the spinner shows for a pull, not for background syncs.
  const [pulling, setPulling] = useState(false);
  const handleRefresh = async () => {
    if (!bggUsername) return;
    setPulling(true);
    try {
      await syncCollection(bggUsername, true);
    } finally {
      setPulling(false);
    }
  };

  const ownedCount = games.filter((g) => !g.isExpansion).length;
  const enabledCount = games.filter((g) => !g.isExpansion && g.enabled).length;
  // With a search or filters, "Enable all" acts on the games shown (and their
  // expansions). A base game shown only because an expansion matched is left alone.
  const searching = search.trim().length > 0;
  const narrowed = searching || filterCount > 0;
  const clear = () => {
    setSearch('');
    setFilters(NO_COLLECTION_FILTERS);
  };
  const found = [...grouped.flatMap((g) => (g.foundByExpansion ? g.expansions : [g.base])), ...otherExpansions];
  const shownCount = found.length;
  const shownAllOn = shownCount > 0 && found.every((g) => g.enabled);

  return (
    <SafeAreaView className="flex-1 bg-background">
      {/* Header */}
      <View className="px-4 pt-6 pb-3" style={readableColumn}>
        <View className="flex-row items-center justify-between mb-1">
          <Heading className="text-textPrimary text-2xl">Collection</Heading>
          <View className="flex-row items-center" style={{ gap: 12 }}>
            {showWishlist && !!bggUsername && (
              <IconButton
                accessibilityLabel="Wishlist"
                accessibilityHint="Opens your BGG wishlist"
                onPress={() => router.push('/wishlist')}
                size={28}
              >
                <Ionicons name="gift-outline" size={24} color={theme.colors.primary} />
              </IconButton>
            )}
            <IconButton
              accessibilityLabel="Add a custom game"
              onPress={() => setShowAddModal(true)}
              size={28}
              style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: theme.colors.primary }}
            >
              <Text className="text-onPrimary font-bold text-lg leading-none">+</Text>
            </IconButton>
          </View>
        </View>
        <View className={`flex-row items-center ${showWorth ? 'mb-1' : 'mb-4'}`} style={{ gap: 10 }}>
          <Text className="text-textMuted text-xs" style={{ flexShrink: 1 }}>
            {filterCount > 0
              ? `${grouped.length} of ${ownedCount} ${ownedCount === 1 ? 'game' : 'games'}`
              : `${enabledCount} of ${ownedCount} games active`}
            {fetchStatus === 'loading' && !pulling ? ' · Syncing…' : ''}
          </Text>
          {filterCount > 0 && (
            <TouchableOpacity onPress={clear} hitSlop={TEXT_LINK_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Clear search and filters">
              <Text className="text-link text-xs font-semibold">Clear</Text>
            </TouchableOpacity>
          )}
        </View>
        {showWorth && <CollectionWorthLine />}

        {/* Search bar, with sort and filters behind one button */}
        <View className="flex-row items-center mb-3" style={{ gap: 12 }}>
          <View className="flex-1">
            <TextInput
              className="bg-surface text-textPrimary px-4 py-3 border-border"
              style={[controlShape(theme), CLEAR_TEXT_ROOM]}
              placeholder="Search games…"
              placeholderTextColor={theme.colors.textMuted}
              accessibilityLabel="Search games"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              clearButtonMode="while-editing"
            />
            <ClearTextButton value={search} onClear={() => setSearch('')} label="Clear search" />
          </View>
          {(games.length > 0 || filterCount > 0) && (
            <FilterButton
              count={filterCount}
              onPress={() => {
                Keyboard.dismiss();
                setFiltersOpen(true);
              }}
            />
          )}
        </View>
        <CollectionFilterSheet
          visible={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          sort={sortKey}
          onSort={setSortKey}
          filters={filters}
          onFilters={setFilters}
          shown={grouped.length || otherExpansions.length}
          hasRatings={hasRatings}
          mechanisms={mechanisms}
        />

        {/* All on/off */}
        <View className="flex-row items-center justify-between">
          <Text className="text-textSecondary text-sm">{narrowed ? `Enable ${shownCount} shown` : 'Enable all'}</Text>
          <Toggle
            accessibilityLabel={narrowed ? `Enable ${shownCount} shown games` : 'Enable all games'}
            value={narrowed ? shownAllOn : enabledCount === ownedCount && ownedCount > 0}
            onValueChange={() =>
              narrowed
                ? setEnabledForAll(
                    !shownAllOn,
                    [
                      ...found.map((g) => g.bggId),
                      ...grouped.flatMap((g) => g.expansions.map((e) => e.bggId)),
                    ]
                  )
                : setEnabledForAll(enabledCount < ownedCount)
            }
          />
        </View>
      </View>

      {/* Game list */}
      <FlatList
        data={grouped}
        keyExtractor={(item) => item.base.bggId}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, ...readableColumn }}
        refreshControl={
          bggUsername ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={handleRefresh}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
              progressBackgroundColor={theme.colors.surface}
              accessibilityLabel="Pull to sync your collection"
            />
          ) : undefined
        }
        ListEmptyComponent={
          otherExpansions.length > 0 ? null : filterCount > 0 && ownedCount > 0 ? (
            <EmptyState
              icon="search-outline"
              message={searching ? 'No games match your search and filters.' : 'No games match your filters.'}
              action={{ label: searching ? 'Clear all' : 'Clear filters', onPress: clear }}
            />
          ) : fetchStatus === 'loading' ? null : !bggUsername ? (
            <EmptyState
              icon="library-outline"
              message={`${ownedCount > 0 ? `No games match “${search.trim()}”.` : 'No games yet.'} Search for the ones you own and add them, or add your BGG username in Settings to load them all.`}
              action={{ label: 'Find games to add', onPress: () => router.push('/search') }}
              secondAction={{ label: 'Go to Settings', onPress: () => router.push('/settings') }}
            />
          ) : searching ? (
            <EmptyState
              icon="search-outline"
              message={`No games match “${search.trim()}”.`}
              action={{ label: 'Clear search', onPress: () => setSearch('') }}
            />
          ) : (
            <EmptyState
              icon="library-outline"
              message="No games yet. Pull down to sync your BGG collection, or add games yourself."
              action={{ label: 'Sync now', onPress: handleRefresh, accessibilityLabel: 'Sync your collection now' }}
              secondAction={{ label: 'Find games to add', onPress: () => router.push('/search') }}
            />
          )
        }
        ListFooterComponent={
          otherExpansions.length > 0 ? (
            <View className="mt-3">
              <Text className="text-textMuted text-xs mb-2" accessibilityRole="header">
                Other expansions
              </Text>
              {otherExpansions.map((exp) => (
                <GameRow
                  key={exp.bggId}
                  game={exp}
                  pref={gamePrefs[exp.bggId]}
                  onToggle={toggleGame}
                  onPress={() => router.push(`/game/${exp.bggId}`)}
                  isExpansion
                />
              ))}
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <GameGroup
            base={item.base}
            expansions={item.expansions}
            onToggle={toggleGame}
            onPress={(id) => router.push(`/game/${id}`)}
            getGamePref={(id) => gamePrefs[id]}
            startOpen={item.foundByExpansion}
            note={
              sortKey === 'played'
                ? playedNote(plays, item.base.bggId, Date.now())
                : sortKey === 'rated' && item.base.userRating
                  ? `you: ${ownRating(item.base.userRating)}`
                  : undefined
            }
          />
        )}
      />

      {/* Add custom game modal */}
      <AddCustomGameModal
        visible={showAddModal}
        onClose={() => setShowAddModal(false)}
        onAdd={(game) => {
          addCustomGame(game);
          setShowAddModal(false);
        }}
      />
    </SafeAreaView>
  );
}

const COMPLEXITY_OPTIONS: { label: string; weight: number }[] = [
  { label: 'Unknown', weight: 0 },
  { label: 'Light', weight: 1.5 },
  { label: 'Medium Light', weight: 2.25 },
  { label: 'Medium', weight: 2.8 },
  { label: 'Medium Heavy', weight: 3.5 },
  { label: 'Heavy', weight: 4.2 },
];

function AddCustomGameModal({
  visible,
  onClose,
  onAdd,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (game: GameEntry) => void;
}) {
  const theme = useAppTheme();
  const [title, setTitle] = useState('');
  const [minPlayers, setMinPlayers] = useState('1');
  const [maxPlayers, setMaxPlayers] = useState('4');
  const [minPlaytime, setMinPlaytime] = useState('');
  const [maxPlaytime, setMaxPlaytime] = useState('');
  const [complexityIndex, setComplexityIndex] = useState(0);

  const handleSave = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      Alert.alert('Title required', 'Please enter a game title.');
      return;
    }
    const minP = Math.max(1, parseInt(minPlayers, 10) || 1);
    const maxP = Math.max(minP, parseInt(maxPlayers, 10) || minP);
    const minT = parseInt(minPlaytime, 10) || 0;
    const maxT = Math.max(minT, parseInt(maxPlaytime, 10) || minT);
    const weight = COMPLEXITY_OPTIONS[complexityIndex].weight;
    const label: ComplexityLabel = weight > 0 ? complexityLabel(weight) : 'Light';

    const game: GameEntry = {
      bggId: `custom-${Date.now()}`,
      title: trimmed,
      thumbnail: '',
      image: '',
      minPlayers: minP,
      maxPlayers: maxP,
      minPlaytime: minT,
      maxPlaytime: maxT,
      averageWeight: weight,
      complexityLabel: label,
      playerPollData: [],
      yearPublished: 0,
      description: '',
      isExpansion: false,
      expansionIds: [],
      mechanisms: [],
      enabled: true,
      source: 'custom',
    };
    onAdd(game);
    // Reset form
    setTitle('');
    setMinPlayers('1');
    setMaxPlayers('4');
    setMinPlaytime('');
    setMaxPlaytime('');
    setComplexityIndex(0);
  };

  const handleClose = () => {
    setTitle('');
    setMinPlayers('1');
    setMaxPlayers('4');
    setMinPlaytime('');
    setMaxPlaytime('');
    setComplexityIndex(0);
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
        <KeyboardAvoidingView
          behavior="padding"
          style={{ flex: 1 }}
        >
          <ScrollView contentContainerStyle={{ paddingBottom: 40, ...readableColumn }} keyboardShouldPersistTaps="handled">
            <View className="px-4 pt-4 pb-3 flex-row items-center justify-between">
              <Text className="text-textPrimary text-xl font-bold">Add custom game</Text>
              <TouchableOpacity onPress={handleClose} hitSlop={12} accessibilityRole="button">
                <Text className="text-textMuted text-sm font-semibold">Cancel</Text>
              </TouchableOpacity>
            </View>

            <View className="px-4">
              {/* Title */}
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">Title</Text>
              <TextInput
                className="bg-surface text-textPrimary px-4 py-3 border-border mb-4"
                style={controlShape(theme)}
                placeholder="Game title"
                placeholderTextColor={theme.colors.textMuted}
                value={title}
                onChangeText={setTitle}
                autoFocus
              />

              {/* Players */}
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">Players</Text>
              <View className="flex-row mb-4" style={{ gap: 12 }}>
                <View className="flex-1">
                  <Text className="text-textSecondary text-xs mb-1">Min</Text>
                  <TextInput
                    className="bg-surface text-textPrimary px-4 py-3 border-border"
                    style={controlShape(theme)}
                    placeholder="1"
                    placeholderTextColor={theme.colors.textMuted}
                    value={minPlayers}
                    onChangeText={setMinPlayers}
                    keyboardType="number-pad"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-textSecondary text-xs mb-1">Max</Text>
                  <TextInput
                    className="bg-surface text-textPrimary px-4 py-3 border-border"
                    style={controlShape(theme)}
                    placeholder="4"
                    placeholderTextColor={theme.colors.textMuted}
                    value={maxPlayers}
                    onChangeText={setMaxPlayers}
                    keyboardType="number-pad"
                  />
                </View>
              </View>

              {/* Playtime */}
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">Playtime (min)</Text>
              <View className="flex-row mb-4" style={{ gap: 12 }}>
                <View className="flex-1">
                  <Text className="text-textSecondary text-xs mb-1">Min</Text>
                  <TextInput
                    className="bg-surface text-textPrimary px-4 py-3 border-border"
                    style={controlShape(theme)}
                    placeholder="30"
                    placeholderTextColor={theme.colors.textMuted}
                    value={minPlaytime}
                    onChangeText={setMinPlaytime}
                    keyboardType="number-pad"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-textSecondary text-xs mb-1">Max</Text>
                  <TextInput
                    className="bg-surface text-textPrimary px-4 py-3 border-border"
                    style={controlShape(theme)}
                    placeholder="60"
                    placeholderTextColor={theme.colors.textMuted}
                    value={maxPlaytime}
                    onChangeText={setMaxPlaytime}
                    keyboardType="number-pad"
                  />
                </View>
              </View>

              {/* Complexity */}
              <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-1.5">Complexity</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
                {COMPLEXITY_OPTIONS.map((opt, i) => (
                  <Chip
                    key={opt.label}
                    role="radio"
                    label={opt.label}
                    selected={complexityIndex === i}
                    accessibilityLabel={`${opt.label} complexity`}
                    onPress={() => setComplexityIndex(i)}
                  />
                ))}
              </View>

              <TouchableOpacity
                className="bg-primary py-4 items-center"
                style={primaryButtonShape(theme)}
                onPress={handleSave}
                accessibilityRole="button"
              >
                <Text className="text-onPrimary font-bold text-base">Add to collection</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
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
  startOpen = false,
  note,
}: {
  base: GameEntry;
  expansions: GameEntry[];
  onToggle: (id: string) => void;
  onPress: (id: string) => void;
  getGamePref: (id: string) => GamePref | undefined;
  /** Show the expansions until the person closes them (a search found one). */
  startOpen?: boolean;
  note?: string;
}) {
  const [opened, setOpened] = useState<boolean | null>(null);
  const expanded = opened ?? startOpen;

  return (
    <View className="mb-2">
      <GameRow
        game={base}
        pref={getGamePref(base.bggId)}
        onToggle={onToggle}
        onPress={() => onPress(base.bggId)}
        onExpandPress={expansions.length > 0 ? () => setOpened(!expanded) : undefined}
        expansionCount={expansions.length}
        expansionsOpen={expanded}
        note={note}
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
  note,
}: {
  game: GameEntry;
  pref?: GamePref;
  onToggle: (id: string) => void;
  onPress: () => void;
  onExpandPress?: () => void;
  expansionCount?: number;
  expansionsOpen?: boolean;
  isExpansion?: boolean;
  note?: string;
}) {
  const theme = useAppTheme();
  const uri = thumbUri(game.thumbnail);
  const prefCounts = pref?.preferredPlayerCounts ??
    (pref?.preferredPlayerCount != null ? [pref.preferredPlayerCount] : null);
  const hasPref = prefCounts != null || pref?.preferredPlaytime != null || pref?.manualWeight != null;

  return (
    <View
      style={{
        backgroundColor: theme.colors.surface,
        ...controlShape(theme),
        marginBottom: 4,
        flexDirection: 'row',
        alignItems: 'center',
        borderColor: theme.colors.border,
        overflow: 'hidden',
        opacity: game.enabled ? 1 : 0.5,
      }}
    >
      {/* Tappable area — thumbnail + info */}
      <TouchableOpacity
        onPress={onPress}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityHint="Opens the game page"
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: 64, height: 64 }} resizeMode="cover" />
        ) : (
          <View style={{ width: 64, height: 64, backgroundColor: theme.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <DiceIcon size={28} color={theme.colors.textMuted} />
          </View>
        )}

        <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 10 }}>
          <Text className="text-textPrimary font-semibold" numberOfLines={1}>
            {game.title}
          </Text>
          <Text className="text-textMuted text-xs" style={{ marginTop: 2 }}>
            {prefCounts && prefCounts.length > 0
              ? `★ ${prefCounts.join(', ')} ${prefCounts.length === 1 && prefCounts[0] === 1 ? 'player' : 'players'}`
              : formatPlayers(game.minPlayers, game.maxPlayers)}
            {pref?.preferredPlaytime != null ? ` · ★${formatPrefTime(pref.preferredPlaytime).replace(' ', '')}` : ''}
            {pref?.manualWeight != null ? ` · w${pref.manualWeight.toFixed(1)}` : ''}
            {isExpansion ? ' · Expansion' : ''}
            {game.source === 'custom' ? ' · Custom' : ''}
            {note ? ` · ${note}` : ''}
          </Text>
          {expansionCount > 0 && (
            <TouchableOpacity
              onPress={onExpandPress}
              style={{ marginTop: 3 }}
              hitSlop={{ top: 10, bottom: 10, left: 0, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={`${expansionCount} expansion${expansionCount > 1 ? 's' : ''}`}
              accessibilityState={{ expanded: expansionsOpen }}
            >
              <Text className="text-link text-xs">
                {expansionCount} expansion{expansionCount > 1 ? 's' : ''} {expansionsOpen ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Prefs indicator dot */}
        {hasPref && (
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.primary, marginRight: 8 }} />
        )}
      </TouchableOpacity>

      {/* Toggle — stays outside touchable */}
      <View style={{ paddingRight: 12 }}>
        <Toggle
          accessibilityLabel={`Include ${game.title} in rolls`}
          value={game.enabled}
          onValueChange={() => onToggle(game.bggId)}
        />
      </View>
    </View>
  );
}
