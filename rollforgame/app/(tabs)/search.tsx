import { useEffect, useRef, useState } from 'react';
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
import { SearchResultRow } from '@/components/SearchResultRow';
import { PoweredByBgg } from '@/components/PoweredByBgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, controlShape } from '@/components/Themed';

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
  const results = local.query === trimmed ? local.results : [];
  const resultsReady = local.query === trimmed;
  const onlineForQuery = online.status !== 'idle' && online.query === trimmed ? online : null;
  const localIds = new Set(results.map((r) => r.id));
  const onlineExtras =
    onlineForQuery?.status === 'done' ? onlineForQuery.results.filter((r) => !localIds.has(r.id)) : [];

  const openGame = (id: string, name: string, year: number | string) => {
    Keyboard.dismiss();
    router.push({ pathname: '/catalog/[id]', params: { id, name, year: String(year || '') } });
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
      <View className="px-4 pt-6 pb-3">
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
              accessibilityLabel="Clear search"
              className="px-4 py-3"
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
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        renderItem={({ item }) => (
          <SearchResultRow
            name={item.name}
            year={item.year}
            rank={item.rank}
            onPress={() => openGame(item.id, item.name, item.year)}
          />
        )}
        ListEmptyComponent={
          trimmed ? (
            local.failed && resultsReady ? (
              <View className="items-center mt-6 mb-2">
                <Text className="text-textSecondary text-sm text-center">Couldn't search the game list.</Text>
                <TouchableOpacity
                  onPress={() => setAttempt((n) => n + 1)}
                  className="mt-3 bg-surfaceAlt rounded-full px-4 py-2"
                >
                  <Text className="text-link font-semibold text-sm">Retry</Text>
                </TouchableOpacity>
              </View>
            ) : resultsReady ? (
              <Text className="text-textSecondary text-sm text-center mt-6 mb-2">
                No ranked games match “{trimmed}”.
              </Text>
            ) : null
          ) : (
            <View className="items-center mt-10 px-6">
              <Text className="text-4xl mb-3">🔎</Text>
              <Text className="text-textSecondary text-sm text-center">
                Start typing a game name. Typos are fine.
              </Text>
            </View>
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
                    onPress={() => openGame(r.id, r.name, r.year)}
                  />
                ))}
                {!onlineForQuery && (
                  <TouchableOpacity onPress={searchOnline} className="py-3 items-center">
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
                  <TouchableOpacity onPress={searchOnline} className="py-3 items-center">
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
