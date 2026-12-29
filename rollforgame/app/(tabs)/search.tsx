import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  InteractionManager,
  Keyboard,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getCatalogIndex, searchCatalog, type SearchResult } from '@/services/search';
import { searchGames as searchBggOnline } from '@/services/bggApi';
import { EmptyState } from '@/components/EmptyState';
import { SearchResultRow } from '@/components/SearchResultRow';
import { PoweredByBgg } from '@/components/PoweredByBgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, controlShape, readableColumn } from '@/components/Themed';
import { TEXT_LINK_HIT_SLOP } from '@/components/IconButton';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useRecentSearchesStore } from '@/stores/recentSearchesStore';
import { ownersIndex, ownershipBadge } from '@/services/recentSearches';
import { useWishlistIds } from '@/hooks/useWishlistIds';
import { useQuickAdd } from '@/hooks/useQuickAdd';

const DEBOUNCE_MS = 120;
const MAX_QUERY_LENGTH = 100;
const MAX_RESULTS = 40;
// The online fallback should fail fast when offline: one 8 s attempt, no retry loop.
const ONLINE_OPTIONS = { retries: 0, timeoutMs: 8000 };

type OnlineResult = { id: string; name: string; year: string };
type Online =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'done'; query: string; results: OnlineResult[] }
  | { status: 'error'; query: string };

export default function SearchScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  // The query these results are for, so "No ranked games match" is not shown
  // for a query whose results have not been computed yet (typing is debounced).
  const [local, setLocal] = useState<{ query: string; results: SearchResult[]; failed: boolean }>({
    query: '',
    results: [],
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);
  const onlineRequest = useRef(0);
  const [online, setOnline] = useState<Online>({ status: 'idle' });
  const inputRef = useRef<TextInput>(null);
  const recent = useRecentSearchesStore((s) => s.recent);
  const loadRecent = useRecentSearchesStore((s) => s.loadRecent);
  const noteSearch = useRecentSearchesStore((s) => s.noteSearch);
  const clearRecent = useRecentSearchesStore((s) => s.clearRecent);
  const games = useCollectionStore((s) => s.games);
  const friends = useFriendsStore((s) => s.friends);
  const ownedIds = useMemo(() => new Set(games.map((g) => g.bggId)), [games]);
  const owners = useMemo(() => ownersIndex(friends), [friends]);
  const badgeFor = (id: string) => ownershipBadge(id, ownedIds, owners);
  const wishlistIds = useWishlistIds();
  const quickAdd = useQuickAdd();

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  // Build the index once the tab has rendered, so the first keystroke is fast.
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      try {
        getCatalogIndex();
      } catch {
        // Searching will report it (with a Retry) when the user types.
      }
    });
    return () => task.cancel();
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setLocal({ query: '', results: [], failed: false });
      return;
    }
    const timer = setTimeout(() => {
      try {
        setLocal({ query: q, results: searchCatalog(q, MAX_RESULTS), failed: false });
      } catch {
        // The bundled index could not be loaded or built.
        setLocal({ query: q, results: [], failed: true });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, attempt]);

  const trimmed = query.trim();
  // While the next keystroke is debounced, keep the last results on screen
  // instead of blanking the list on every key (review M12); only the
  // empty-state messages wait for resultsReady.
  const results = trimmed ? local.results : [];
  const resultsReady = local.query === trimmed;
  const onlineForQuery = online.status !== 'idle' && online.query === trimmed ? online : null;
  const localIds = new Set(results.map((r) => r.id));
  const onlineExtras =
    onlineForQuery?.status === 'done' ? onlineForQuery.results.filter((r) => !localIds.has(r.id)) : [];

  const openGame = (id: string, name: string, year: number | string) => {
    Keyboard.dismiss();
    // A search counts as recent once it led to a game.
    if (trimmed) noteSearch(trimmed);
    router.push({ pathname: '/game/[id]', params: { id, name, year: String(year || '') } });
  };

  const addFromRow = (id: string, name: string, year: number) => {
    // Adding is as good as opening: the search led to a game.
    if (trimmed) noteSearch(trimmed);
    void quickAdd.add(id, name, year);
  };

  const searchOnline = async () => {
    const q = trimmed;
    const request = ++onlineRequest.current;
    setOnline({ status: 'loading', query: q });
    try {
      const found = await searchBggOnline(q, ONLINE_OPTIONS);
      // An older request finishing late must not replace a newer one.
      if (request !== onlineRequest.current) return;
      setOnline({ status: 'done', query: q, results: found.filter((r) => /^\d+$/.test(r.id) && r.name) });
    } catch {
      if (request !== onlineRequest.current) return;
      setOnline({ status: 'error', query: q });
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <View className="px-4 pt-6 pb-3" style={readableColumn}>
        <Heading className="text-textPrimary text-2xl mb-1">Search</Heading>
        <Text className="text-textMuted text-xs mb-4">Find any ranked game on BoardGameGeek</Text>
        <View className="flex-row items-center bg-surface border-border" style={controlShape(theme)}>
          <TextInput
            ref={inputRef}
            className="flex-1 text-textPrimary px-4 py-3"
            placeholder="Game name…"
            placeholderTextColor={theme.colors.textMuted}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            returnKeyType="search"
            maxLength={MAX_QUERY_LENGTH}
            clearButtonMode="never"
            accessibilityLabel="Search games"
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              className="px-4 py-3"
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text className="text-textMuted text-base">✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={results}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, ...readableColumn }}
        renderItem={({ item }) => (
          <SearchResultRow
            name={item.name}
            year={item.year}
            rank={item.rank}
            badge={badgeFor(item.id)}
            wishlisted={wishlistIds.has(item.id)}
            onPress={() => openGame(item.id, item.name, item.year)}
            collection={quickAdd.stateFor(item.id)}
            onAdd={() => addFromRow(item.id, item.name, item.year)}
            onUndo={() => void quickAdd.undo(item.id)}
          />
        )}
        ListEmptyComponent={
          trimmed ? (
            local.failed && resultsReady ? (
              <EmptyState
                icon="alert-circle-outline"
                message="Couldn't search the game list."
                action={{ label: 'Retry', onPress: () => setAttempt((n) => n + 1), accessibilityLabel: 'Retry searching the game list' }}
                style={{ paddingVertical: 16 }}
              />
            ) : resultsReady ? (
              <EmptyState icon="search-outline" message={`No ranked games match “${trimmed}”.`} style={{ paddingVertical: 16 }} />
            ) : null
          ) : recent.length > 0 ? (
            <View className="mt-1">
              <View className="flex-row items-center justify-between mb-1">
                <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest" accessibilityRole="header">
                  Recent searches
                </Text>
                <TouchableOpacity
                  onPress={clearRecent}
                  hitSlop={TEXT_LINK_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Clear recent searches"
                >
                  <Text className="text-link text-xs font-semibold">Clear</Text>
                </TouchableOpacity>
              </View>
              {recent.map((q) => (
                <TouchableOpacity
                  key={q}
                  onPress={() => setQuery(q)}
                  accessibilityRole="button"
                  accessibilityLabel={`Search again for ${q}`}
                  className="flex-row items-center py-3 border-border"
                  style={{ borderBottomWidth: theme.shape.borderWidth, minHeight: 44 }}
                >
                  <Text className="text-textMuted text-sm mr-3">↺</Text>
                  <Text className="text-textPrimary text-base flex-1" numberOfLines={1}>{q}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <EmptyState icon="search-outline" message="Start typing a game name. Typos are fine." style={{ marginTop: 16 }} />
          )
        }
        ListFooterComponent={
          <View>
            {trimmed.length >= 2 && (
              <View className="mt-2">
                {onlineExtras.map((r) => (
                  <SearchResultRow
                    key={`online-${r.id}`}
                    name={r.name}
                    year={parseInt(r.year, 10) || 0}
                    badge={badgeFor(r.id)}
                    wishlisted={wishlistIds.has(r.id)}
                    onPress={() => openGame(r.id, r.name, r.year)}
                    collection={quickAdd.stateFor(r.id)}
                    onAdd={() => addFromRow(r.id, r.name, parseInt(r.year, 10) || 0)}
                    onUndo={() => void quickAdd.undo(r.id)}
                  />
                ))}
                {!onlineForQuery && (
                  <TouchableOpacity
                    onPress={searchOnline}
                    accessibilityRole="button"
                    accessibilityLabel={`Search all of BGG for ${trimmed}`}
                    className="py-3 items-center"
                    style={{ minHeight: 44, justifyContent: 'center' }}
                  >
                    <Text className="text-link text-sm font-semibold">
                      Not here? Search all of BGG for “{trimmed}”
                    </Text>
                  </TouchableOpacity>
                )}
                {onlineForQuery?.status === 'loading' && (
                  <View className="py-3 items-center">
                    <ActivityIndicator color={theme.colors.primary} />
                  </View>
                )}
                {onlineForQuery?.status === 'done' && onlineExtras.length === 0 && (
                  <Text className="text-textMuted text-xs text-center py-3">No other games on BGG.</Text>
                )}
                {onlineForQuery?.status === 'error' && (
                  <TouchableOpacity
                    onPress={searchOnline}
                    accessibilityRole="button"
                    accessibilityLabel="Couldn't reach BGG. Retry"
                    className="py-3 items-center"
                    style={{ minHeight: 44, justifyContent: 'center' }}
                  >
                    <Text className="text-textSecondary text-sm text-center">
                      Couldn't reach BGG. Check your connection. <Text className="text-link font-semibold">Retry</Text>
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
            <PoweredByBgg width={120} />
          </View>
        }
      />
    </SafeAreaView>
  );
}
