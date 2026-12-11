import { useMemo, useState } from 'react';
import { Linking, Text, TouchableOpacity, View } from 'react-native';
import { useCollectionWorth } from '@/hooks/useCollectionWorth';
import { deviceLocale } from '@/services/prices';
import { shortPrice } from '@/services/priceMemory';

/** Where BoardGamePrices asks to be linked wherever its data is shown. */
export const BOARDGAMEPRICES_URL = 'https://boardgameprices.com';

/**
 * One quiet line under the Collection header: "Worth about $1,234 · 212 of
 * 240 priced", or "Pricing your collection… 40/240" while it works. Tap for
 * a short note on where the number comes from, with the link back to
 * BoardGamePrices.com. Renders nothing while the setting is off; the screen
 * only mounts it when it is on, and the hook does no work otherwise.
 */
export function CollectionWorthLine() {
  const state = useCollectionWorth();
  const [open, setOpen] = useState(false);
  const locale = useMemo(() => deviceLocale(), []);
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
    text = `Worth about ${total} via BoardGamePrices · ${worth.pricedCount} of ${worth.ownedCount} priced`;
    label = `Collection worth about ${total} via BoardGamePrices, ${worth.pricedCount} of ${worth.ownedCount} games priced`;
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
        <Text className="text-textMuted text-xs mt-1">
          An estimate: today's cheapest offer for each game you own, from BoardGamePrices.com, in your region's currency and
          with your Deals settings. Games with no offer are left out, and stores may charge differently at checkout.{' '}
          <Text
            className="text-link font-semibold"
            accessibilityRole="link"
            accessibilityLabel="Open BoardGamePrices.com"
            onPress={() => Linking.openURL(BOARDGAMEPRICES_URL).catch(() => undefined)}
          >
            boardgameprices.com
          </Text>
        </Text>
      )}
    </View>
  );
}
