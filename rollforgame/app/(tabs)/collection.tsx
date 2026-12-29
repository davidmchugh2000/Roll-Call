import { useState, useMemo } from 'react';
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
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { complexityLabel } from '@/services/xmlParser';
import { formatPlayers } from '@/services/catalogDetails';
import { thumbUri } from '@/services/expansionThumbs';
import { buildGameIndex, searchGames } from '@/services/search';
import { byNotPlayedLately, daysAgoText, daysBetween, type PlayLog } from '@/services/plays';
import { usePlaysStore } from '@/stores/playsStore';
import type { GameEntry, GamePref, ComplexityLabel } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { EmptyState } from '@/components/EmptyState';
import { Heading, controlShape, primaryButtonShape } from '@/components/Themed';
import { Chip } from '@/components/Chip';
import { IconButton } from '@/components/IconButton';
import { Toggle } from '@/components/Toggle';
import { CollectionWorthLine } from '@/components/CollectionWorthLine';
import { DiceIcon } from '@/components/DiceIcon';

const COMPLEXITY_ORDER = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

type SortKey = 'name' | 'complexity' | 'players' | 'time' | 'played';
const SORT_KEYS: SortKey[] = ['name', 'complexity', 'players', 'time', 'played'];
const SORT_LABELS: Record<SortKey, string> = { name: 'A–Z', complexity: 'Complexity', players: 'Players', time: 'Time', played: 'Not played' };
const SORT_SPOKEN: Record<SortKey, string> = {
  name: 'name',
  complexity: 'weight',
  players: 'players',
  time: 'play time',
  played: 'not played lately',
};

/** "never played" / "played 12 days ago", shown on rows while sorting by "Not played lately". */
function playedNote(plays: PlayLog, id: string, now: number): string {
  const last = plays[id]?.last;
  return last ? `played ${daysAgoText(daysBetween(last, now))}` : 'never played';
}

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
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [showAddModal, setShowAddModal] = useState(false);

  const searchIndex = useMemo(() => buildGameIndex(games), [games]);

  const grouped = useMemo(() => {
    const baseGames = searchGames(games, search, searchIndex).filter((g) => !g.isExpansion);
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
        case 'played':
          // A–Z here; byNotPlayedLately below keeps it among equals.
          return a.title.localeCompare(b.title);
        default:
          return 0;
      }
    });
    const ordered = sortKey === 'played' ? byNotPlayedLately(sorted, (g) => g.bggId, plays) : sorted;

    return ordered.map((base) => ({
      base,
      expansions: expansionMap.get(base.bggId) ?? [],
    }));
  }, [games, search, searchIndex, sortKey, plays]);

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
  // With a search, "Enable all" acts on the games shown (and their expansions).
  const searching = search.trim().length > 0;
  const shownCount = grouped.length;
  const shownAllOn = grouped.length > 0 && grouped.every((g) => g.base.enabled);

  return (
    <SafeAreaView className="flex-1 bg-background">
      {/* Header */}
      <View className="px-4 pt-6 pb-3">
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
        <Text className={`text-textMuted text-xs ${showWorth ? 'mb-1' : 'mb-4'}`}>
          {enabledCount} of {ownedCount} games active
          {fetchStatus === 'loading' && !pulling ? ' · Syncing…' : ''}
        </Text>
        {showWorth && <CollectionWorthLine />}

        {/* Search bar */}
        <TextInput
          className="bg-surface text-textPrimary px-4 py-3 mb-3 border-border"
          style={controlShape(theme)}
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

        {/* Sort buttons */}
        <View className="flex-row flex-wrap mb-3" style={{ gap: 6 }}>
          {SORT_KEYS.map((key) => (
            <Chip
              key={key}
              role="radio"
              size="sm"
              selected={sortKey === key}
              label={SORT_LABELS[key]}
              accessibilityLabel={`Sort by ${SORT_SPOKEN[key]}`}
              onPress={() => setSortKey(key)}
              style={{ paddingVertical: 4 }}
            />
          ))}
        </View>

        {/* All on/off */}
        <View className="flex-row items-center justify-between">
          <Text className="text-textSecondary text-sm">{searching ? `Enable ${shownCount} shown` : 'Enable all'}</Text>
          <Toggle
            accessibilityLabel={searching ? `Enable ${shownCount} shown games` : 'Enable all games'}
            value={searching ? shownAllOn : enabledCount === ownedCount && ownedCount > 0}
            onValueChange={() =>
              searching
                ? setEnabledForAll(
                    !shownAllOn,
                    grouped.flatMap((g) => [g.base.bggId, ...g.expansions.map((e) => e.bggId)])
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
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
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
          fetchStatus === 'loading' ? null : !bggUsername ? (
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
        renderItem={({ item }) => (
          <GameGroup
            base={item.base}
            expansions={item.expansions}
            onToggle={toggleGame}
            onPress={(id) => router.push(`/game/${id}`)}
            getGamePref={(id) => gamePrefs[id]}
            note={sortKey === 'played' ? playedNote(plays, item.base.bggId, Date.now()) : undefined}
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
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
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
  note,
}: {
  base: GameEntry;
  expansions: GameEntry[];
  onToggle: (id: string) => void;
  onPress: (id: string) => void;
  getGamePref: (id: string) => GamePref | undefined;
  note?: string;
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
              ? `★ ${prefCounts.join(', ')} ${prefCounts.length === 1 ? 'player' : 'players'}`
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
