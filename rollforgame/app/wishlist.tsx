import { useMemo, useState } from 'react';
import { Image, Keyboard, Linking, RefreshControl, SectionList, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSettingsStore } from '@/stores/settingsStore';
import { useWishlist, useTopPrices } from '@/hooks/useWishlist';
import { useWishlistWeights } from '@/hooks/useWishlistWeights';
import { buildGameIndex, searchGames } from '@/services/search';
import {
  NO_FILTERS,
  WISHLIST_SORTS,
  activeFilterCount,
  filterWishlist,
  filtersByComplexity,
  sortNote,
  sortWishlist,
} from '@/services/wishlistView';
import { groupByPriority, type WishlistItem } from '@/services/wishlist';
import { thumbUri } from '@/services/expansionThumbs';
import { formatAge } from '@/services/deviceCache';
import { deviceLocale } from '@/services/prices';
import { shortPrice } from '@/services/priceMemory';
import { ownPriceText } from '@/services/ownPrices';
import { BOARDGAMEPRICES_URL } from '@/components/CollectionWorthLine';
import { ClearTextButton, CLEAR_TEXT_ROOM } from '@/components/ClearTextButton';
import { EmptyState } from '@/components/EmptyState';
import { IconButton, TEXT_LINK_HIT_SLOP } from '@/components/IconButton';
import { WishlistFilterSheet } from '@/components/WishlistFilterSheet';
import { UnpricedSheet } from '@/components/UnpricedSheet';
import { Heading, controlShape, readableColumn } from '@/components/Themed';
import { useAppTheme } from '@/theme/useAppTheme';
import { DiceIcon } from '@/components/DiceIcon';

/**
 * The user's BGG wishlist, grouped by BGG's priorities (Must have first).
 * Opened from the gift button on the Collection tab (Settings > Show wishlist).
 * Each row opens the game page, which has the full Deals list; the price on
 * a row is the best offer found, as Collection worth counts it, or the
 * user's own price when they set one; "Sold out" when no offer is in stock. Search is by name; sorting and filters
 * sit behind one button (WishlistFilterSheet). Sorted by anything but
 * priority, the list is one group.
 */
export default function WishlistScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const username = useSettingsStore((s) => s.bggUsername);
  const { load, refresh } = useWishlist(username);
  const items = useMemo(() => (load.status === 'ready' ? load.items : []), [load]);
  const ids = useMemo(() => items.map((i) => i.bggId), [items]);
  const { prices, own, soldOut, checked, currency, pricing } = useTopPrices(
    ids,
    load.status === 'ready' ? load.savedAt : 0,
    (id) => items.find((i) => i.bggId === id)?.title
  );
  // Credit BoardGamePrices only when a price or "Sold out" shown is theirs.
  const hasStorePrices = items.some((i) => prices.has(i.bggId) && !own.has(i.bggId));
  const hasSoldOut = items.some((i) => soldOut.has(i.bggId));
  const [listOpen, setListOpen] = useState(false);
  // Only once pricing is done: before that "unpriced" includes games not looked up yet.
  const unpriced = useMemo(
    () => (pricing ? [] : items.filter((i) => checked.has(i.bggId) && !prices.has(i.bggId)).sort((a, b) => a.title.localeCompare(b.title))),
    [pricing, items, prices, checked]
  );
  const locale = useMemo(() => deviceLocale(), []);

  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sort = useSettingsStore((s) => s.wishlistSort);
  const setSort = useSettingsStore((s) => s.setWishlistSort);
  const usesComplexity = sort === 'complexity' || filtersByComplexity(filters);
  const { weights, status: weightsStatus } = useWishlistWeights(
    username,
    ids,
    load.status === 'ready' ? load.savedAt : 0,
    filtersOpen || usesComplexity
  );
  const index = useMemo(() => buildGameIndex(items), [items]);
  const shown = useMemo(() => {
    const facts = { prices, own, checked, currency, weights };
    return sortWishlist(filterWishlist(searchGames(items, search, index), filters, facts), sort, facts);
  }, [items, search, index, filters, sort, prices, own, checked, currency, weights]);
  const sections = useMemo(() => {
    if (sort === 'priority') return groupByPriority(shown).map((s) => ({ title: s.title, data: s.items }));
    return shown.length > 0 ? [{ title: WISHLIST_SORTS.find((s) => s.key === sort)!.heading, data: shown }] : [];
  }, [shown, sort]);
  const filterCount = activeFilterCount(filters);
  const narrowed = filterCount > 0 || search.trim().length > 0;
  // Said only while the sort or a filter depends on it.
  const usesPrice = sort === 'price' || filters.priceBands.length > 0;
  const priceNote = !usesPrice
    ? null
    : pricing
    ? 'Checking prices…'
    : items.some((i) => !checked.has(i.bggId) && !prices.has(i.bggId))
    ? "Couldn't check the price of every game. Pull down on the wishlist to try again."
    : null;
  const complexityNote = !usesComplexity
    ? null
    : weightsStatus === 'loading'
    ? 'Loading complexity from BGG…'
    : weightsStatus === 'failed'
    ? "Couldn't load complexity for every game. Pull down on the wishlist to try again."
    : null;
  const statusNote = [priceNote, complexityNote].filter(Boolean).join(' ');
  const loadingFacts = (usesPrice && pricing) || (usesComplexity && weightsStatus === 'loading');
  const clear = () => {
    setSearch('');
    setFilters(NO_FILTERS);
  };

  const [pulling, setPulling] = useState(false);
  const onRefresh = async () => {
    setPulling(true);
    try {
      await refresh();
    } finally {
      setPulling(false);
    }
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/collection'));

  let subtitle = '';
  if (load.status === 'ready') {
    const n = load.items.length;
    subtitle = `${narrowed ? `${shown.length} of ` : ''}${n} ${n === 1 ? 'game' : 'games'} · updated ${formatAge(load.savedAt)}${load.stale ? ' · offline copy' : ''}`;
  } else if (load.status === 'loading') subtitle = 'Loading from BGG…';

  return (
    <SafeAreaView className="flex-1 bg-background">
      <View className="px-4 pt-4 pb-3" style={readableColumn}>
        <TouchableOpacity
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="bg-surfaceAlt rounded-full px-4 py-2 self-start mb-3"
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text className="text-textSecondary font-semibold">← Back</Text>
        </TouchableOpacity>
        <Heading className="text-textPrimary text-2xl mb-1" accessibilityRole="header">
          Wishlist
        </Heading>
        {!!subtitle && (
          <View className="flex-row items-center" style={{ gap: 10 }}>
            <Text className="text-textMuted text-xs" style={{ flexShrink: 1 }}>{subtitle}</Text>
            {filterCount > 0 && (
              <TouchableOpacity onPress={clear} hitSlop={TEXT_LINK_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Clear search and filters">
                <Text className="text-link text-xs font-semibold">Clear</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        {(hasStorePrices || hasSoldOut || unpriced.length > 0) && (
          <Text className="text-textMuted text-xs mt-1">
            {(hasStorePrices || hasSoldOut) && (
              <>
                {hasStorePrices ? 'Best offer found' : 'Stock checked'} via{' '}
                <Text
                  className="text-link font-semibold"
                  accessibilityRole="link"
                  accessibilityLabel="Open BoardGamePrices.com"
                  onPress={() => Linking.openURL(BOARDGAMEPRICES_URL).catch(() => undefined)}
                >
                  BoardGamePrices
                </Text>
              </>
            )}
            {unpriced.length > 0 && (
              <>
                {(hasStorePrices || hasSoldOut) && ' · '}
                <Text
                  className="text-link font-semibold"
                  accessibilityRole="button"
                  accessibilityLabel={`See the ${unpriced.length} games without a price`}
                  onPress={() => setListOpen(true)}
                >
                  {unpriced.length} without a price
                </Text>
              </>
            )}
          </Text>
        )}
        {!!statusNote && <Text className="text-textMuted text-xs mt-1">{statusNote}</Text>}
        {items.length > 0 && (
          <View className="flex-row items-center mt-3" style={{ gap: 12 }}>
            <View className="flex-1">
              <TextInput
                className="bg-surface text-textPrimary px-4 py-3 border-border"
                style={[controlShape(theme), CLEAR_TEXT_ROOM]}
                placeholder="Search wishlist…"
                placeholderTextColor={theme.colors.textMuted}
                accessibilityLabel="Search wishlist"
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
            <IconButton
              accessibilityLabel={`Sort and filter${filterCount > 0 ? `, ${filterCount} ${filterCount === 1 ? 'filter' : 'filters'} on` : ''}`}
              onPress={() => {
                Keyboard.dismiss();
                setFiltersOpen(true);
              }}
              size={36}
            >
              <Ionicons name="options-outline" size={24} color={theme.colors.primary} />
              {filterCount > 0 && (
                <View
                  style={{
                    position: 'absolute', top: 0, right: 0, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4,
                    backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: theme.colors.onPrimary, fontSize: 11, fontWeight: '700' }}>{filterCount}</Text>
                </View>
              )}
            </IconButton>
          </View>
        )}
        <WishlistFilterSheet
          visible={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          sort={sort}
          onSort={setSort}
          filters={filters}
          onFilters={setFilters}
          shown={shown.length}
          currency={currency}
          formatAmount={(n) => shortPrice(n, currency, locale)}
          hasOwnPrices={own.size > 0}
          priceNote={priceNote}
          complexityNote={complexityNote}
          loading={loadingFacts}
        />
        <UnpricedSheet
          visible={listOpen}
          games={unpriced}
          pricing={pricing}
          onClose={() => setListOpen(false)}
          onOpen={(g) => router.push({ pathname: '/game/[id]', params: { id: g.bggId, name: g.title, from: 'wishlist' } })}
        />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.bggId}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, flexGrow: 1, ...readableColumn }}
        refreshControl={
          username ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={onRefresh}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
              progressBackgroundColor={theme.colors.surface}
              accessibilityLabel="Pull to reload your wishlist"
            />
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <Text
            className="text-textMuted text-xs font-semibold uppercase tracking-widest mt-3 mb-1.5"
            accessibilityRole="header"
          >
            {section.title} · {section.data.length}
          </Text>
        )}
        renderItem={({ item }) => (
          <WishlistRow
            item={item}
            price={
              prices.has(item.bggId)
                ? (own.has(item.bggId) ? ownPriceText : shortPrice)(prices.get(item.bggId)!, currency, locale)
                : null
            }
            isOwn={own.has(item.bggId)}
            soldOut={soldOut.has(item.bggId)}
            note={sortNote(item, sort, weights)}
            onPress={() => router.push({ pathname: '/game/[id]', params: { id: item.bggId, name: item.title, from: 'wishlist' } })}
          />
        )}
        ListEmptyComponent={
          load.status === 'loading' ? null : !username ? (
            <EmptyState
              icon="person-circle-outline"
              message="Add your BGG username in Settings to see your wishlist."
              action={{ label: 'Go to Settings', onPress: () => router.push('/settings') }}
            />
          ) : load.status === 'error' ? (
            <EmptyState
              icon="cloud-offline-outline"
              message="Couldn't load your wishlist from BGG."
              action={{ label: 'Try again', onPress: onRefresh, accessibilityLabel: 'Try loading your wishlist again' }}
            />
          ) : items.length > 0 ? (
            <EmptyState
              icon="search-outline"
              message={
                loadingFacts
                  ? 'No matches yet. Still loading…'
                  : filterCount === 0
                  ? `No games match “${search.trim()}”.`
                  : search.trim()
                  ? 'No games match your search and filters.'
                  : 'No games match your filters.'
              }
              action={{ label: filterCount === 0 ? 'Clear search' : search.trim() ? 'Clear all' : 'Clear filters', onPress: clear }}
            />
          ) : (
            <EmptyState icon="gift-outline" message="Your BGG wishlist is empty. Games you wishlist on BGG show up here." />
          )
        }
      />
    </SafeAreaView>
  );
}

function WishlistRow({
  item,
  price,
  isOwn,
  soldOut,
  note,
  onPress,
}: {
  item: WishlistItem;
  price: string | null;
  /** The price is the user's own, not a store's. */
  isOwn: boolean;
  /** No offer is in stock, so there is no price to show. */
  soldOut: boolean;
  /** What the list is sorted by, when the row doesn't show it anyway. */
  note: string | null;
  onPress: () => void;
}) {
  const theme = useAppTheme();
  const uri = thumbUri(item.thumbnail);
  const year = item.year === 0 ? null : item.year < 0 ? `${-item.year} BC` : String(item.year);
  const details = [year, note].filter(Boolean).join(' · ');
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}${item.year ? `, ${item.year}` : ''}${note ? `, ${note}` : ''}${price ? `, ${isOwn ? 'your price' : 'from'} ${price}` : soldOut ? ', sold out' : ''}`}
      accessibilityHint="Opens the game page"
      style={{
        backgroundColor: theme.colors.surface,
        ...controlShape(theme),
        borderColor: theme.colors.border,
        marginBottom: 6,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: 52, height: 52 }} resizeMode="cover" />
      ) : (
        <View style={{ width: 52, height: 52, backgroundColor: theme.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <DiceIcon size={24} color={theme.colors.textMuted} />
        </View>
      )}
      <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Text className="text-textPrimary font-semibold" numberOfLines={1}>
          {item.title}
        </Text>
        {!!details && (
          <Text className="text-textMuted text-xs" style={{ marginTop: 2 }}>
            {details}
          </Text>
        )}
      </View>
      {price && (
        <View className="items-end pr-3">
          <Text className="text-textSecondary text-sm font-semibold">{price}</Text>
          {isOwn && <Text className="text-textMuted text-xs">your price</Text>}
        </View>
      )}
      {soldOut && <Text className="text-textMuted text-xs pr-3">Sold out</Text>}
    </TouchableOpacity>
  );
}
