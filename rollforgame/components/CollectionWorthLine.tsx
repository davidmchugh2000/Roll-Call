import { useMemo, useState } from 'react';
import { Linking, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useCollectionWorth } from '@/hooks/useCollectionWorth';
import { useCollectionStore } from '@/stores/collectionStore';
import { UnpricedSheet, type UnpricedGame } from '@/components/UnpricedSheet';
import { deviceLocale } from '@/services/prices';
import { shortPrice } from '@/services/priceMemory';

/** Where BoardGamePrices asks to be linked wherever its data is shown. */
export const BOARDGAMEPRICES_URL = 'https://boardgameprices.com';

/**
 * One quiet line under the Collection header: "Worth about $1,234 · 212 of
 * 240 priced", or "Pricing your collection… 40/240" while it works. Tap for
 * a short note (which says how many prices are the user's own) on where the
 * number comes from, with the link back to BoardGamePrices.com. Tap the line
 * or the note to close it. Renders nothing while the setting is off; the
 * screen only mounts it when it is on, and the hook does no work otherwise.
 */
export function CollectionWorthLine() {
  const state = useCollectionWorth();
  const [open, setOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const router = useRouter();
  const games = useCollectionStore((s) => s.games);
  const locale = useMemo(() => deviceLocale(), []);
  const unpricedKey = state.status === 'ready' ? state.worth.unpricedIds.join(',') : '';
  const unpriced = useMemo<UnpricedGame[]>(() => {
    if (!unpricedKey) return [];
    const byId = new Map(games.filter((g) => g.source === 'own').map((g) => [g.bggId, g]));
    return unpricedKey
      .split(',')
      .map((id) => byId.get(id))
      .filter((g): g is NonNullable<typeof g> => !!g)
      .map((g) => ({ bggId: g.bggId, title: g.title, thumbnail: g.thumbnail }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [unpricedKey, games]);
  if (state.status === 'off') return null;

  const { worth } = state;
  let text: string;
  let label: string;
  if (state.status === 'loading') {
    text = `Pricing your collection… ${state.done}/${state.total}`;
    label = `Pricing your collection, ${state.done} of ${state.total} games done`;
  } else if (worth.ownedCount === 0) {
    return <View className="mb-3" />; // keeps the header's spacing
  } else if (worth.pricedCount === 0) {
    text = 'Collection worth: no prices yet';
    label = 'Collection worth: no prices found yet';
  } else {
    const total = shortPrice(worth.total, worth.currency, locale);
    // Credit BoardGamePrices only when some of the total is theirs.
    const via = worth.pricedCount > worth.ownPricedCount ? ' via BoardGamePrices' : '';
    text = `Worth about ${total}${via} · ${worth.pricedCount} of ${worth.ownedCount} priced`;
    label = `Collection worth about ${total}${via}, ${worth.pricedCount} of ${worth.ownedCount} games priced`;
  }

  return (
    <View className="mb-4">
      <TouchableOpacity
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={open ? 'Hides how this is worked out' : 'Shows how this is worked out'}
        accessibilityState={{ expanded: open }}
        hitSlop={{ top: 8, bottom: 8 }}
      >
        <Text className="text-textMuted text-xs">{text}</Text>
      </TouchableOpacity>
      {open && (
        // Tapping the note closes it too: it is a much bigger target than the
        // line above. The links inside it still take their own taps.
        <Text
          className="text-textMuted text-xs pt-1"
          onPress={() => setOpen(false)}
          suppressHighlighting
          accessibilityHint="Hides how this is worked out"
        >
          An estimate: the best offer found for each game you own, from BoardGamePrices.com, in your region's currency and
          with your Deals settings. Games never seen with a price are left out, and stores may charge differently at
          checkout.{' '}
          {worth.outOfStockCount > 0 &&
            (worth.outOfStockCount === 1
              ? '1 game is out of stock right now and counts at the most recent price found. '
              : `${worth.outOfStockCount} games are out of stock right now and count at the most recent price found. `)}
          {worth.ownPricedCount > 0 &&
            (worth.pricedCount > worth.ownPricedCount
              ? `${worth.ownPricedCount} of these ${worth.ownPricedCount === 1 ? 'is a price' : 'are prices'} you set yourself, used instead of the store price. `
              : 'Right now every price counted is one you set yourself. ')}
          <Text
            className="text-link font-semibold"
            accessibilityRole="link"
            accessibilityLabel="Open BoardGamePrices.com"
            onPress={() => Linking.openURL(BOARDGAMEPRICES_URL).catch(() => undefined)}
          >
            boardgameprices.com
          </Text>
          {unpriced.length > 0 && (
            <>
              {' '}
              <Text
                className="text-link font-semibold"
                accessibilityRole="button"
                accessibilityLabel={`See the ${unpriced.length} games without a price`}
                onPress={() => setListOpen(true)}
              >
                See the {unpriced.length} without a price
              </Text>
            </>
          )}
        </Text>
      )}
      <UnpricedSheet
        visible={listOpen}
        games={unpriced}
        pricing={state.status === 'loading'}
        onClose={() => setListOpen(false)}
        onOpen={(g) => router.push({ pathname: '/game/[id]', params: { id: g.bggId, name: g.title } })}
      />
    </View>
  );
}
