import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  decodeEntities,
  fullMechanics,
  formatPlaytime,
  getCachedCatalogDetails,
  getCatalogDetails,
  playerCountSummary,
  type CatalogDetails,
} from '@/services/catalogDetails';
import { formatRating, ownRating } from '@/services/xmlParser';
import { bggGameUrl } from '@/services/share';
import { Toggle } from '@/components/Toggle';
import { formatAge } from '@/services/deviceCache';
import { getCatalogGame } from '@/services/search';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { GameDetailsSkeleton } from '@/components/Skeleton';
import { ExpansionList } from '@/components/ExpansionList';
import { PlayHistory } from '@/components/PlayHistory';
import { DealsSection } from '@/components/DealsSection';
import { OwnPriceSheet } from '@/components/OwnPriceSheet';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { ownPriceOf, ownPriceText } from '@/services/ownPrices';
import { deviceLocale, deviceRegion } from '@/services/prices';
import { ShareGameButton } from '@/components/ShareGameButton';
import { InfoChip } from '@/components/InfoChip';
import { PlayerCountCard } from '@/components/PlayerCountCard';
import { ComplexityChip } from '@/components/ComplexityChip';
import { PoweredByBgg } from '@/components/PoweredByBgg';
import { GamePrefsSheet, prefSummary } from '@/components/GamePrefsSheet';
import { CollectionStatus, OwnedByLine } from '@/components/GameOwnership';
import { PlayUndoBar } from '@/components/PlayUndoBar';
import { usePlaysStore } from '@/stores/playsStore';
import { usePlayTimes } from '@/hooks/usePlayTimes';
import { SimilarRoll } from '@/components/SimilarRoll';
import { canFindSimilar, type SimilarSource } from '@/services/similar';
import { useAppTheme } from '@/theme/useAppTheme';
import { COLUMN_WIDTH, Heading, cardShape, readableColumn } from '@/components/Themed';
import { DiceIcon } from '@/components/DiceIcon';

type Load = { status: 'idle' } | { status: 'loading' } | { status: 'ready'; stale: boolean; savedAt: number } | { status: 'error' };

const isBggId = (id: string) => /^\d{1,9}$/.test(id);
/** Taps on "Log a play" closer together than this count as one (a double tap). */
const LOG_PLAY_TAP_GUARD_MS = 1000;
/** Lines of the description shown before "Show more". */
const DESCRIPTION_LINES = 8;

/**
 * The one game page, for any game: from Search (BGG details and deals), from
 * the collection (the same, plus the player's preferences for it), from a
 * friend's collection, or a custom game (no BGG id: what was typed in, no
 * deals). /catalog/<id> redirects here.
 */
export default function GameScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; name?: string; year?: string; from?: string }>();
  const id = String(params.id ?? '');
  const bgg = isBggId(id);

  // Select whole lists and derive here: a selector that builds a new array
  // on every call makes zustand re-render forever.
  const games = useCollectionStore((s) => s.games);
  const friends = useFriendsStore((s) => s.friends);
  const owned = useMemo(() => games.find((g) => g.bggId === id), [games, id]);
  const ownedExpansions = useMemo(() => games.filter((g) => g.isExpansion && g.parentGameId === id), [games, id]);
  const pref = useCollectionStore((s) => s.gamePrefs[id]);
  const setGamePref = useCollectionStore((s) => s.setGamePref);
  const toggleGame = useCollectionStore((s) => s.toggleGame);
  const blacklistGame = useCollectionStore((s) => s.blacklistGame);
  const removeCustomGame = useCollectionStore((s) => s.removeCustomGame);
  const friendGames = useMemo(() => friends.flatMap((f) => f.games), [friends]);
  const friendGame = useMemo(
    () => (owned ? undefined : friendGames.find((g) => g.bggId === id)),
    [owned, friendGames, id]
  );
  const local = owned ?? friendGame;
  const indexed = useMemo(() => (bgg ? getCatalogGame(id) : undefined), [id, bgg]);

  const [details, setDetails] = useState<CatalogDetails | null>(null);
  const [load, setLoad] = useState<Load>({ status: bgg ? 'loading' : 'idle' });
  const [expanded, setExpanded] = useState(false);
  // Lines the collapsed description takes on screen, once laid out (L11).
  const [collapsedLines, setCollapsedLines] = useState<number | null>(null);
  const playEntry = usePlayTimes()[id];
  const logPlay = usePlaysStore((s) => s.logPlay);
  // A double tap on "Log a play" logs one play; a second real play can be
  // logged a moment later (the line updates at once to show the first).
  const lastLogTap = useRef(0);
  const onLogPlay = () => {
    const now = Date.now();
    if (now - lastLogTap.current < LOG_PLAY_TAP_GUARD_MS) return;
    lastLogTap.current = now;
    logPlay(id, name);
  };
  const [editing, setEditing] = useState(false);
  // Box art is about square: a wider header needs more height to show as much of it.
  const headerHeight = useWindowDimensions().width > COLUMN_WIDTH ? 390 : 224;

  const fetchDetails = useCallback(() => {
    if (!bgg) return undefined;
    let cancelled = false;
    setLoad({ status: 'loading' });
    // Show whatever is cached at once; BGG requests can take a while.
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
  }, [id, bgg]);

  useEffect(() => fetchDetails(), [fetchDetails]);

  // BGG details when we have them, else what the collection saved.
  const knownName = details?.name || local?.title || indexed?.name || params.name;
  const name = knownName || 'Game';
  const year = details?.year || local?.yearPublished || indexed?.year || parseInt(params.year ?? '', 10) || 0;
  const image = details?.image || local?.image || '';
  // BGG's average rating: the synced copy's, else the fetched details'.
  const rating = formatRating(local?.bggRating ?? details?.rating);
  // The count comes from the same source as the rating shown.
  const ratingCount = local?.bggRating !== undefined ? local.bggRatingCount : details?.ratingCount;
  const minPlayers = details ? details.minPlayers : local?.minPlayers ?? 0;
  const maxPlayers = details ? details.maxPlayers : local?.maxPlayers ?? 0;
  const minPlaytime = details ? details.minPlaytime : local?.minPlaytime ?? 0;
  const maxPlaytime = details ? details.maxPlaytime : local?.maxPlaytime ?? 0;
  const weight = details ? details.weight : local?.averageWeight ?? 0;
  // The raw poll draws the vote bars. Details cached before they kept it
  // only have the best/recommended lists; the collection's poll beats those.
  const poll = useMemo(() => {
    const raw = details?.playerPollData?.length ? details.playerPollData : local?.playerPollData ?? [];
    const lists = details ? { bestWith: details.bestWith, recommendedWith: details.recommendedWith } : playerCountSummary(raw);
    return { raw, ...lists };
  }, [details, local]);
  const description = details?.description || (local?.description ? decodeEntities(local.description) : '');
  useEffect(() => setCollapsedLines(null), [description]);
  // "Show more" when the text fills the collapsed lines (it may be cut); before
  // layout, guess from its length and line breaks, so a short text with many
  // lines gets it too (review L11).
  const descriptionMayOverflow =
    collapsedLines !== null
      ? collapsedLines >= DESCRIPTION_LINES
      : description.length > 400 || description.split('\n').length > DESCRIPTION_LINES;
  const isExpansion = details?.isExpansion ?? local?.isExpansion ?? false;
  const baseGame = details?.baseGame ?? (local?.parentGameId ? { id: local.parentGameId, name: local.parentGameTitle ?? '' } : null);
  const hasFacts = !!details || !!local;
  // What "Roll something similar" compares; hidden for games with no data
  // (custom games without a weight).
  const similarSource = useMemo<SimilarSource>(
    () => ({
      id,
      mechanisms: fullMechanics(details, local?.mechanisms),
      weight: pref?.manualWeight ?? weight,
      minPlaytime,
      maxPlaytime,
      baseId: baseGame?.id ?? null,
      expansionIds: [...(local?.expansionIds ?? []), ...ownedExpansions.map((e) => e.bggId)],
    }),
    [id, details, local, pref?.manualWeight, weight, minPlaytime, maxPlaytime, baseGame?.id, ownedExpansions]
  );

  const confirmRemove = () => {
    if (!owned) return;
    if (owned.source === 'custom') {
      Alert.alert('Delete game', `Delete "${owned.title}"? This can't be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            removeCustomGame(owned.bggId);
            router.back();
          },
        },
      ]);
      return;
    }
    Alert.alert('Hide from collection', `Hide "${owned.title}"? It won't show up or be rolled. You can bring it back in Settings.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Hide',
        onPress: () => {
          blacklistGame(owned.bggId);
          router.back();
        },
      },
    ]);
  };

  if (!bgg && !local) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <Text className="text-textSecondary text-center">This game isn't in your collection anymore.</Text>
        <TouchableOpacity onPress={() => router.back()} className="mt-4">
          <Text className="text-link font-semibold">Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const summary = prefSummary(pref);
  const isCustom = owned?.source === 'custom';
  const offerOwnPrice = owned?.source === 'own' || isCustom || params.from === 'wishlist';
  // Custom games have no BGG data: use the preferred play time if one is set,
  // and leave out facts we don't know instead of showing "Unknown".
  const timeText =
    isCustom && !minPlaytime && !maxPlaytime && pref?.preferredPlaytime
      ? formatPlaytime(pref.preferredPlaytime, pref.preferredPlaytime)
      : formatPlaytime(minPlaytime, maxPlaytime);
  const showTime = !(isCustom && timeText === 'Unknown');

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      {/* The price dialogs open inside this list: without "handled", the first
          tap on their buttons would only hide the keyboard. */}
      <ScrollView contentContainerStyle={{ paddingBottom: 32, ...readableColumn }} keyboardShouldPersistTaps="handled">
        {image ? (
          <Image source={{ uri: image }} className="w-full" style={{ height: headerHeight }} resizeMode="cover" />
        ) : (
          <View className="w-full bg-surface items-center justify-center" style={{ height: headerHeight }}>
            {load.status === 'loading' && !local ? null : <DiceIcon size={56} color={theme.colors.textMuted} />}
          </View>
        )}

        <View className="px-4 py-5">
          <View className="flex-row items-center justify-between mb-4">
            <TouchableOpacity
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back"
              className="bg-surfaceAlt rounded-full px-4 py-2"
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text className="text-textSecondary font-semibold">← Back</Text>
            </TouchableOpacity>
            <ShareGameButton name={name} id={id} size={22} />
          </View>

          <Heading className="text-textPrimary text-2xl mb-0.5">{name}</Heading>
          <View className="flex-row flex-wrap items-center mb-4" style={{ gap: 8 }}>
            {year !== 0 && <Text className="text-textMuted text-sm">{year < 0 ? `${-year} BC` : year}</Text>}
            {rating && <RatingPill key={id} rating={rating} count={ratingCount} />}
            {!!owned?.userRating && <Pill text={`You: ${ownRating(owned.userRating)}`} label={`You rated it ${ownRating(owned.userRating)} out of 10 on BoardGameGeek`} />}
            {indexed && <Pill text={`BGG rank #${indexed.rank.toLocaleString()}`} />}
            {isExpansion && <Pill text="Expansion" />}
            {isCustom && <Pill text="Custom game" />}
          </View>
          <OwnedByLine bggId={id} />
          <PlayHistory id={id} title={name} entry={playEntry} onLogPlay={onLogPlay} />

          {baseGame && (
            <TouchableOpacity onPress={() => router.push({ pathname: '/game/[id]', params: { id: baseGame.id, name: baseGame.name } })} className="mb-4">
              <Text className="text-textMuted text-sm">
                Expansion for <Text className="text-link font-semibold">{baseGame.name || 'the base game'}</Text>
              </Text>
            </TouchableOpacity>
          )}

          {!hasFacts && load.status === 'loading' && <GameDetailsSkeleton />}

          {hasFacts && (
            <View className="mb-5">
              <PlayerCountCard
                key={id}
                minPlayers={minPlayers}
                maxPlayers={maxPlayers}
                poll={poll.raw}
                bestWith={poll.bestWith}
                recommendedWith={poll.recommendedWith}
              />
              <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                {showTime && <InfoChip label="Time" value={timeText} />}
                {(weight > 0 || (pref?.manualWeight ?? 0) > 0) && (
                  <ComplexityChip gameId={id} name={name} weight={weight} yourWeight={pref?.manualWeight} />
                )}
              </View>
            </View>
          )}

          {hasFacts && canFindSimilar(similarSource) && <SimilarRoll key={id} source={similarSource} />}

          {bgg && load.status === 'error' && !details && !local && (
            <View className="bg-surface border-border p-4 mb-5 items-center" style={cardShape(theme)}>
              <Text className="text-textSecondary text-sm text-center">Couldn't load this game from BGG. Check your connection.</Text>
              <TouchableOpacity
                onPress={fetchDetails}
                accessibilityRole="button"
                accessibilityLabel="Retry loading this game"
                hitSlop={8}
                className="mt-3 bg-surfaceAlt rounded-full px-4 py-2"
              >
                <Text className="text-link font-semibold text-sm">Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {load.status === 'ready' && load.stale && (
            <Text className="text-textMuted text-xs mb-4">Details saved {formatAge(load.savedAt)}, couldn't refresh.</Text>
          )}

          {bgg && <CollectionStatus bggId={id} details={details} name={name} year={year} />}

          {hasFacts && (
            <ExpansionList
              baseId={id}
              baseName={name}
              isExpansion={isExpansion}
              ownGames={games}
              friendGames={friendGames}
              links={details?.expansions}
            />
          )}

          <OwnPriceRow
            key={`own-price-${id}`}
            gameId={id}
            name={name}
            offer={offerOwnPrice}
          />

          {bgg && <DealsSection bggId={id} name={knownName} offerOwnPrice={offerOwnPrice} />}

          {description ? (
            <View className="mb-5">
              <Text className="text-textSecondary text-sm font-semibold mb-2">About</Text>
              <Text
                className="text-textMuted text-sm leading-5"
                numberOfLines={expanded ? undefined : DESCRIPTION_LINES}
                onTextLayout={expanded ? undefined : (e) => setCollapsedLines(e.nativeEvent.lines.length)}
              >
                {description}
              </Text>
              {(expanded || descriptionMayOverflow) && (
                <TouchableOpacity
                  onPress={() => setExpanded((e) => !e)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  className="pt-2"
                >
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
              <Text className="text-textSecondary font-semibold">Mechanisms: </Text>
              {details.mechanics.join(', ')}
            </Text>
          )}

          {bgg && (
            <TouchableOpacity
              onPress={() => Linking.openURL(bggGameUrl(id)).catch(() => undefined)}
              accessibilityRole="link"
              className="py-3"
            >
              <Text className="text-link text-sm font-semibold">View on BoardGameGeek →</Text>
            </TouchableOpacity>
          )}

          {owned && (
            <View className="bg-surface border-border mb-5" style={cardShape(theme)}>
              <TouchableOpacity
                onPress={() => setEditing(true)}
                accessibilityRole="button"
                accessibilityLabel="Edit your preferences for this game"
                className="flex-row items-center px-4 py-3"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-textPrimary text-sm font-semibold">Your preferences</Text>
                  <Text className="text-textMuted text-xs mt-0.5" numberOfLines={2}>
                    {summary || (isCustom ? 'None set' : "None set, BGG's numbers are used")}
                  </Text>
                </View>
                <Text className="text-link text-sm font-semibold">Edit</Text>
              </TouchableOpacity>
              <View className="flex-row items-center justify-between px-4 py-2 border-t border-border">
                <Text className="text-textSecondary text-sm">Include in rolls</Text>
                <Toggle
                  value={owned.enabled}
                  onValueChange={() => toggleGame(owned.bggId)}
                  accessibilityLabel="Include in rolls"
                />
              </View>
            </View>
          )}

          {owned && (owned.source === 'own' || owned.source === 'custom') && (
            <TouchableOpacity onPress={confirmRemove} accessibilityRole="button" className="py-3">
              {isCustom ? (
                <Text className="text-danger text-sm">Delete this game…</Text>
              ) : (
                <Text className="text-textSecondary text-sm">Hide from collection…</Text>
              )}
            </TouchableOpacity>
          )}

          {bgg && <PoweredByBgg />}
        </View>
      </ScrollView>
      <PlayUndoBar />

      {owned && (
        <GamePrefsSheet
          visible={editing}
          title={name}
          pref={pref}
          onSave={(next) => setGamePref(owned.bggId, next)}
          onClose={() => setEditing(false)}
        />
      )}
    </SafeAreaView>
  );
}

/**
 * The user's own price, one quiet line above Deals. A game with none gets the
 * "Add your price" link only when `offer` (owned, or opened from the wishlist).
 */
function OwnPriceRow({ gameId, name, offer }: { gameId: string; name: string; offer: boolean }) {
  const price = useOwnPricesStore((s) => ownPriceOf(s.prices, gameId));
  const [open, setOpen] = useState(false);
  if (!price && !offer && !open) return null;
  // A price typed in another currency is shown, but nothing counts it here.
  const currency = deviceRegion().currency;
  const text = price && `Your price: ${ownPriceText(price.amount, price.currency, deviceLocale())}`;
  return (
    <View className="flex-row items-center mb-3" style={{ gap: 12 }}>
      {price && (
        <Text className="text-textSecondary text-sm flex-shrink">
          {text}
          {price.currency !== currency && <Text className="text-textMuted"> · not counted in {currency}</Text>}
        </Text>
      )}
      <TouchableOpacity
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={price ? `Edit your price for ${name}` : `Add your price for ${name}`}
        hitSlop={{ left: 8, right: 8 }}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        <Text className="text-link text-sm font-semibold">{price ? 'Edit' : 'Add your price'}</Text>
      </TouchableOpacity>
      <OwnPriceSheet visible={open} gameId={gameId} title={name} onClose={() => setOpen(false)} />
    </View>
  );
}

/** Below this many BGG ratings the average is shaky. A guess, not a statistic. */
export const LOW_RATING_COUNT = 30;

/** "★ 9.5": tap to see how many ratings; always shown (and faded) when there are few. */
function RatingPill({ rating, count }: { rating: string; count?: number }) {
  const [open, setOpen] = useState(false);
  if (!count) return <Pill text={`★ ${rating}`} label={`BGG rating ${rating} out of 10`} />;
  const few = count < LOW_RATING_COUNT;
  const counted = `${count.toLocaleString()} ${count === 1 ? 'rating' : 'ratings'}`;
  return (
    <Pressable
      onPress={() => setOpen((o) => !o)}
      accessibilityRole="button"
      accessibilityLabel={`BGG rating ${rating} out of 10 from ${counted}`}
      testID="rating-pill"
      className="bg-surfaceAlt rounded-full px-2.5 py-0.5"
      style={{ opacity: few ? 0.6 : 1 }}
    >
      <Text className="text-textSecondary text-xs font-semibold">{open || few ? `★ ${rating} · ${counted}` : `★ ${rating}`}</Text>
    </Pressable>
  );
}

function Pill({ text, label }: { text: string; label?: string }) {
  return (
    <View className="bg-surfaceAlt rounded-full px-2.5 py-0.5" accessible={!!label} accessibilityLabel={label}>
      <Text className="text-textSecondary text-xs font-semibold">{text}</Text>
    </View>
  );
}
