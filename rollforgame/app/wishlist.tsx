import { useMemo, useState } from 'react';
import { Image, Linking, RefreshControl, SectionList, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useSettingsStore } from '@/stores/settingsStore';
import { useWishlist, useTopPrices } from '@/hooks/useWishlist';
import { groupByPriority, type WishlistItem } from '@/services/wishlist';
import { thumbUri } from '@/services/expansionThumbs';
import { formatAge } from '@/services/deviceCache';
import { deviceLocale } from '@/services/prices';
import { shortPrice } from '@/services/priceMemory';
import { ownPriceText } from '@/services/ownPrices';
import { BOARDGAMEPRICES_URL } from '@/components/CollectionWorthLine';
import { EmptyState } from '@/components/EmptyState';
import { UnpricedSheet } from '@/components/UnpricedSheet';
import { Heading, controlShape } from '@/components/Themed';
import { useAppTheme } from '@/theme/useAppTheme';

/**
 * The user's BGG wishlist, grouped by BGG's priorities (Must have first).
 * Opened from the gift button on the Collection tab (Settings > Show wishlist).
 * Each row opens the game page, which has the full Deals list; the price on
 * a row is today's cheapest offer, as Collection worth counts it, or the
 * user's own price when they set one.
 */
export default function WishlistScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const username = useSettingsStore((s) => s.bggUsername);
  const { load, refresh } = useWishlist(username);
  const items = load.status === 'ready' ? load.items : [];
  const ids = useMemo(() => items.map((i) => i.bggId), [items]);
  const { prices, own, checked, currency, pricing } = useTopPrices(ids);
  // Credit BoardGamePrices only when a price shown is theirs.
  const hasStorePrices = items.some((i) => prices.has(i.bggId) && !own.has(i.bggId));
  const [listOpen, setListOpen] = useState(false);
  // Only once pricing is done: before that "unpriced" includes games not looked up yet.
  const unpriced = useMemo(
    () => (pricing ? [] : items.filter((i) => checked.has(i.bggId) && !prices.has(i.bggId)).sort((a, b) => a.title.localeCompare(b.title))),
    [pricing, items, prices, checked]
  );
  const sections = useMemo(() => groupByPriority(items).map((s) => ({ ...s, data: s.items })), [items]);
  const locale = useMemo(() => deviceLocale(), []);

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
    subtitle = `${n} ${n === 1 ? 'game' : 'games'} · updated ${formatAge(load.savedAt)}${load.stale ? ' · offline copy' : ''}`;
  } else if (load.status === 'loading') subtitle = 'Loading from BGG…';

  return (
    <SafeAreaView className="flex-1 bg-background">
      <View className="px-4 pt-4 pb-3">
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
        {!!subtitle && <Text className="text-textMuted text-xs">{subtitle}</Text>}
        {(hasStorePrices || unpriced.length > 0) && (
          <Text className="text-textMuted text-xs mt-1">
            {hasStorePrices && (
              <>
                Cheapest offer today via{' '}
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
                {hasStorePrices && ' · '}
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
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, flexGrow: 1 }}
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
  onPress,
}: {
  item: WishlistItem;
  price: string | null;
  /** The price is the user's own, not a store's. */
  isOwn: boolean;
  onPress: () => void;
}) {
  const theme = useAppTheme();
  const uri = thumbUri(item.thumbnail);
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}${item.year ? `, ${item.year}` : ''}${price ? `, ${isOwn ? 'your price' : 'from'} ${price}` : ''}`}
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
          <Text style={{ fontSize: 20 }}>🎲</Text>
        </View>
      )}
      <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Text className="text-textPrimary font-semibold" numberOfLines={1}>
          {item.title}
        </Text>
        {item.year !== 0 && (
          <Text className="text-textMuted text-xs" style={{ marginTop: 2 }}>
            {item.year < 0 ? `${-item.year} BC` : item.year}
          </Text>
        )}
      </View>
      {price && (
        <View className="items-end pr-3">
          <Text className="text-textSecondary text-sm font-semibold">{price}</Text>
          {isOwn && <Text className="text-textMuted text-xs">your price</Text>}
        </View>
      )}
    </TouchableOpacity>
  );
}
