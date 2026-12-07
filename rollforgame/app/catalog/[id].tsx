import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  formatPlayers,
  formatPlaytime,
  getCachedCatalogDetails,
  getCatalogDetails,
  type CatalogDetails,
} from '@/services/catalogDetails';
import { formatAge } from '@/services/deviceCache';
import { getCatalogGame } from '@/services/search';
import { useCollectionStore } from '@/stores/collectionStore';
import { DealsSection } from '@/components/DealsSection';
import { InfoChip } from '@/components/InfoChip';
import { PoweredByBgg } from '@/components/PoweredByBgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { Heading, cardShape } from '@/components/Themed';
import type { ComplexityLabel } from '@/types/bgg';

type Load = { status: 'loading' } | { status: 'ready'; stale: boolean; savedAt: number } | { status: 'error' };

/** A game page for any BGG game (from Search), with deals. */
export default function CatalogGameScreen() {
  const theme = useAppTheme();
  const params = useLocalSearchParams<{ id: string; name?: string; year?: string }>();
  const id = String(params.id ?? '');
  // A mangled deep link: there is nothing to load for it.
  const validId = /^\d{1,9}$/.test(id);
  const router = useRouter();
  const indexed = useMemo(() => getCatalogGame(id), [id]);
  const inCollection = useCollectionStore((s) => s.games.some((g) => g.bggId === id));

  const [details, setDetails] = useState<CatalogDetails | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [expanded, setExpanded] = useState(false);

  const fetchDetails = useCallback(() => {
    if (!validId) return undefined;
    let cancelled = false;
    setLoad({ status: 'loading' });
    // Show whatever is cached at once; BGG requests can take a while (and
    // retry for a long time when offline).
    getCachedCatalogDetails(id).then((cached) => {
      if (!cancelled && cached) setDetails((d) => d ?? cached);
    });
    getCatalogDetails(id)
      .then((res) => {
        if (cancelled) return;
        setDetails(res.value);
        setLoad({ status: 'ready', stale: res.stale, savedAt: res.savedAt });
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [id, validId]);

  useEffect(() => fetchDetails(), [fetchDetails]);

  const name = details?.name || indexed?.name || params.name || 'Game';
  const year = details?.year || indexed?.year || parseInt(params.year ?? '', 10) || 0;
  const bggUrl = `https://boardgamegeek.com/boardgame/${id}`;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {details?.image ? (
          <Image source={{ uri: details.image }} className="w-full h-56" resizeMode="cover" />
        ) : (
          <View className="w-full h-56 bg-surface items-center justify-center">
            {load.status === 'loading' && validId ? (
              <ActivityIndicator color={theme.colors.primary} />
            ) : (
              <Text className="text-5xl">🎲</Text>
            )}
          </View>
        )}

        <View className="px-4 py-5">
          <TouchableOpacity
            onPress={() => router.back()}
            className="bg-surfaceAlt rounded-full px-4 py-2 self-start mb-4"
          >
            <Text className="text-textSecondary font-semibold">← Back</Text>
          </TouchableOpacity>

          <Heading className="text-textPrimary text-2xl mb-0.5">{name}</Heading>
          <View className="flex-row items-center mb-4" style={{ gap: 8 }}>
            {year !== 0 && <Text className="text-textMuted text-sm">{year < 0 ? `${-year} BC` : year}</Text>}
            {indexed && (
              <View className="bg-surfaceAlt rounded-full px-2.5 py-0.5">
                <Text className="text-textSecondary text-xs font-semibold">
                  BGG rank #{indexed.rank.toLocaleString()}
                </Text>
              </View>
            )}
            {details?.isExpansion && (
              <View className="bg-surfaceAlt rounded-full px-2.5 py-0.5">
                <Text className="text-textSecondary text-xs font-semibold">Expansion</Text>
              </View>
            )}
          </View>

          {details?.baseGame && (
            <TouchableOpacity
              onPress={() =>
                router.push({ pathname: '/catalog/[id]', params: { id: details.baseGame!.id, name: details.baseGame!.name } })
              }
              className="mb-4"
            >
              <Text className="text-textMuted text-sm">
                Expansion for <Text className="text-link font-semibold">{details.baseGame.name}</Text>
              </Text>
            </TouchableOpacity>
          )}

          {details && (
            <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
              <InfoChip label="Players" value={formatPlayers(details.minPlayers, details.maxPlayers)} />
              <InfoChip label="Time" value={formatPlaytime(details.minPlaytime, details.maxPlaytime)} />
              {details.complexity && (
                <InfoChip
                  label="Complexity"
                  value={`${details.complexity} · ${details.weight.toFixed(1)}`}
                  color={complexityColor(theme, details.complexity)}
                />
              )}
              {details.bestWith.length > 0 && <InfoChip label="Best with" value={details.bestWith.join(', ')} />}
            </View>
          )}

          {!validId && (
            <View className="bg-surface border-border p-4 mb-5 items-center" style={cardShape(theme)}>
              <Text className="text-textSecondary text-sm text-center">This game link isn't valid.</Text>
            </View>
          )}

          {validId && load.status === 'error' && !details && (
            <View className="bg-surface border-border p-4 mb-5 items-center" style={cardShape(theme)}>
              <Text className="text-textSecondary text-sm text-center">
                Couldn't load this game from BGG. Check your connection.
              </Text>
              <TouchableOpacity onPress={fetchDetails} className="mt-3 bg-surfaceAlt rounded-full px-4 py-2">
                <Text className="text-link font-semibold text-sm">Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {load.status === 'ready' && load.stale && (
            <Text className="text-textMuted text-xs mb-4">
              Details saved {formatAge(load.savedAt)}, couldn't refresh.
            </Text>
          )}

          {inCollection && (
            <View className="bg-surface border-border p-3 mb-5 flex-row items-center justify-between" style={cardShape(theme)}>
              <Text className="text-textPrimary text-sm font-semibold">✓ In your collection</Text>
              <TouchableOpacity
                onPress={() => router.push(`/game/${id}`)}
                className="bg-surfaceAlt rounded-full px-4 py-2"
                accessibilityLabel="Open in your collection"
              >
                <Text className="text-link font-semibold text-sm">Open →</Text>
              </TouchableOpacity>
            </View>
          )}

          {validId && <DealsSection bggId={id} />}

          {details?.description ? (
            <View className="mb-5">
              <Text className="text-textSecondary text-sm font-semibold mb-2">About</Text>
              <Text className="text-textMuted text-sm leading-5" numberOfLines={expanded ? undefined : 8}>
                {details.description}
              </Text>
              {details.description.length > 400 && (
                <TouchableOpacity onPress={() => setExpanded((e) => !e)} className="pt-2">
                  <Text className="text-link text-sm font-semibold">{expanded ? 'Show less' : 'Show more'}</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          {details && details.designers.length > 0 && (
            <Text className="text-textMuted text-xs mb-1">
              <Text className="text-textSecondary font-semibold">Designers: </Text>
              {details.designers.join(', ')}
            </Text>
          )}
          {details && details.mechanics.length > 0 && (
            <Text className="text-textMuted text-xs mb-1">
              <Text className="text-textSecondary font-semibold">Mechanics: </Text>
              {details.mechanics.join(', ')}
            </Text>
          )}

          <TouchableOpacity onPress={() => Linking.openURL(bggUrl).catch(() => undefined)} className="py-3">
            <Text className="text-link text-sm font-semibold">View on BoardGameGeek →</Text>
          </TouchableOpacity>

          <PoweredByBgg />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
