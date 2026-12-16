import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Linking, Text, TouchableOpacity, View } from 'react-native';
import {
  abroadCount,
  bestDeals,
  countryFlag,
  dealPriceText,
  deviceLocale,
  deviceRegion,
  getPrices,
  isSvgUrl,
  mainItemUrl,
  regionLabel,
  storeLabel,
  PricesError,
  type Deal,
  type DealPriceMode,
  type PriceInfo,
  type StockStatus,
} from '@/services/prices';
import { formatAge } from '@/services/deviceCache';
import { memoryPrice, priceMemoryText, rememberPrice, type PriceMemoryLine } from '@/services/priceMemory';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAppTheme } from '@/theme/useAppTheme';
import type { ThemeColors } from '@/theme/themes';
import { cardShape } from '@/components/Themed';
import { EmptyState } from '@/components/EmptyState';
import { DealsSkeleton } from '@/components/Skeleton';

const STOCK_LABEL: Record<StockStatus, { text: string; color: (c: ThemeColors) => string }> = {
  in_stock: { text: 'In stock', color: (c) => c.success },
  preorder: { text: 'Pre-order', color: (c) => c.warning },
  unknown: { text: 'Stock unknown', color: (c) => c.textSecondary },
  out_of_stock: { text: 'Out of stock', color: (c) => c.danger },
};

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; info: PriceInfo; savedAt: number; stale: boolean };

function errorMessage(err: unknown): string {
  switch (err instanceof PricesError ? err.kind : 'network') {
    case 'format':
    case 'http':
      return "BoardGamePrices didn't give us usable prices just now. Try again in a bit.";
    case 'invalid':
      return "This game's prices aren't available.";
    default:
      return "Couldn't load prices. Check your connection and try again.";
  }
}

function open(url: string) {
  Linking.openURL(url).catch(() => undefined);
}

/** Cheapest offers for a game from BoardGamePrices.com, with their attribution. */
export function DealsSection({ bggId }: { bggId: string }) {
  const region = useMemo(() => deviceRegion(), []);
  const locale = useMemo(() => deviceLocale(), []);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [logoFailed, setLogoFailed] = useState(false);
  const mode = useSettingsStore((s) => s.dealPriceMode);
  const theme = useAppTheme();
  const localOnly = useSettingsStore((s) => s.dealsLocalOnly);
  // "Show stores abroad" widens this view only; the setting is not touched.
  const [showAbroad, setShowAbroad] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    getPrices(bggId, region)
      .then((res) => {
        if (!cancelled) setState({ status: 'ready', info: res.value, savedAt: res.savedAt, stale: res.stale });
      })
      .catch((err) => {
        if (!cancelled) setState({ status: 'error', message: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [bggId, region]);

  useEffect(() => load(), [load]);
  useEffect(() => setShowAbroad(false), [bggId]);

  // Where BoardGamePrices doesn't cover the shopper's country these are US
  // prices, and "only my country" would keep only US stores (M13): show all.
  const filtering = localOnly && !showAbroad && !region.fallback;
  const deals = useMemo(
    () =>
      state.status === 'ready'
        ? bestDeals(state.info, region.languages, 5, region.destination, mode, filtering, region.country)
        : [],
    [state, region, mode, filtering]
  );
  const abroad = useMemo(
    () => (state.status === 'ready' && filtering ? abroadCount(state.info, region.languages, region.destination, region.country) : 0),
    [state, region, filtering]
  );
  // Price memory (I12): note the top deal's price, like with like (mode, store
  // filter, region), and get back a "↓ $5 since Tue" / "Lowest we've seen" line.
  const [memoryLine, setMemoryLine] = useState<PriceMemoryLine | null>(null);
  const top = deals[0];
  // Skipped when it can't be compared like with like (out of stock, or
  // unknown shipping in with-shipping mode: M21).
  const topPrice = top ? memoryPrice(top, mode) : null;
  // Each edition (BoardGamePrices item) is remembered on its own, so a switch
  // to a cheaper edition doesn't read as a price drop.
  const topItem = top?.itemId;
  const currency = state.status === 'ready' ? state.info.currency : '';
  const seenAt = state.status === 'ready' ? state.savedAt : 0;
  useEffect(() => {
    setMemoryLine(null);
    if (topPrice === null || !currency) return;
    let cancelled = false;
    rememberPrice(bggId, { currency, destination: region.destination, mode, localOnly: filtering, item: topItem }, topPrice, seenAt)
      .then((line) => {
        if (!cancelled) setMemoryLine(line);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [bggId, currency, region, mode, filtering, topPrice, topItem, seenAt]);

  const abroadLink =
    abroad > 0 ? (
      <TouchableOpacity onPress={() => setShowAbroad(true)} accessibilityRole="button" className="py-1">
        <Text className="text-textMuted text-xs">
          Show {abroad} {abroad === 1 ? 'store' : 'stores'} abroad
        </Text>
      </TouchableOpacity>
    ) : null;

  return (
    <View className="mb-6">
      <View className="flex-row items-center justify-between mb-2">
        <Text className="text-textSecondary text-sm font-semibold">Deals</Text>
        {state.status === 'ready' ? (
          <TouchableOpacity
            onPress={() => open(state.info.siteUrl)}
            accessibilityRole="link"
            accessibilityLabel={`Prices from ${state.info.sitename}`}
            // Their logo is made for light backgrounds.
            className="rounded-lg px-2 py-1"
            style={{ backgroundColor: state.info.logo && !isSvgUrl(state.info.logo) && !logoFailed ? theme.colors.knob : theme.colors.surfaceAlt }}
          >
            {state.info.logo && !isSvgUrl(state.info.logo) && !logoFailed ? (
              <Image
                source={{ uri: state.info.logo }}
                style={{ width: 120, height: 24 }}
                resizeMode="contain"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <Text className="text-xs font-bold text-textPrimary">
                {state.info.sitename}
              </Text>
            )}
          </TouchableOpacity>
        ) : null}
      </View>

      {state.status === 'loading' && <DealsSkeleton />}

      {state.status === 'error' && (
        <View className="bg-surface border-border p-4 items-center" style={cardShape(theme)}>
          <Text className="text-textSecondary text-sm text-center">{state.message}</Text>
          <TouchableOpacity
            onPress={load}
            accessibilityRole="button"
            accessibilityLabel="Retry loading prices"
            hitSlop={8}
            className="mt-3 bg-surfaceAlt rounded-full px-4 py-2"
          >
            <Text className="text-link font-semibold text-sm">Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {state.status === 'ready' && (
        <>
          {state.stale && (
            <TouchableOpacity onPress={load} className="mb-2" accessibilityRole="button" accessibilityLabel="Prices are out of date. Retry">
              <Text className="text-xs" style={{ color: theme.colors.warning }}>
                Prices from {formatAge(state.savedAt)}, couldn't refresh.{' '}
                <Text className="text-link font-semibold">Retry</Text>
              </Text>
            </TouchableOpacity>
          )}
          {deals.length === 0 ? (
            <View className="bg-surface border-border p-4" style={cardShape(theme)}>
              <EmptyState
                compact
                icon="pricetag-outline"
                message={abroad > 0 ? `No stores in ${regionLabel(region)} have this game.` : `No deals found in ${regionLabel(region)}.`}
                action={
                  abroad > 0
                    ? { label: `Show ${abroad} ${abroad === 1 ? 'store' : 'stores'} abroad`, onPress: () => setShowAbroad(true) }
                    : null
                }
              />
            </View>
          ) : (
            deals.map((deal, i) => (
              <View key={deal.link}>
                <DealRow
                  deal={deal}
                  currency={state.info.currency}
                  locale={locale}
                  mode={mode}
                  showEdition={deals.some((d) => d.itemId !== deal.itemId)}
                />
                {i === 0 && memoryLine && (
                  <Text className="text-textMuted text-xs mb-2" style={{ marginTop: -4, paddingHorizontal: 4 }}>
                    {priceMemoryText(memoryLine, state.info.currency, Date.now(), locale)}
                  </Text>
                )}
              </View>
            ))
          )}
          {deals.length > 0 && abroadLink}

          <TouchableOpacity
            onPress={() => open(mainItemUrl(state.info, deals))}
            accessibilityRole="link"
            className="py-2"
          >
            <Text className="text-link text-sm font-semibold">
              See all prices on {state.info.sitename} →
            </Text>
          </TouchableOpacity>
          <Text className="text-textMuted text-xs">
            {region.fallback
              ? `Prices in ${state.info.currency} for shipping to the US, from ${state.info.sitename}, which doesn't cover ${region.country ?? 'your country'} yet, so stores in every country are shown.`
              : `Prices in ${state.info.currency}, shipping to ${region.destination}, from ${state.info.sitename}.`}
            {deals.some((d) => !d.store) ? ` ${state.info.sitename} names the store when you tap a price.` : ''}
            {' Stores may charge differently at checkout. We don\'t earn anything from these links.'}
          </Text>
        </>
      )}
    </View>
  );
}

function DealRow({
  deal,
  currency,
  locale,
  mode,
  showEdition,
}: {
  deal: Deal;
  currency: string;
  locale: string;
  mode: DealPriceMode;
  showEdition: boolean;
}) {
  const theme = useAppTheme();
  const stock = STOCK_LABEL[deal.stock];
  const { main, detail } = dealPriceText(deal, mode, currency, locale);
  const flag = countryFlag(deal.country);
  const store = storeLabel(deal);

  return (
    <TouchableOpacity
      onPress={() => open(deal.link)}
      accessibilityRole="link"
      accessibilityLabel={`${store}, ${main}, ${detail}, ${stock.text}`}
      className="flex-row items-center bg-surface px-4 py-3 mb-2 border-border" style={cardShape(theme)}
    >
      <View className="flex-1 pr-3">
        <Text className="text-textPrimary text-sm font-semibold" numberOfLines={1}>
          {flag ? `${flag} ` : ''}
          {store}
        </Text>
        <Text className="text-textMuted text-xs mt-0.5">{detail}</Text>
        {showEdition && (
          <Text className="text-textMuted text-xs mt-0.5" numberOfLines={1}>
            {deal.itemName}
          </Text>
        )}
      </View>
      <View className="items-end">
        <Text className="text-textPrimary text-base font-bold">{main}</Text>
        <Text className="text-xs font-semibold mt-0.5" style={{ color: stock.color(theme.colors) }}>
          {stock.text}
        </Text>
      </View>
    </TouchableOpacity>
  );
}
